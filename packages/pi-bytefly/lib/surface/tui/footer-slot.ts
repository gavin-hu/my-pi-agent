/**
 * The footer slot and contribution contract: what another pack adds to a pack's footer bar.
 *
 * A bar is its owner's shell: the owner decides the rows, the reduction ladder and its own cells.
 * Another pack adds cells through this keyed contract over `pi.events` — it registers one
 * contribution, the bar collects the loaded contributions when it installs, asks them to refresh on
 * its own cadence and whenever the neutral refresh signal fires, and paints the cells they return at
 * named slots. A slot anchors a cell to one line and zone, optionally before or after a base cell id,
 * so the owner keeps its own order: a cell contributed before `cwd` opens the left zone, and one
 * contributed after `alert` sits among the decisions.
 *
 * A cell is read from the contribution's held state, never from a frame-time read: `refresh` is the
 * only place a contribution may reach a file or a store, and it returns whether what it draws moved.
 * A failure inside `refresh` leaves the contribution's last state; a failure inside `cells` costs
 * that contribution its cells for the frame, not the bar.
 *
 * The refresh signal carries no payload deliberately. Whoever hears it asks each contribution to
 * read again; nothing travels in flight, so a listener cannot lose a changed value by comparing the
 * wrong thing with it.
 *
 * Value-only: one frozen ladder, pure helpers and the channels this contract states.
 */

import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";

/** EventBus channel: a footer bar asks every loaded extension for its contribution at install. */
export const FOOTER_CONTRIBUTION_CHANNEL = "my-pi-agent/footer-contribution";

/** EventBus channel: a contribution's facts changed, so a bar should look again. No payload. */
export const FOOTER_REFRESH_CHANNEL = "my-pi-agent/footer-refresh";

/**
 * The bar's ladder: every reduction it can make, ranked once.
 *
 * Higher gives way first, and a rung is a fact about the *reduction* rather than about the cell — which
 * is what lets a deep path and a shallow chip share one row. `pathHead` is spent long before
 * `worktreeName`, and the tree leaves only once the path's tail already names it; under the old
 * per-cell weights the path's eleven forms outlived the whole tree, which read as "the worktree
 * disappears when the window narrows".
 *
 * The order is actionability, not size: a picture of a number goes first (ten blocks say nothing the
 * percent beside them does not), then the row's most redundant text (the path's head), then the
 * measurements that only qualify a number, then the breakdowns, then the places — and last the three
 * questions a bar exists to answer: how much room is left, which line the work is on, and what needs a
 * pen. Two cells may share a rung only when they genuinely rank together; within a rung the later cell
 * in the row gives way first.
 */
export const FOOTER_LADDER = {
	/** The gauge's picture: three steps, the first thing the whole bar spends. */
	gaugeBlocks: 7,
	/** The path's head, step one of two: `~/Repositories/Github/gavin-hu` is the row's most redundant text. */
	pathHead: 6,
	/** The port's number, and the cache rate with it. */
	portNumber: 5,
	cacheRate: 5,
	/** The window's denominator, and the child-run breakdown's three steps. */
	windowDenominator: 4,
	delegationDetail: 4,
	/**
	 * The badge's space: one rung for every count on the bar, and taken for all of them at once.
	 *
	 * A count is one fact, so `✗ 1`, `✉ 1`, `↺ 8` and `↳ 4` are one shape at rest and one shape
	 * tight. One rung is not enough for that — the layout takes a single reduction per pass, so
	 * badges on one rung would still tighten a column apart — so the steps marked `together` are
	 * taken together, and this is the rung they stand on.
	 *
	 * Level with the window's denominator rather than at rung 1: a space is the cheapest thing a
	 * badge has, and the words and counts a reader acts on outlive it.
	 */
	badgeSpace: 4,
	/** The token directions, the path's last step, the tree's name, and the chips' own words. */
	tokenDirections: 3,
	pathTail: 3,
	worktreeName: 3,
	statusesWords: 3,
	/** The leading contributed cell, the path, the tree, the port, the price, the breakdowns, the thinking word, the chips. */
	leadingCell: 2,
	path: 2,
	worktreeCell: 2,
	portCell: 2,
	price: 2,
	delegationCell: 2,
	thinking: 2,
	statusesCell: 2,
	/** The branch, and the decisions' words: the last things on the row. */
	branchCounts: 1,
	/**
	 * The branch itself, last of the left zone.
	 *
	 * It leaves only after the right zone has compacted, because a failure is the one thing on the bar
	 * nothing can re-derive — the branch can be read again from git, and a bar eight columns wide says
	 * `✗1` rather than `⎇ main`.
	 */
	branchCell: 1,
	decisionWords: 1,
} as const;

/**
 * One reduction a cell can still make: the form it takes, and the rung the row adopts it at.
 *
 * A rung is a fact about the *reduction*, not about the cell — "the port loses its number" and "the
 * cache rate goes" may share one, but a shallow chip and a deep path may not, which is what keeps a
 * cell with eleven forms from spending the whole bar's slack before a cell with three takes its first
 * step. `FOOTER_LADDER` is the one table the rungs are read from.
 */
