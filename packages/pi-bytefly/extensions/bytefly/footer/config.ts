/**
 * Tuning for the two-line status bar.
 *
 * The bar's own content and layout: context thresholds, gauge widths, separators, icons, status keys
 * and label limits — plus {@link LADDER}, the shared {@link FOOTER_LADDER} re-exported for the base
 * cells and contributed slots alike. The price configuration is `bytefly.json`, read by
 * `../price/config.ts`.
 */

import { FOOTER_LADDER } from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { GLYPHS, MODE_STATUS_KEYS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";

/**
 * Status keys that are alerts rather than modes, and so are never dropped.
 * A mode can be read again from the session; a failure cannot be re-derived once
 * its chip is off the bar. Annotated rather than inferred so the list can be read
 * against an arbitrary key from `getExtensionStatuses()`.
 */
const ALERT_STATUS_KEYS: readonly string[] = [STATUS_KEYS.jobsFailure];

/** The bar's ladder: one table every base cell and contributed slot ranks its reductions by. */
export const LADDER = FOOTER_LADDER;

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
	},
	/** Status key the worktree extension uses; routed to line 1's right zone. */
	worktreeStatusKey: STATUS_KEYS.worktree,
	/** Status key `serve` publishes the session's one page port under. */
	httpStatusKey: STATUS_KEYS.http,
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
} as const;
