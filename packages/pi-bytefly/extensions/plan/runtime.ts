/**
 * Session-scoped state and tool gating for plan mode.
 *
 * Enabling plan mode removes every tool the policy does not consider read-only
 * from the active set, and keeps the one `plan` tool active in both modes: its
 * actions are what ask to enter, save the artifact under the plans directory,
 * present it, sign it, and leave. Disabling restores exactly what it hid. The
 * enabled flag is persisted as a custom session entry so `/resume` and `/tree`
 * follow the branch, and it is also mirrored into the footer status. The review
 * baseline travels the same way, as one digest per heading section, so the
 * changed-section markers survive a resume too.
 *
 * The `plan` tool's `write` action is the one sanctioned write while planning. The
 * read-only guard in `index.ts` permits that tool only when the registered one is
 * this extension's (matched by source path), so a same-named tool from another
 * extension cannot borrow the exemption, and each action refuses outside its mode.
 */

import { basename, resolve } from "node:path";
import { Buffer } from "node:buffer";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { PLAN_MODE_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { toolResultDetails } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { GIT_TOOL, PLAN_TOOL as PLAN_TOOL_NAME } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { createToolSetNarrowings } from "./tools/tool-set.ts";
import { GLYPHS, setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { createPlanStore, type PlanFiles, type PlanLedger } from "./plans.ts";
import { sameSections, reviewText, sectionDigests, type SectionDigest } from "./doc/digest.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import type { Policy } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import type { ReviewSurface } from "./render/dialog.ts";

import type {
	PlanDeferred,
	PlanEnterConsentEntry,
	PlanModeEntry,
	ReviewBaselineEntry,
	SeededStepsEntry,
} from "./types.ts";

/** The one model-facing tool: every planning verb is one of its actions. */
export const PLAN_TOOL = PLAN_TOOL_NAME;

/**
 * The verbs and fields are `doc/verbs.ts`'s, re-exported here so the schema, guard and prompts read
 * one table. `present` asks and signs the answer the person gives — one verb, because a second call
 * to record an answer already given is a window in which the plan can move.
 */
export { PLAN_ACTIONS, PLAN_FIELDS, type PlanAction } from "./doc/verbs.ts";
/** Custom-entry type used for plan-mode state. */
export const STATE_TYPE = PLAN_MODE_ENTRY_TYPE;
/** Custom-entry type used for a plan's review baseline. */
export const BASELINE_TYPE = "plan-baseline";
/**
 * Largest plan text one baseline may copy into the branch, in bytes.
 *
 * The entry carries the plan's words so the next review can draw what a block replaced, and the
 * branch pays for every byte on `/resume`. The store's biggest plan is 37.7 KiB of review text and
 * its ceiling is 256 KiB (`MAX_PLAN_BYTES`), so 64 KiB covers every plan this repository has while
 * staying a quarter of one plan's limit; past it the baseline keeps its digests and the page draws
 * no diff rather than a wrong one.
 */
export const MAX_BASELINE_TEXT = 64 * 1024;
/** Custom-entry type used for the steps one approval seeded, so a re-approval can replace them. */
export const SEEDED_TYPE = "plan-seeded";
/** Custom-entry type used for the person's once-per-session grant to the model's `enter`. */
export const ENTER_CONSENT_TYPE = "plan-enter-consent";

/** Longest plan-file basename shown in the footer chip. */
const STATUS_NAME_LENGTH = 28;

/**
 * The tools plan mode keeps in the active set in both modes.
 *
 * The `plan` tool is here because every other tool follows the policy, which is about writing files
 * and cannot answer for a tool whose actions are the mode's own verbs: hiding it while planning would
 * hide the way to write the plan and the way out. The `git` reader is here because the tool is
 * registered inactive and admitted by its `none` class alone, so without this ask a mode with no
 * shell would read no repository history at all. A name nobody registered is dropped by the registry,
 * so a disabled `git` extension costs this a re-derive and nothing else.
 */
const MODE_TOOLS = [PLAN_TOOL, GIT_TOOL];

/** The name plan mode's narrowing answers to in the host's registry. */
const PLAN_OWNER = "plan";

export interface PlanRuntime {
	/** Whether plan mode is currently on. */
	isEnabled(): boolean;
	/**
	 * Whether the person allowed the model's `enter` for this session — a grant the branch carries,
	 * so `/resume` and a hop after it keep the answer while a hop before it asks again.
	 */
	enterAllowed(): boolean;
	/** Record that grant for the rest of this session, and on the branch for the next process. */
	rememberEnter(): void;
	/**
	 * Turn plan mode on, and answer the sentence a refusal would carry.
	 *
	 * `undefined` while it worked. The shape stays because the doors that enter have to say what
	 * happened, and a mode switch with nothing to refuse is not a reason to leave them a hole to fill
	 * with a sentence of their own.
	 */
	enable(ctx: ExtensionContext): string | undefined;
	disable(ctx: ExtensionContext): void;
	/** Flip the mode, and answer the state it left: `true` only when plan mode is on afterwards. */
	toggle(ctx: ExtensionContext): boolean;
	/** Restore state from the branch and the `--plan` flag. */
	restore(ctx: ExtensionContext): void;
	/** Plan-file storage for the `write` and `present` actions. */
	plans: PlanFiles;
	/** Ledger and body writes: approval, close, ticks and review notes. */
	ledger: PlanLedger;
	/** The one-time migration line the store has to show, consumed once. */
	takeNotice(): string | undefined;
	/** The repository seam this runtime forwards to its store and sweeps, when one was supplied. */
	readonly repo?: StoreRepo;
	/**
	 * The six modules a call needs and registration does not: one loader each, so a target has
	 * one `import()` literal and every site shares its first load.
	 */
	deferred: PlanDeferred;
	/** Whether `toolName` is the `plan` tool (not a same-named impostor) the read-only guard exempts. */
	isOwnTool(toolName: string): boolean;
	/** Path of the most recently written plan, for the footer chip. */
	lastPlanPath(): string | undefined;
	/** Remember a written plan and repaint the footer. */
	setLastPlan(ctx: ExtensionContext, path: string): void;
	/** The sections the last review of `path` showed, restored with the branch. */
	reviewed(path: string): SectionDigest[] | undefined;
	/** The words that review showed, when the branch carries them; absent for one an earlier build wrote. */
	shownText(path: string): string | undefined;
	/** Remember what a review just showed, as a session entry on this branch. */
	markReviewed(path: string, content: string): void;
	/** The review surface this session remembered for `path`, when it has one. */
	reviewSurfaceFor(path: string): ReviewSurface | undefined;
	/** Remember the review surface chosen for `path` this session. */
	rememberReviewSurface(path: string, surface: ReviewSurface): void;
	/** The `/plans` view surface this session remembered, when it has one. */
	viewSurface(): ReviewSurface | undefined;
	/** Remember the `/plans` view surface chosen this session. */
	rememberViewSurface(surface: ReviewSurface): void;
	/** The todo items this plan's approvals seeded and still own, or undefined. */
	seeded(path: string): string[] | undefined;
	/** Record the items those approvals own now, so a re-approval can replace them. */
	markSeeded(path: string, steps: readonly string[]): void;
}

/** What the branch carries: the last plan-mode state, a baseline per plan, and the plan it last wrote. */
interface BranchState {
	mode: PlanModeEntry | undefined;
	/** The plan the branch last wrote, which is the name the footer chip shows. */
	lastPlan: string | undefined;
	baselines: Map<string, SectionDigest[]>;
	/** The words each baseline saw, per plan path, when the branch carries them. */
	shown: Map<string, string>;
	/** The step texts each approval appended, per plan path. */
	seeded: Map<string, string[]>;
	/** Whether the branch carries the person's grant for this session's `enter`. */
	enterAllowed: boolean;
}

/** Well-formed `{ title, digest }` pairs from untrusted branch data, or undefined. */
function readSections(value: unknown): SectionDigest[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const sections: SectionDigest[] = [];
	for (const raw of value) {
		const section = raw as { title?: unknown; digest?: unknown; blocks?: unknown } | null | undefined;
		if (typeof section?.title !== "string" || typeof section.digest !== "string") return undefined;
		// Branch data is untrusted, so the block digests are kept only when they are a list
		// of strings: a baseline written before block marks simply has none, and one that
		// holds something else is read at section depth rather than repaired.
		const blocks = Array.isArray(section.blocks)
			? section.blocks.filter((entry): entry is string => typeof entry === "string")
			: undefined;
		sections.push(
			blocks === undefined
				? { title: section.title, digest: section.digest }
				: { title: section.title, digest: section.digest, blocks },
		);
	}
	return sections;
}

/**
 * The last plan-mode state, the last review baseline per plan, and the plan last
 * written. One pass, because reading the branch walks the whole session.
 */
function readBranchState(ctx: ExtensionContext): BranchState {
	let mode: PlanModeEntry | undefined;
	let lastPlan: string | undefined;
	let enterAllowed = false;
	const baselines = new Map<string, SectionDigest[]>();
	const shown = new Map<string, string>();
	const seeded = new Map<string, string[]>();
	for (const raw of ctx.sessionManager.getBranch()) {
		// A `write` result is where "the plan this branch last wrote" lives, so replaying it
		// is what keeps the chip naming that plan after `/resume` or a `/tree` hop. Only the
		// write: a baseline also names a plan, and a view opened from `/plans` names one
		// the session may never have written, which is not a plan it is holding.
		const write = toolResultDetails(raw, PLAN_TOOL);
		if (write) {
			if (write.action === "write" && typeof write.path === "string") lastPlan = resolve(write.path);
			continue;
		}
		const entry = raw as { type?: string; customType?: string; data?: unknown };
		if (entry.type !== "custom") continue;
		if (entry.customType === STATE_TYPE) {
			const data = entry.data as { enabled?: unknown; removed?: unknown } | null | undefined;
			if (typeof data?.enabled !== "boolean") continue;
			// Branch data is untrusted; keep only string tool names. The list is the registry's memory
			// written down, so a process that never saw the branch can adopt it (#1154).
			const removed = Array.isArray(data.removed)
				? data.removed.filter((name): name is string => typeof name === "string")
				: undefined;
			mode = removed ? { enabled: data.enabled, removed } : { enabled: data.enabled };
			continue;
		}
		if (entry.customType === ENTER_CONSENT_TYPE) {
			const data = entry.data as { allow?: unknown } | null | undefined;
			// Branch data is untrusted: only the one word this build wrote is a grant, and a branch
			// that carries none reads as a session that was never asked.
			if (data?.allow === "session") enterAllowed = true;
			continue;
		}
		if (entry.customType === SEEDED_TYPE) {
			const data = entry.data as { path?: unknown; steps?: unknown } | null | undefined;
			if (typeof data?.path !== "string" || !Array.isArray(data.steps)) continue;
			// Branch data is untrusted: keep only the strings a step can be.
			seeded.set(
				resolve(data.path),
				data.steps.filter((text): text is string => typeof text === "string"),
			);
			continue;
		}
		if (entry.customType !== BASELINE_TYPE) continue;
		const data = entry.data as { path?: unknown; sections?: unknown } | null | undefined;
		if (typeof data?.path !== "string") continue;
		const sections = readSections(data.sections);
		// Last entry per path wins, the same rule the mode entry follows. The key is
		// canonical, so a path recorded on another platform or relative to another cwd
		// still answers a lookup for the plan it names.
		if (sections) baselines.set(resolve(data.path), sections);
		// The words travel beside the digests, and a baseline written before they did simply
		// carries none: a review then draws no diff rather than one it cannot stand behind.
		const text = (data as { text?: unknown }).text;
		if (typeof text === "string" && Buffer.byteLength(text, "utf8") <= MAX_BASELINE_TEXT)
			shown.set(resolve(data.path), text);
	}
	return { mode, lastPlan, baselines, shown, seeded, enterAllowed };
}

/** One terminal-safe line for the footer chip. */
function statusName(path: string): string {
	const name = sanitizeLine(basename(path).replace(/\.md$/i, ""));
	if (!name) return "plan";
	return truncateToWidth(name, STATUS_NAME_LENGTH, "…");
}

/**
 * The record every site reaches its deferred modules through.
 *
 * One `lazy` per target and one literal per target: a module the entry defers from several
 * places — the store's writes, the sweep after a save, the one at session start — is evaluated
 * once, and a site that already holds the runtime needs no parameter of its own. `lazy`
 * remembers a successful load only, so a failed one can be asked again.
 */
export function planDeferred(): PlanDeferred {
	return {
		planFiles: lazy(() => import("./plan-files.ts")),
		planCompose: lazy(() => import("./plan-compose.ts")),
		planFile: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts")),
		prune: lazy(() => import("./prune.ts")),
		storePaths: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts")),
		planConfig: lazy(() => import("./config.ts")),
		planNote: lazy(() => import("./plan-note.ts")),
	};
}

export function createPlanRuntime(
	pi: ExtensionAPI,
	policy: Pick<Policy, "allows">,
	options: { entryPath?: string; repo?: StoreRepo } = {},
): PlanRuntime {
	let enabled = false;
	/** The person's grant for this session's `enter`, replayed from the branch (#1455). */
	let enterGranted = false;
	let lastPlanPath: string | undefined;
	// The section digests each plan path last showed in a review, so the next review
	// can mark what changed. Persisted with the branch, so `/resume` and `/tree`
	// compare against the review this branch actually showed.
	const reviewedPlans = new Map<string, SectionDigest[]>();
	/** The words those digests were read from, so a review can draw what a block replaced. */
	const shownTexts = new Map<string, string>();
	/** The steps each approval appended, so the next approval can replace its own leftovers. */
	const seededPlans = new Map<string, string[]>();
	/** Surfaces chosen this session; leaving plan mode forgets them so a new run asks again. */
	const reviewSurfaces = new Map<string, ReviewSurface>();
	let viewSurfaceChoice: ReviewSurface | undefined;
	const clearSurfaces = (): void => {
		reviewSurfaces.clear();
		viewSurfaceChoice = undefined;
	};
	const deferred = planDeferred();
	const store = createPlanStore(pi, { deferred, ...(options.repo === undefined ? {} : { repo: options.repo }) });
	const plans: PlanFiles = {
		dirFor: store.dirFor,
		write: store.write,
		read: store.read,
		remove: store.remove,
		index: store.index,
	};
	const ledger: PlanLedger = {
		setApproval: store.setApproval,
		close: store.close,
		markSteps: store.markSteps,
		markChecks: store.markChecks,
		saveFeedback: store.saveFeedback,
	};
	// What plan mode hides is the registry's, and only names it hid itself come back: a list kept here
	// would be a second memory of a set that has one owner (#1154).
	const tools = createToolSetNarrowings(pi);

	/**
	 * Whether `toolName` is plan's own registration, matched by the entry path the
	 * host recorded. Older hosts may not record a source; only a recorded mismatch
	 * is rejected.
	 */
	const isOwnTool = (toolName: string): boolean => {
		if (toolName !== PLAN_TOOL) return false;
		const info = pi.getAllTools().find((tool) => tool.name === toolName);
		const source = info?.sourceInfo?.path;
		return (
			source === undefined ||
			options.entryPath === undefined ||
			realPathOfNearest(source) === realPathOfNearest(options.entryPath)
		);
	};

	/** Apply the enabled mode to the active set: one engagement, decided by the registry. */
	const applyMode = (): void => {
		if (enabled)
			tools.engage({ owner: PLAN_OWNER, policy: { isAllowed: (name) => policy.allows(name) }, tools: MODE_TOOLS });
		else tools.disengage(PLAN_OWNER);
	};

	const statusText = (): string =>
		lastPlanPath ? `${GLYPHS.plan} plan · ${statusName(lastPlanPath)}` : `${GLYPHS.plan} plan`;

	const setStatus = (ctx: ExtensionContext): void => {
		// Published unstyled: the chip's text is what a footer without bytefly shows, and
		// bytefly's mode segment paints the mode by role instead of reading this pill.
		setChip(ctx.ui, STATUS_KEYS.planMode, enabled ? statusText() : undefined);
	};

	const setEnabled = (next: boolean, ctx: ExtensionContext | undefined, persist: boolean): void => {
		const changed = next !== enabled;
		// A redundant enable — a `session_tree` restore while already on — engages again under the same
		// owner and the registry re-derives, so nothing here has to remember what was hidden.
		enabled = next;
		if (!next) clearSurfaces();
		applyMode();
		if (persist && changed) {
			// The list the registry hid for this mode, written down: a branch the process never saw is
			// the one thing a derive cannot recover, so this is the registry's memory serialised, not a
			// second one (#1154).
			pi.appendEntry(STATE_TYPE, {
				enabled,
				...(next ? { removed: tools.hidden(PLAN_OWNER) } : {}),
			} satisfies PlanModeEntry);
		}
		if (ctx) setStatus(ctx);
	};

	/**
	 * Turn plan mode on: the one door the tool's `enter`, another extension's request and Shift+Tab's
	 * toggle all reach. Nothing refuses it any more — the seat is a lease in the store rather than a
	 * mode beside this one, so a branch cannot be both and there is no other mode to be held out
	 * of (#1133).
	 */
	const enterPlan = (ctx: ExtensionContext): undefined => {
		setEnabled(true, ctx, true);
		return undefined;
	};

	return {
		isEnabled: () => enabled,
		enterAllowed: () => enterGranted,
		rememberEnter: () => {
			// Written once: the closure answers the rest of the session, and the entry answers the next
			// process that resumes this branch.
			if (enterGranted) return;
			enterGranted = true;
			pi.appendEntry(ENTER_CONSENT_TYPE, { allow: "session" } satisfies PlanEnterConsentEntry);
		},
		enable: (ctx) => enterPlan(ctx),
		disable: (ctx) => setEnabled(false, ctx, true),
		toggle: (ctx) => {
			// The state it left, not the sentence: a toggle has no one to explain a refusal to, and the
			// key that pressed it shows the mode off.
			if (!enabled) {
				enterPlan(ctx);
				return true;
			}
			setEnabled(false, ctx, true);
			return false;
		},
		restore: (ctx) => {
			const branch = readBranchState(ctx);
			lastPlanPath = branch.lastPlan;
			// The grant belongs to the branch too: a hop that lands before it asks again.
			enterGranted = branch.enterAllowed;
			// The baseline belongs to the branch that was reviewed: a plan this branch
			// never showed has no digest here, so nothing looks changed until it does.
			reviewedPlans.clear();
			for (const [path, sections] of branch.baselines) reviewedPlans.set(path, sections);
			shownTexts.clear();
			for (const [path, text] of branch.shown) shownTexts.set(path, text);
			seededPlans.clear();
			for (const [path, steps] of branch.seeded) seededPlans.set(path, steps);
			const persisted = branch.mode;
			// `--plan` starts a fresh session in plan mode; an explicit persisted
			// choice (including a later disable) wins over the launch flag.
			const fromFlag = persisted === undefined && pi.getFlag("plan") === true;
			const next = fromFlag || persisted?.enabled === true;
			// The host has already put the target branch's declared tools back, and the entry carries the
			// list that branch hid — so the registry adopts that memory and derives from both, rather than
			// re-adding a list of its own on top (#1154).
			tools.reset(next ? persisted?.removed : []);
			enabled = next;
			if (!next) clearSurfaces();
			applyMode();
			if (ctx) setStatus(ctx);
		},
		plans,
		ledger,
		takeNotice: () => store.takeNotice(),
		...(options.repo === undefined ? {} : { repo: options.repo }),
		deferred,
		isOwnTool,
		lastPlanPath: () => lastPlanPath,
		setLastPlan: (ctx, path) => {
			lastPlanPath = path;
			setStatus(ctx);
		},
		reviewed: (path) => reviewedPlans.get(resolve(path)),
		reviewSurfaceFor: (path) => reviewSurfaces.get(resolve(path)),
		rememberReviewSurface: (path, surface) => {
			reviewSurfaces.set(resolve(path), surface);
		},
		viewSurface: () => viewSurfaceChoice,
		rememberViewSurface: (surface) => {
			viewSurfaceChoice = surface;
		},
		shownText: (path) => shownTexts.get(resolve(path)),
		seeded: (path) => seededPlans.get(resolve(path)),
		markSeeded: (path, steps) => {
			const key = resolve(path);
			const previous = seededPlans.get(key);
			seededPlans.set(key, [...steps]);
			// Approving the same text again must not grow the branch, the rule `markReviewed`
			// follows below.
			if (previous?.length === steps.length && previous.every((text, index) => text === steps[index])) return;
			pi.appendEntry(SEEDED_TYPE, { path: key, steps: [...steps] } satisfies SeededStepsEntry);
		},
		markReviewed: (path, content) => {
			const key = resolve(path);
			const sections = sectionDigests(content);
			// The words, not only where they moved: a diff needs the text a person read, and the
			// digests cannot say it. Over the bound the branch keeps the digests alone.
			const text = reviewText(content);
			const kept = Buffer.byteLength(text, "utf8") <= MAX_BASELINE_TEXT ? text : undefined;
			const previous = reviewedPlans.get(key);
			const previousText = shownTexts.get(key);
			// A screen shown again over the same content must not grow the branch.
			if (previous !== undefined && sameSections(previous, sections) && previousText === kept) return;
			reviewedPlans.set(key, sections);
			if (kept === undefined) shownTexts.delete(key);
			else shownTexts.set(key, kept);
			pi.appendEntry(
				BASELINE_TYPE,
				(kept === undefined
					? { path: key, sections }
					: { path: key, sections, text: kept }) satisfies ReviewBaselineEntry,
			);
		},
	};
}
