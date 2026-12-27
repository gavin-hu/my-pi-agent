/**
 * plan — a file-backed planning mode for Pi.
 *
 * While plan mode is on, tools that are not read-only are removed from the
 * active set or blocked: write and edit are hidden, every shell is blocked, and
 * everything else that mutates (worktree, MCP tools) is blocked. `subagent` stays
 * active but is forced read-only, and the read-only `git` tool is activated so the
 * mode still reads the repository's state and history. The one permitted write is
 * the `plan` tool's `write` action, which saves the plan in the agent directory. The
 * model investigates, saves the plan, and calls `plan` action `present` to show it
 * back and `approve` to sign the answer.
 *
 * Toggle with `/plan` (or Shift+Tab, which bytefly's editor binds), or start with
 * `--plan`. The state is
 * persisted as a custom session entry, so it follows the active branch.
 *
 * Load with:  pi --extension ./extensions/plan
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { type ExtensionAPI, type ExtensionContext, getAgentDir } from "@earendil-works/pi-coding-agent";
import { fileURLToPath } from "node:url";
import { answerOn } from "@gavin-hu/pi-bytefly/lib/host/bus-request.ts";
import type { CardLandedEvent } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { assertDeferredPresent } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { isPursued, type Goal } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import {
	PLAN_LEAVE_REQUEST,
	PLAN_TOGGLE_REQUEST,
	type PlanModeRequest,
} from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { collectPolicyContributions, notReadOnly, type Policy } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, PLAN_TOOL, QUESTION_TOOL, TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { planModeNotice, registerCommands } from "./commands.ts";
import type { AskGate } from "./ask.ts";
import { contractBullets } from "./doc/contract.ts";
import { PLAN_APPROVAL_SENTENCE } from "./doc/verbs.ts";
import { declaredFiles, filesDeviation, LANDING_FILES_ARGV, markedFiles } from "./doc/files.ts";
import {
	checkMarks,
	extractPlanSteps,
	unprovenClaimTexts,
	unprovenClaims,
	unprovenSummary,
} from "./doc/projections.ts";
import { registerPlansCommand } from "./plans-command.ts";
import { createPlanPolicy, PLAN_REFUSAL_PREFIX, planAskSubject } from "./policy.ts";
import { createPlanRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";
import { branchTodos, unmarkedSteps } from "./todos.ts";
import { createLazyPlanWebReview } from "./web/web-lazy.ts";

import type { MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";

/** Marker embedded in the injected prompt and used to filter stale context. */
export const PLAN_MODE_MARKER = "[PLAN MODE ACTIVE]";

/**
 * Longest goal text restated here. `goal` injects the full objective every turn
 * regardless of plan mode, so this line is a short pointer; the clip is what keeps
 * the whole context inside the prompt-budget ceiling.
 */
const GOAL_CONTEXT_CHARS = 64;

/**
 * Injected each turn while planning: the facts and the next action, not the tool
 * contracts. A pursued session goal — being planned or already final — becomes one
 * extra bullet, so a plan is designed against the objective instead of beside it.
 */
export function planModeContext(goal?: Goal | null): string {
	const lines = [
		PLAN_MODE_MARKER,
		"",
		// One line for the whole policy: what is refused, and what asks a human instead. The three tiers
		// are the record's (`policy.ts`), and this is the turn's reminder of what they mean in practice.
		"- Nothing changes the tree: writes, edits, shells, jobs and git's writers are refused. `git fetch`, `web_search`, `web_fetch`, a board write and `memory` writes ask the human first; `memory list` reads, and a board write that runs a command is refused.",
		"- Read the repository with the `git` tool: it is active here and takes no shell.",
		// One line, not the 170 the old one spent: the write→present lifecycle is the tool's own
		// guideline, and the shape below is what a planning turn actually gets wrong.
		`- ${PLAN_APPROVAL_SENTENCE}.`,
		// The shape is document.ts's one table, not prose here: a prompt that spells its own copy is how
		// this line came to teach promise fields and `## Steps` that `write` refuses.
		...contractBullets(),
		"- Delegate exploration with subagent.",
		"- While planning, leave goal and todo alone: approval sets the goal and seeds the todo list.",
		`- To choose between approaches, ask with ${QUESTION_TOOL} before finalizing.`,
	];
	if (goal && isPursued(goal)) {
		lines.push(`- Current session goal: ${clip(sanitizeLine(goal.objective), GOAL_CONTEXT_CHARS)}`);
	}
	return lines.join("\n");
}

