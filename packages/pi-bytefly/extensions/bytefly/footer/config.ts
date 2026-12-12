/**
 * Tuning for the two-line status bar.
 *
 * The bar's own content and layout: context thresholds, gauge widths, separators, icons, status keys
 * and label limits — plus {@link LADDER}, the one table every reduction on the bar is ranked by. The
 * price configuration is `bytefly.json`, read by `../price/config.ts`.
 */

import { GLYPHS, MODE_STATUS_KEYS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";

/**
 * Status keys that are alerts rather than modes, and so are never dropped.
 * A mode can be read again from the session; a failure cannot be re-derived once
 * its chip is off the bar. Annotated rather than inferred so the list can be read
 * against an arbitrary key from `getExtensionStatuses()`.
 */
const ALERT_STATUS_KEYS: readonly string[] = [STATUS_KEYS.jobsFailure];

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
export const LADDER = {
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
	 * tight. One rung is not enough for that — `render/layout.ts` takes a single reduction per pass,
	 * so three badges on one rung would still tighten a column apart and a line could show `✗ 1 ·
	 * ✉1` again, which is the defect this rung exists to end. The steps marked `together` are
	 * therefore taken together, and this is the rung they stand on.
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
	/** The teammate, the path, the tree, the port, the price, the breakdowns, the thinking word, the chips. */
	teammateCell: 2,
	path: 2,
	worktreeCell: 2,
	portCell: 2,
	price: 2,
	delegationCell: 2,
	thinking: 2,
	statusesCell: 2,
	teammateName: 2,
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

export const CONFIG = {
	/** Context percentage thresholds. */
	thresholds: { warn: 70, danger: 90 },
	/** The block counts the context gauge steps down through. */
	gauge: { widths: [10, 5, 3, 0] as const },
	icons: {
		branch: GLYPHS.branch,
		detached: GLYPHS.detached,
		worktree: GLYPHS.worktree,
		http: GLYPHS.http,
		delegation: GLYPHS.delegation,
		autoMode: GLYPHS.autoMode,
		planMode: GLYPHS.plan,
		leadMode: GLYPHS.lead,
	},
	/** Status key the worktree extension uses; routed to line 1's right zone. */
	worktreeStatusKey: STATUS_KEYS.worktree,
	/** Status key `serve` publishes the session's one page port under. */
	httpStatusKey: STATUS_KEYS.http,
	/**
	 * The status key that says this session holds the board's seat.
	 *
	 * Routed to the teammate cell rather than the mode cell: the seat belongs beside the name of the
	 * session that holds it, so the bar states it once instead of twice.
	 */
	seatStatusKey: STATUS_KEYS.leadMode,
	/**
	 * Status keys whose chips are the session's mode; the mode segment renders
	 * them, and the statuses segment never does.
	 */
	modeStatusKeys: MODE_STATUS_KEYS,
	/**
	 * Status keys that are alerts rather than modes, and so are never dropped.
	 * A mode can be read again from the session; a failure cannot be re-derived
	 * once its chip is off the bar.
	 */
	alertStatusKeys: ALERT_STATUS_KEYS,
	labels: { noModel: "no model", detached: "detached", autoMode: "auto", planMode: "plan" },
	/** Minimum gap kept between the left and right zones. */
	minGap: 2,
	/** Worktree label length before the compact form truncates it. */
	worktreeLabelMax: 14,
	/** Teammate label length before the compact form truncates it. */
	teammateLabelMax: 14,
} as const;