export interface FooterShift {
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

/** One renderable piece of a footer line, already painted by its contribution. */
export interface FooterSegment {
	id: string;
	/** The cell as it starts: its widest form. */
	text: string;
	/**
	 * Every reduction it may still make, in the order it makes them, and at most two on most cells: a
	 * cell that shortened for ever would hoard the ladder while a shallower one vanished.
	 */
	shifts: readonly FooterShift[];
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

/**
 * Where a contributed cell sits on the bar.
 *
 * The base cell ids are the owner's: a contribution anchors `before` or `after` one of them (or an
 * earlier contributed cell's id), so the owner can reorder and add its own cells without the
 * contribution naming a column. A missing anchor appends to the end of the zone. When both are named,
 * `before` wins; naming neither appends.
 */
export interface FooterSlot {
	line: 1 | 2;
	zone: "left" | "right";
	/** Insert before this cell id. */
	before?: string;
	/** Insert after this cell id. */
	after?: string;
}

/** One cell a contribution offers for a render. */
export interface FooterCell {
	slot: FooterSlot;
	/** The cell, or `null` when this contribution draws nothing for the slot this frame. */
	segment: FooterSegment | null;
	/** Tie-break among cells placed at the same anchor; lower first, then collection order. Defaults to 0. */
	order?: number;
}

/** What a contribution may read to paint a frame, held from the bar's own snapshot. */
export interface FooterRenderFacts {
	theme: Theme;
	/** The extension statuses published for this session, for a cell that states one. */
	statuses: ReadonlyMap<string, string>;
}

/** One pack's contribution to a footer bar. */
export interface FooterContribution {
	/** Stable id for this contribution, e.g. the pack's name. */
	readonly id: string;
	/**
	 * Re-read the state the cells draw and return whether anything drawn changed.
	 *
	 * The only read a contribution makes: the bar calls it on install, on its tick and when the refresh
	 * signal fires. A failure is swallowed by the bar, leaving the last state rather than taking the
	 * surface down.
	 */
	refresh?(ctx: ExtensionContext): Promise<boolean>;
	/** Drop held state at session end, so the next session never draws a stale read. */
	reset?(): void;
	/** The cells for one frame, from held state only: never a file, store or process read. */
	cells(facts: FooterRenderFacts): readonly FooterCell[];
}

/** The payload a footer bar collects contributions through. */
export interface FooterContributionEvent {
	/** Add one pack's contribution; the bar decides order from the cells' slots. */
	add(contribution: FooterContribution): void;
}

/** The event bus narrowed to the two calls this contract uses. */
type FooterEvents = {
	emit?: (channel: string, data: unknown) => void;
	on?: (channel: string, handler: (data: unknown) => void) => () => void;
};

/** The event bus of a host, when it has one. */
function eventsOf(pi: Partial<Pick<ExtensionAPI, "events">>): FooterEvents | undefined {
	return pi.events as unknown as FooterEvents | undefined;
}

/** Ask every loaded extension for its footer contribution, synchronously over `pi.events`. */
export function collectFooterContributions(pi: Partial<Pick<ExtensionAPI, "events">>): readonly FooterContribution[] {
	const contributions: FooterContribution[] = [];
	const events = eventsOf(pi);
	if (typeof events?.emit !== "function") return contributions;
	const payload: FooterContributionEvent = {
		add: (contribution: FooterContribution) => {
			if (typeof contribution?.cells === "function" && typeof contribution.id === "string") {
				contributions.push(contribution);
			}
		},
	};
	events.emit(FOOTER_CONTRIBUTION_CHANNEL, payload);
	return contributions;
}

/** Answer contribution requests with one pack's contribution; returns the unsubscribe. */
export function registerFooterContribution(
	pi: Partial<Pick<ExtensionAPI, "events">>,
	contribution: FooterContribution,
): () => void {
	const events = eventsOf(pi);
	if (typeof events?.on !== "function") return () => {};
	return events.on(FOOTER_CONTRIBUTION_CHANNEL, (data: unknown) => {
		if (typeof data !== "object" || data === null) return;
		const add = (data as Partial<FooterContributionEvent>).add;
		if (typeof add !== "function") return;
		add(contribution);
	});
}

/** Gather the cells every contribution holds for one frame, tolerating a broken contribution. */
export function collectFooterCells(
	contributions: readonly FooterContribution[],
	facts: FooterRenderFacts,
): readonly FooterCell[] {
	const cells: FooterCell[] = [];
	for (const contribution of contributions) {
		try {
			cells.push(...contribution.cells(facts));
		} catch {
			// A contribution that cannot state its cells costs only its own cells for this frame.
		}
	}
	return cells;
}

/** Tell every listening bar that contributed facts changed and should be read again. */
export function emitFooterRefresh(pi: Partial<Pick<ExtensionAPI, "events">>): void {
	const events = eventsOf(pi);
	if (typeof events?.emit !== "function") return;
	events.emit(FOOTER_REFRESH_CHANNEL, undefined);
}

/** Subscribe to the neutral refresh signal; returns the unsubscribe. */
export function onFooterRefresh(pi: Partial<Pick<ExtensionAPI, "events">>, handler: () => void): () => void {
	const events = eventsOf(pi);
	if (typeof events?.on !== "function") return () => {};
	return events.on(FOOTER_REFRESH_CHANNEL, () => {
		handler();
	});
}