/**
 * The landing payload as this extension reads it: a card, a sha, an instant, and maybe a plan.
 *
 * The bus is data, and a payload is untrusted until it is read: a shape this build does not know is
 * dropped rather than guessed at, because a close written from a guess would be a lie in a ledger.
 */
function cardLandedOf(payload: unknown): CardLandedEvent | undefined {
	if (typeof payload !== "object" || payload === null) return undefined;
	const fields = payload as Record<string, unknown>;
	const { card, sha, at, plan, by } = fields;
	if (typeof card !== "string" || card === "") return undefined;
	if (typeof sha !== "string" || sha === "") return undefined;
	if (typeof at !== "number" || !Number.isFinite(at)) return undefined;
	if (plan !== undefined && (typeof plan !== "string" || plan === "")) return undefined;
	if (by !== undefined && typeof by !== "string") return undefined;
	return {
		card,
		sha,
		at,
		...(plan === undefined ? {} : { plan }),
		...(by === undefined ? {} : { by }),
	};
}

/**
 * What a landing's close wrote: the file it stamped, and the checks it left open, in words.
 *
 * The sentence that reports a close is the caller's, because the two callers report differently: an
 * announced landing names one plan, and a catch-up that repairs a store's backlog says how many.
 */
interface LandedClose {
	/** How the plan reads to a person — `~`-shortened, outside the project. */
	relativePath: string;
	/** `every check proven`, or the unproven claims in the plan's own words. */
	left: string;
}

/**
 * Stamp the close a landing answered, into the ledger of the plan its card records.
 *
 * The answer is derived from the body, not asked again: a claim the person ticked is proven, and
 * every claim still unticked is what the close names — by digest, so the record survives the list
 * being reordered. A plan that is not there, or that a write refuses, is one warning; a plan this
 * close has nothing to say to is silence, and undefined.
 *
 * A plan that already carries a close is left exactly as it is, which is what makes the catch-up
 * below idempotent: a close is one landing's answer, and a second pass over the same landing — or an
 * event for a plan a catch-up already stamped — owes the file no write.
 *
 * A caught-up close also asks for `approved`, because that is the state a missing seam produces. An
 * unsigned plan is another story — a card closed by instruction, or a plan written by a build before
 * approval existed — and stamping one closed would change what `/plans` says about a plan nobody
 * signed.
 */
/**
 * The deviation a landing's own file list earns against the plan's declared one.
 *
 * The declared paths come from the file the person signed; the landed ones from the merge's own
 * diff, read through the host's exec because a landing is the only moment both exist. The plan's
 * own marks travel with them, so a file the plan never landed is named with the surface that
 * promised it — or as one no surface claimed. Every path in between is silent: no `pi`, no merge
 * this build can read, or a git that answers nothing is not evidence that the plan was wrong — and
 * a fabricated deviation is worse than a missing one.
 */
export async function filesDeviationAt(
	pi: ExtensionAPI | undefined,
	cwd: string,
	content: string,
	sha: string,
): Promise<{ section: string; did: string; because: string } | undefined> {
	const declared = declaredFiles(content);
	if (pi === undefined || declared.length === 0) return undefined;
	try {
		const { createExecRunner, runGitOrThrow } = await import("@gavin-hu/pi-bytefly/lib/host/git/runner.ts");
		const runGit = createExecRunner(pi);
		const out = await runGitOrThrow(runGit, LANDING_FILES_ARGV(sha), { cwd });
		const landed = out
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "");
		return filesDeviation(declared, landed, sha, markedFiles(content));
	} catch {
		return undefined;
	}
}

