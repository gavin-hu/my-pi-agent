/**
 * Tuning for the two-line status bar.
 *
 * The bar's own content and layout: context thresholds, gauge widths,
 * separators, icons, status keys, and label limits. Segment weights
 * live on the segments themselves (see `../render/segments.ts`); the price
 * configuration is `bytefly.json`, read by `../price/config.ts`.
 */

import { GLYPHS, MODE_STATUS_KEYS, STATUS_KEYS } from "../../../lib/surface/tui/glyphs.ts";

/**
 * Status keys that are alerts rather than modes, and so are never dropped.
 * A mode can be read again from the session; a failure cannot be re-derived once
 * its chip is off the bar. Annotated rather than inferred so the list can be read
 * against an arbitrary key from `getExtensionStatuses()`.
 */
const ALERT_STATUS_KEYS: readonly string[] = [STATUS_KEYS.jobsFailure];

export const CONFIG = {
	/** Context percentage thresholds. */
	thresholds: { warn: 70, danger: 90 },
	/** The block counts the context gauge steps down through. */
	gauge: { widths: [10, 5, 3, 0] as const },
	/**
	 * The one weight above every fact: `context` alone may take it.
	 *
	 * `reduceOnce` shrinks and drops the highest weight first, so a segment wearing this spends
	 * its forms before any other segment gives up a fact. The context meter is the one segment
	 * whose forms are decoration — ten blocks are a picture of the number printed beside them —
	 * and the number never drops, because `droppable: false` stops the ladder there.
	 */
	gaugeShape: 6,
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
