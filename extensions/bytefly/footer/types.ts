/**
 * The footer's data model.
 *
 * The bar is built in three stages: a `StatusSnapshot` gathers the data, the
 * snapshot becomes `LineSpec`s of `Segment`s, and the layout engine renders
 * each line for the available width. Price-configuration types live in
 * `./price/types.ts`.
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import type { Currency } from "./price/types.ts";

/** One usage-bearing session entry, reduced to what pricing needs. */
export interface UsageRecord {
	provider: string | null;
	model: string | null;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** Pi's recorded cost for this record, in USD. */
	recordedCost: number;
	/** Epoch milliseconds, or `null` when the entry carries no usable timestamp. */
	at: number | null;
	/** Only an assistant call sets a cache hit rate. */
	isAssistant: boolean;
}

/** Cumulative token/cost totals across the session branch. */
export interface UsageTotals {
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	/** Cost in the configured currency: rated in CNY mode, Pi's recorded amount in USD mode. */
	cost: number;
}

/**
 * One model this session could not price, as the key that would price it.
 *
 * The key is the `price.rates` vocabulary — `provider/model`, with `*` standing in
 * for a side the record does not name — so it is copy-pasteable into the config.
 */
export interface UnpricedModel {
	key: string;
	/** How many records in this session carried it. */
	records: number;
}

/**
 * The totals plus the records the mode had no rate for.
 *
 * CNY has no fallback, so those records contribute no cost at all. USD falls back
 * to Pi's recorded amount — except when that amount is `0`, which is what Pi
 * records for a model its own catalog cannot price, and then nothing has priced
 * the record either. Both cases want the same fix, so they are one list: the
 * models, and the key that would price each. `unpriced` is summed from it, so the
 * count and the names cannot disagree.
 */
export interface PricedUsage extends UsageTotals {
	unpriced: number;
	unpricedModels: UnpricedModel[];
}

/** Context-window usage for the active model. */
export interface ContextInfo {
	/** Estimated tokens, or `null` when unknown (for example right after compaction). */
	tokens: number | null;
	contextWindow: number;
	/** Usage as a percentage of the window, or `null` when unknown. */
	percent: number | null;
}

/** The active model, reduced to what the bar shows. */
export interface ModelInfo {
	id: string;
	provider: string;
	reasoning: boolean;
}

/** Everything the bar needs, gathered once per render. */
export interface StatusSnapshot {
	/**
	 * The name the bar draws for this session: the label a join settled for it, resolved against
	 * the team.
	 *
	 * `null` is "no join recorded a name the team holds", which draws nothing at all. Being on the
	 * bus is the only way to a name here — Pi's own session name is never one — and even a join's
	 * label is no claim: a name the team does not hold is no teammate, and the bar names nobody
	 * rather than inventing one.
	 */
	teammateName: string | null;
	/**
	 * The directory the session works in, exactly as `ctx.cwd` reports it; the empty string draws no cell.
	 *
	 * The live directory, never a repository's name: a session in a worktree or a subdirectory is the
	 * case the cell exists for, and the value is a field of the context rather than a read — so a frame
	 * asks for it and pays nothing, and a directory that moves inside a run is right on the next frame.
	 *
	 * It is drawn as it arrived, without resolving symlinks: resolving is `node:fs`, and the bar's rule
	 * is that a render touches no file. A cwd Pi handed over unresolved therefore takes the `..`
	 * spelling rather than the `~` one, which is true of the path it is, just less short.
	 */
	cwd: string;
	/**
	 * The home directory a path shortens against, or `undefined` when none is known.
	 *
	 * Resolved once when the reader is built, never per frame: `os.homedir()` may read the password
	 * database when the environment states no `HOME`, and a render must not.
	 */
	home: string | undefined;
	/**
	 * How many messages wait in this session's inbox, or `0` when none do or nothing could be read.
	 *
	 * A count, not a read on the frame: the number is a held value the bar asks for, refreshed on the
	 * roster tick beside the teammate's name, and the mail it describes is never consumed.
	 */
	mail: number;
	/**
	 * How far the branch is from the commit it tracks, or `null` when nothing does.
	 *
	 * `null` is the ordinary answer for a fresh branch with no upstream, for a detached head, and for a
	 * read that has not landed yet: the chip draws no counts rather than `+0 −0`. Held off frame like the
	 * name — a count is a git read, and a render never spawns one.
	 */
	tracking: Tracking | null;
	/** Branch name, `null` when not in a repository, `"detached"` on detached HEAD. */
	branch: string | null;
	/** Extension status texts (from `ctx.ui.setStatus`), including `worktree`. */
	statuses: ReadonlyMap<string, string>;
	model: ModelInfo | null;
	thinkingLevel: ThinkingLevel | null;
	context: ContextInfo;
	/** The session's totals, with the records nothing could price riding along. */
	usage: PricedUsage;
	/** How `usage.cost` is rendered. */
	currency: Currency;
	/** Latest cache hit rate as a percentage, or `null` when unknown. */
	cacheHitRate: number | null;
	providerCount: number;
	/**
	 * What this session's delegated child runs spent, priced like `usage` but kept
	 * apart from it: the session total never includes child spend.
	 */
	delegation: DelegationTotals;
}

/** Child-run totals: how many runs finished, and what the retained window spent. */
export interface DelegationTotals {
	runs: number;
	usage: UsageTotals;
}

/** One renderable piece of a line. */
/**
 * One reduction a cell can still make: the form it takes, and the rung the row adopts it at.
 *
 * A rung is a fact about the *reduction*, not about the cell — "the port loses its number" and "the
 * cache rate goes" may share one, but a shallow chip and a deep path may not, which is what keeps a
 * cell with eleven forms from spending the whole bar's slack before a cell with three takes its first
 * step. `LADDER` in `config.ts` is the one table the rungs are read from.
 */
export interface Shift {
	text: string;
	rung: number;
	/**
	 * Whether every such step on the row is taken with this one, rather than after it.
	 *
	 * A rung ranks cells against each other; it cannot make them move at the same instant, because the
	 * row takes one reduction per pass and stops the moment it fits. That is right for cells stating
	 * different facts, and wrong for the one fact stated twice: the count badges mark this step so the
	 * bar cannot draw a tight `✗1` beside a spaced `✉ 1` at some width between the two.
	 */
	together?: boolean;
}

export interface Segment {
	id: string;
	/** The cell as it starts: its widest form. */
	text: string;
	/**
	 * Every reduction it may still make, in the order it makes them, and at most two on most cells: a
	 * cell that shortened for ever would hoard the ladder while a shallower one vanished.
	 */
	shifts: readonly Shift[];
	/**
	 * The rung at which the cell leaves the row, or `null` to keep it at its last form for ever.
	 *
	 * `null` is a promise, not a default: the mode, the branch, the model, the gauge's percent and the
	 * bar's three decisions cannot leave it, because nothing else states them.
	 */
	drop: number | null;
	/** Styled separator printed before this segment when it is not first. */
	separator: string;
}

/** A footer line split into a left and an optional right zone. */
export interface LineSpec {
	left: Segment[];
	right: Segment[];
}

/** The subset of `ReadonlyFooterDataProvider` the bar consumes. */
export interface FooterData {
	getGitBranch(): string | null;
	getExtensionStatuses(): ReadonlyMap<string, string>;
	getAvailableProviderCount(): number;
	onBranchChange(callback: () => void): () => void;
}

/** The subset of `TUI` the bar consumes. */
export interface TuiLike {
	requestRender(): void;
}