async function closeFromLanding(
	runtime: ReturnType<typeof createPlanRuntime>,
	ctx: ExtensionContext,
	landed: CardLandedEvent & { plan: string },
	options: { caughtUp?: boolean; pi?: ExtensionAPI } = {},
): Promise<LandedClose | undefined> {
	const file = await runtime.plans.read(ctx.cwd, landed.plan);
	if (!file) {
		// A catch-up walks a board's whole history, where most cards name plans the store has swept:
		// news worth a line for one announced landing is noise for a pass over the archive.
		if (options.caughtUp !== true) {
			ctx.ui.notify(`plan: card #${landed.card} landed, but its plan ${landed.plan} is not in the store`, "warning");
		}
		return undefined;
	}
	// The record's own answer, asked before anything is written: a closed plan is a plan this close
	// has nothing to add to, and rewriting one would restate an answer a landing already gave.
	const { stateOf } = await runtime.deferred.planFile.get();
	const { state } = stateOf(file.content);
	if (state === "closed" || (options.caughtUp === true && state !== "approved")) return undefined;
	const unproven = unprovenClaims(file.content);
	const unprovenWords = unprovenClaimTexts(file.content);
	// What the plan declared it would touch, against what the merge's own diff touched: the one
	// comparison that makes "what will be different" checkable after the fact. Silent when git
	// answers nothing — a merge this build cannot read is not evidence of a deviation.
	const deviation = await filesDeviationAt(options.pi, ctx.cwd, file.content, landed.sha);
	try {
		await runtime.plans.close(
			ctx.cwd,
			landed.plan,
			{
				at: new Date(landed.at).toISOString(),
				merge: landed.sha,
				...(landed.by === undefined ? {} : { by: landed.by }),
				unproven,
			},
			deviation,
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		ctx.ui.notify(`plan: could not close ${file.relativePath} from card #${landed.card}: ${message}`, "warning");
		return undefined;
	}
	return {
		relativePath: file.relativePath,
		left: unprovenSummary(unproven, unprovenWords),
	};
}

/**
 * Close the plans whose landing this build never heard.
 *
 * The close is an event, and an event is only heard by a build that has the seam: a pane older than
 * the merge that added it closes its card and leaves the plan `approved` for ever, which is #1303's
 * record and #1362's bug. The board's own card still names the plan and the merge, so the repair
 * needs no event — it reads the board beside this store, both piles a landed card can be in, and
 * stamps what a landing would have.
 *
 * The backlog this repairs is real: on the board this was written against, 87 plans sat approved and
 * never closed under landed cards. So the pass reports once, with the count, rather than a line per
 * plan: a start is not the place to scroll.
 *
 * Two costs, both bounded: the board's two pile scans (the read `board read` makes, and the quiet
 * sweep's held set makes one of them), and one plan read per landing whose plan the store still
 * holds. A plan already closed, unsigned, or one this build cannot read, is skipped silently.
 */
async function catchUpCloses(
	runtime: ReturnType<typeof createPlanRuntime>,
	ctx: ExtensionContext,
	storeDir: string,
	pi?: ExtensionAPI,
): Promise<void> {
	// The board read is the sweep module's, which already holds this entry's one `import()` of it: a
	// second site in another module of this entry is the pair #1193 is about.
	const { landedPlans } = await runtime.deferred.prune.get();
	const closed: LandedClose[] = [];
	for (const plan of await landedPlans(storeDir)) {
		const stamped = await closeFromLanding(
			runtime,
			ctx,
			{
				card: plan.card,
				sha: plan.sha,
				at: plan.at,
				plan: plan.name,
				...(plan.by === undefined ? {} : { by: plan.by }),
			},
			{ caughtUp: true, ...(pi === undefined ? {} : { pi }) },
		);
		if (stamped !== undefined) closed.push(stamped);
	}
	if (closed.length === 0) return;
	const first = closed[0];
	if (closed.length === 1 && first !== undefined) {
		ctx.ui.notify(
			`plan: ${first.relativePath} closed by its card's landing — ${first.left}; caught up at this start`,
			"info",
		);
		return;
	}
	ctx.ui.notify(
		`plan: ${closed.length} plans closed by their cards' landings — caught up at this start after landings this build could not hear`,
		"info",
	);
}

/**
 * The two passes a session start runs over this repository's plan store, sharing one directory.
 *
 * A machine with no plan store anywhere has nothing either pass could read, so the check runs
 * before identity is resolved and a fresh agent directory pays no git exec at all. When a store
 * exists, `PlanStore.dirFor` resolves its directory once and both passes receive that same path,
 * so neither re-resolves repository identity.
 */
export async function runStartPasses(
	runtime: ReturnType<typeof createPlanRuntime>,
	ctx: ExtensionContext,
	pi?: ExtensionAPI,
): Promise<void> {
	const { planStoresPresent, sweepQuietly } = await runtime.deferred.prune.get();
	if (!(await planStoresPresent(getAgentDir()))) return;
	const storeDir = await runtime.plans.dirFor(ctx.cwd);
	await Promise.all([
		sweepQuietly(storeDir, { cwd: ctx.cwd }).catch(() => undefined),
		catchUpCloses(runtime, ctx, storeDir, pi).catch(() => undefined),
	]);
}

/** This extension entry file, as Pi records it for our tool registrations. */
function extensionEntryPath(): string | undefined {
	try {
		return fileURLToPath(import.meta.url);
	} catch {
		return undefined;
	}
}

function isPlanModeContext(message: AgentMessage): boolean {
	// Only the injected message carries this custom type. Matching on the marker
	// text would also capture (and drop) a real user message that contains it.
	return (message as AgentMessage & { customType?: string }).customType === "plan-mode-context";
}

/** What a caller may substitute for the shipped wiring; production passes nothing. */
export interface PlanDeps {
	/**
	 * Where a review's prefix comes from: the session's one server, on `serve`.
	 *
	 * A review binds no socket of its own, so a suite substitutes this to see the spec the
	 * review asks with — the session id it carries is the page's home — and answers a
	 * refusal, which stops `start` before it would open a browser.
	 */
	mount?: MountSource;
	/** Test seam: the repository identity the plan store and sweeps open under. */
	repo?: StoreRepo;
	/**
	 * When the start passes run: `background` by default (a start never waits for them), `await`
	 * lets a suite wait for the real passes, and `off` runs neither pass at all.
	 */
	startSweeps?: "background" | "await" | "off";
}

export default function planMode(pi: ExtensionAPI, deps: PlanDeps = {}): void {
	if (!isExtensionEnabled("plan")) return;
	// The record is the gate and the runtime's filter at once: `stack` composes the modes' tiers and
	// appends the hatch a refusal ends with, so the mode's active set, the call that is refused and the
	// line the model reads — including a hidden tool's direct call — all come from one body.
	// Facets answer the policy bus at session start; until then base policy alone answers and every
	// facet tool is conservatively unclassified.
	let policy = createPlanPolicy(pi);
	const policyView: Pick<Policy, "allows" | "verdict"> = {
		allows: (name) => policy.allows(name),
		verdict: (name, input) => policy.verdict(name, input),
	};
	// The ask tier's own gate: one dialog per call, a no that holds for the turn, and a yes a person may
	// make outlive it. Loaded on the first call that needs it, so a session that never reaches the ask
	// tier pays nothing for the dialog and the extension's static graph keeps its budget.
	let askGate: Promise<AskGate> | undefined;
	const ask = (): Promise<AskGate> => (askGate ??= import("./ask.ts").then((module) => module.createAskGate(pi)));
	const runtime = createPlanRuntime(pi, policyView, {
		entryPath: extensionEntryPath(),
		...(deps.repo === undefined ? {} : { repo: deps.repo }),
	});
	// The retention rule, loaded by the first request that needs it: a `context`
	// filter is not a surface a session start should pay for.
	let retention: Promise<typeof import("@gavin-hu/pi-bytefly/lib/host/notice.ts")> | undefined;
	/** The session this review serves as; its prefix lands on that session's one server. */
	let sessionId = "";
	/** The context a landing's answer writes through, captured at the session start. */
	let sessionCtx: ExtensionContext | undefined;
	const web = createLazyPlanWebReview(runtime.plans, {
		// Reached when a review starts, never at registration: a session that never opens a
		// page pays nothing for the server it would have asked for.
		mount:
			deps.mount ??
			((spec) =>
				import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts").then(({ requestMount }) => requestMount(pi, spec))),
		session: () => sessionId,
	});

	registerTools(pi, runtime, { web, policy: policyView });
	registerCommands(pi, runtime);
	registerPlansCommand(pi, runtime, web);

	pi.registerFlag("plan", {
		description: "Start in plan mode (read-only exploration)",
		type: "boolean",
		default: false,
	});

	// Another extension asks on these channels instead of calling a tool it cannot
	// reach from a command or editor context: `board` needs plan off before a lead
	// write, and bytefly's editor binds Shift+Tab to the toggle. The asker owns the
	// user's answer, so a toggle answers with the state it left.
	const unsubscribes: Array<() => void> = [];
	const listenForRequests = async (): Promise<void> => {
		// The channel literal loads with the session rather than at registration: it is one fact
		// nothing reads before a start, and the bus contract would otherwise be a module the entry
		// pays for on every launch.
		const { CARD_LANDED_CHANNEL } = await import("@gavin-hu/pi-bytefly/lib/host/events.ts");
		for (const unsubscribe of unsubscribes) unsubscribe();
		unsubscribes.length = 0;
		// The channel's own fact is the context it answers through; the rest of the guard — an object
		// with a `respond` — is `answerOn`'s, here because four other listeners needed it too.
		const answers = (request: PlanModeRequest): boolean => request.ctx !== undefined;
		unsubscribes.push(
			answerOn(
				pi,
				PLAN_LEAVE_REQUEST,
				(request) => {
					// Idempotent, and silent: a door entering another mode needs plan off, not a
					// notice about a mode it is leaving on its way somewhere else.
					if (runtime.isEnabled()) runtime.disable(request.ctx);
					return !runtime.isEnabled();
				},
				answers,
			),
		);
		// A landing is the plan's close now: the board announces the merge and the plan it names, and
		// this — the one writer of a ledger — stamps the answer into that file. A plan that cannot be
		// read, or a card that names none, is a notice and never a throw: the landing already happened.
		unsubscribes.push(
			pi.events.on(CARD_LANDED_CHANNEL, (payload: unknown) => {
				const landed = cardLandedOf(payload);
				const ctx = sessionCtx;
				if (landed === undefined || landed.plan === undefined || ctx === undefined) return;
				// The close is the plan's, the sentence is this caller's: one landing names one plan, while
				// the catch-up at a start reports a whole backlog in a line.
				const named = { ...landed, plan: landed.plan };
				void closeFromLanding(runtime, ctx, named, { pi })
					.then((closed) => {
						if (closed === undefined) return;
						ctx.ui.notify(
							`plan: ${closed.relativePath} closed by card #${named.card} at ${named.sha.slice(0, 7)} — ${closed.left}`,
							"info",
						);
					})
					.catch(() => undefined);
			}),
		);
		unsubscribes.push(
			answerOn(
				pi,
				PLAN_TOGGLE_REQUEST,
				(request) => {
					// The state it left, and a notice only when the branch moved: a refusal has already
					// said why, so "disabled" here would claim a change nobody made.
					const before = runtime.isEnabled();
					const after = runtime.toggle(request.ctx);
					if (after !== before) request.ctx.ui.notify(planModeNotice(after), "info");
					return runtime.isEnabled();
				},
				answers,
			),
		);
	};

	pi.on("session_start", async (_event, ctx) => {
		// A module moved since this process loaded plan leaves a deferred specifier below
		// naming a file the tree no longer has: fail here, once, naming it, rather than in
		// the tool call that would have loaded it.
		assertDeferredPresent(import.meta.url, ["index.ts"]);
		policy = createPlanPolicy(pi, collectPolicyContributions(pi));
		// `serve` keys the socket, the remembered port, and the pin by this id, and draws
		// the port chip in the context it filed with it: a review that asks under another
		// one gets a port nobody names.
		sessionId = ctx.sessionManager.getSessionId();
		sessionCtx = ctx;
		await listenForRequests();
		runtime.restore(ctx);
		// The store's bound is applied once per session, in the background: a session that starts
		// must not wait for a directory it may not need, and a sweep has nothing to say when it
		// finds the store inside the bound — one `readdir` of the count, then nothing. The landing
		// catch-up runs beside it on the same resolved directory: a landing closes a plan through
		// an event, and only a build that has the seam hears one, so a pane older than the seam
		// left its plan open for good and this pass repairs that from the board's own record.
		const startSweeps = deps.startSweeps ?? "background";
		if (startSweeps !== "off") {
			const passes = runStartPasses(runtime, ctx, pi).catch(() => undefined);
			if (startSweeps === "await") await passes;
			else void passes;
		}
	});
	pi.on("session_tree", (_event, ctx) => runtime.restore(ctx));
	/**
	 * The tick follows the list.
	 *
	 * A plan's step boxes are written from the todo rows that completed them, so the file says how far
	 * a run got after the session that ran it is gone. Additive, and only for a plan this build
	 * approved: nothing here clears a box, so a tick another session wrote is never erased by this
	 * one's list, and nothing here wakes an unsigned plan. The branch fold is loaded inside the
	 * handler, so registration does not pay a module for a list most sessions never complete.
	 */
	pi.on("tool_execution_end", async (event, ctx) => {
		if (event.isError || event.toolName !== TODO_TOOL || runtime.isEnabled()) return;
		const todos = await branchTodos(ctx.sessionManager.getBranch());
		const paths = new Set(todos.flatMap((todo) => (todo.planStep === undefined ? [] : [todo.planStep.path])));
		if (paths.size === 0) return;
		const { stateOf } = await runtime.deferred.planFile.get();
		for (const path of paths) {
			const file = await runtime.plans.read(ctx.cwd, path);
			if (file === undefined || stateOf(file.content).state !== "approved") continue;
			const marks = unmarkedSteps(path, extractPlanSteps(file.content), todos);
			if (marks.length === 0) continue;
			try {
				await runtime.plans.markSteps(ctx.cwd, file.path, marks);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				ctx.ui.notify(`plan: could not mark ${marks.length} step(s) in ${file.relativePath}: ${message}`, "warning");
			}
		}
	});

	// The command a bash call is running, by call id: the end event carries the result and not the
	// args, so the ask is recorded where it is made and the tick judged where it returns.
	const bashCommands = new Map<string, string>();
	pi.on("tool_execution_start", (event) => {
		if (event.toolName !== BASH_TOOL) return;
		const command = (event.args as { command?: unknown } | undefined)?.command;
		if (typeof command === "string" && command.trim() !== "") bashCommands.set(event.toolCallId, command);
	});
	// The claim's own `-- run:` command ticks it once it has run: the evidence the plan named was
	// run, which is what the line asserts — never that the claim holds. Judged claims have no
	// command, so they stay a person's tick. The session's own plan only: a store walk per command
	// would be a hundred reads for one box.
	pi.on("tool_execution_end", async (event, ctx) => {
		const command = bashCommands.get(event.toolCallId);
		if (command === undefined) return;
		bashCommands.delete(event.toolCallId);
		if (event.isError || event.toolName !== BASH_TOOL || runtime.isEnabled()) return;
		const path = runtime.lastPlanPath();
		if (path === undefined) return;
		const file = await runtime.plans.read(ctx.cwd, path);
		const { stateOf } = await runtime.deferred.planFile.get();
		if (file === undefined || stateOf(file.content).state !== "approved") return;
		const marks = checkMarks(file.content, command);
		if (marks.length === 0) return;
		try {
			await runtime.plans.markChecks(ctx.cwd, file.path, marks);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			ctx.ui.notify(`plan: could not tick ${marks.length} claim(s) in ${file.relativePath}: ${message}`, "warning");
		}
	});

	pi.on("session_shutdown", (_event, ctx) => {
		bashCommands.clear();
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void web.closeAll().catch(() => {});
		for (const unsubscribe of unsubscribes) unsubscribe();
		unsubscribes.length = 0;
		setChip(ctx.ui, STATUS_KEYS.planMode, undefined);
	});

	/**
	 * Why a tool call is blocked while planning, or undefined when it may proceed. One answer: the record's
	 * tier — the classes, the door read beside the tool's own schema, the rules a class cannot express —
	 * and, for `ask`, the human's.
	 */
	const blockedReason = async (
		toolName: string,
		input: unknown,
		ctx: ExtensionContext,
	): Promise<string | undefined> => {
		// Plan's own tool stays sanctioned: its actions decide for themselves whether they apply, and each
		// refuses outside its mode. The record answers `allow` for the name, and this check is the identity
		// that makes the answer this extension's — a same-named tool from another entry borrows nothing.
		if (runtime.isOwnTool(toolName)) return undefined;
		if (toolName === PLAN_TOOL) return `${PLAN_REFUSAL_PREFIX}${notReadOnly(toolName)} ${policy.hatch()}`;
		const verdict = policy.verdict(toolName, input);
		if (verdict.tier === "allow") return undefined;
		if (verdict.tier === "deny") return `${PLAN_REFUSAL_PREFIX}${verdict.why}`;
		const declined = await (await ask()).allow(ctx, planAskSubject(toolName, input), verdict);
		return declined === undefined ? undefined : `${PLAN_REFUSAL_PREFIX}${declined}`;
	};

	// Answer every call by its tier while planning: `allow` runs, `ask` prompts, `deny` is refused with the
	// hatch. The active-set gating above hides the deny tier; this is the guard for a tool already declared
	// in an in-flight request, and for the tools nobody knew about when the extension loaded.
	pi.on("tool_call", async (event, ctx) => {
		if (!runtime.isEnabled()) return undefined;
		const reason = await blockedReason(event.toolName, event.input, ctx);
		return reason ? { block: true, reason } : undefined;
	});

	// Tell the model it is planning, and restate an active goal so the plan is
	// designed against it. Reads the branch, so no extra model call is involved; the
	// fold loads here so registration does not pay a module for a turn that may never
	// be a planning turn.
	pi.on("before_agent_start", async (_event, ctx) => {
		if (!runtime.isEnabled()) return undefined;
		const { lastGoal } = await import("@gavin-hu/pi-bytefly/lib/record/goal/replay.ts");
		const goal = lastGoal(ctx.sessionManager.getBranch());
		return { message: { customType: "plan-mode-context", content: planModeContext(goal), display: false } };
	});

	// Keep stale plan-mode context out of later, non-plan turns (for example after /resume).
	pi.on("context", async (event) => {
		// The mode is read before the deferred load, so the flag describes the request being
		// filtered. Disabled with none of our own it answers `undefined` where this branch used to
		// hand back the list unchanged: the host sees the same messages, and the helper's one no-op
		// rule is what lets the five handlers share one body.
		const active = runtime.isEnabled();
		const { retainNewest } = await (retention ??= import("@gavin-hu/pi-bytefly/lib/host/notice.ts"));
		const kept = retainNewest(event.messages, isPlanModeContext, { active });
		return kept ? { messages: kept } : undefined;
	});
}
