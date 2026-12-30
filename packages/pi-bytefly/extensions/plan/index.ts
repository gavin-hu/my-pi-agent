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
 * back and sign the answer.
 *
 * Toggle with `/plan` (or Shift+Tab, which bytefly's editor binds), or start with
 * `--plan`. The state is
 * persisted as a custom session entry, so it follows the active branch.
 *
 * Load with:  pi --extension ./extensions/plan
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { fileURLToPath } from "node:url";
import { answerOn } from "@gavin-hu/pi-bytefly/lib/host/bus-request.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { isPursued, type Goal } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import {
	PLAN_LEAVE_REQUEST,
	PLAN_TOGGLE_REQUEST,
	type PlanModeRequest,
} from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import {
	collectPolicyContributions,
	policyGatePresent,
	registerPolicyMode,
	type Mode,
	type Policy,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { QUESTION_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { planModeNotice, registerCommands } from "./commands.ts";
import { contractBullets } from "./doc/contract.ts";
import { PLAN_APPROVAL_SENTENCE } from "./doc/verbs.ts";
import { createToolGate } from "./gate.ts";
import { closeFromLanding, runStartPasses } from "./landing.ts";
import { registerPlansCommand } from "./plans-command.ts";
import { createPlanPolicy, planPolicyMode } from "./policy.ts";
import { createPlanRuntime } from "./runtime.ts";
import { registerToolTicks } from "./tool-ticks.ts";
import { registerTools } from "./tools/register.ts";
import { createLazyPlanWebReview, reviewStoreOf } from "./web/web-lazy.ts";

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
		"- Nothing changes the tree: writes, edits, shells, jobs and git's writers are refused. `git fetch`, `web_search`, `web_fetch`, a record write and `memory` writes ask the human first; `memory list` reads, and a record write that runs a command is refused.",
		"- Read the repository with the `git` tool: it is active here and takes no shell.",
		// One line, not the 170 the old one spent: the write→present lifecycle is the tool's own
		// guideline, and the shape below is what a planning turn actually gets wrong.
		`- ${PLAN_APPROVAL_SENTENCE}.`,
		// The shape is document.ts's one table, not prose here: a prompt that spells its own copy is how
		// this line came to teach promise fields and `## Steps` that `write` refuses.
		...contractBullets(),
		"- Delegate exploration with subagent.",
		"- `codemode` scripts ask once; every nested call is judged again, so a refused tool stays refused inside a script.",
		"- While planning, `goal` and `todo` are refused: approval sets the goal and seeds the todo list.",
		`- To choose between approaches, ask with ${QUESTION_TOOL} before finalizing.`,
	];
	if (goal && isPursued(goal)) {
		lines.push(`- Current session goal: ${clip(sanitizeLine(goal.objective), GOAL_CONTEXT_CHARS)}`);
	}
	return lines.join("\n");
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
	/** The active plan mode record the shared gate collects while planning. */
	let activeMode: Mode | undefined;
	const policyView: Pick<Policy, "allows" | "verdict"> = {
		allows: (name) => policy.allows(name),
		verdict: (name, input) => policy.verdict(name, input),
	};
	const runtime = createPlanRuntime(pi, policyView, {
		entryPath: extensionEntryPath(),
		...(deps.repo === undefined ? {} : { repo: deps.repo }),
	});
	const gate = createToolGate(pi, runtime, () => policy);
	// The retention rule, loaded by the first request that needs it: a `context`
	// filter is not a surface a session start should pay for.
	let retention: Promise<typeof import("@gavin-hu/pi-bytefly/lib/host/notice.ts")> | undefined;
	/** The session this review serves as; its prefix lands on that session's one server. */
	let sessionId = "";
	/** The context a landing's answer writes through, captured at the session start. */
	let sessionCtx: ExtensionContext | undefined;
	const web = createLazyPlanWebReview(reviewStoreOf(runtime.plans, runtime.ledger), {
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
	registerToolTicks(pi, runtime);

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
		// The artifact contract loads with the session rather than at registration: it is one fact
		// nothing reads before a start, and the bus contract would otherwise be a module the entry
		// pays for on every launch.
		const { ARTIFACT_LANDED } = await import("@gavin-hu/pi-bytefly/lib/host/artifacts.ts");
		for (const unsubscribe of unsubscribes) unsubscribe();
		unsubscribes.length = 0;
		unsubscribes.push(
			registerPolicyMode(pi, () => (runtime.isEnabled() && activeMode !== undefined ? [activeMode] : [])),
		);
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
		// A landing is the plan's close now: the neutral artifact event announces the merge and the
		// artifact it names, and this — the one writer of a ledger — stamps the answer into the plan
		// ledger for kind `plan`. A plan that cannot be read, or a kind this store does not own, is a
		// notice and never a throw: the landing already happened.
		unsubscribes.push(
			ARTIFACT_LANDED.on(pi, (landed) => {
				const ctx = sessionCtx;
				if (landed.kind !== "plan" || ctx === undefined) return;
				// The close is the plan's, the sentence is this caller's: one landing names one plan, while
				// the catch-up at a start reports a whole backlog in a line.
				void closeFromLanding(runtime, ctx, landed, { pi })
					.then((closed) => {
						if (closed === undefined) return;
						ctx.ui.notify(
							`plan: ${closed.relativePath} closed by landing ${landed.name} at ${landed.merge.slice(0, 7)} — ${closed.left}`,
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
		const contributions = collectPolicyContributions(pi);
		activeMode = planPolicyMode(contributions);
		policy = createPlanPolicy(pi, contributions);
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

	pi.on("session_shutdown", (_event, ctx) => {
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void web.closeAll().catch(() => {});
		for (const unsubscribe of unsubscribes) unsubscribe();
		unsubscribes.length = 0;
		setChip(ctx.ui, STATUS_KEYS.planMode, undefined);
	});

	// Answer every call by its tier while planning: `allow` runs, `ask` prompts, `deny` is refused with the
	// hatch. The active-set gating above hides the deny tier; this is the guard for a tool already declared
	// in an in-flight request, and for the tools nobody knew about when the extension loaded.
	pi.on("tool_call", async (event, ctx) => {
		if (!runtime.isEnabled()) return undefined;
		// The session's owning gate collects this mode when the capability extension is loaded; this
		// gate stays as the fallback for a session that disabled it or loaded plan alone.
		if (policyGatePresent(pi)) return undefined;
		const reason = await gate.blockedReason(event.toolName, event.input, ctx);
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
