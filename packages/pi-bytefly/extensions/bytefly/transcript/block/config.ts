/**
 * Tuning for the tool-block frame: the rail a result hangs from, and the one role
 * a call line's subject spends.
 *
 * A tool result hangs from the transcript rail (`../../chrome.ts`), painted by
 * status. A finished or merely informational result keeps the neutral `faint`
 * rail, so only a running or failed one spends colour. The two file-mutating
 * tools (`edit`, `write`) carry their result on the call body, so that body is
 * railed the same way.
 */

import type { TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { RAIL_ROLES, type RailStatus } from "../../chrome.ts";

/** How a tool result reads at a glance; `warn` is the notice's rail. */
export type BlockStatus = Exclude<RailStatus, "warn">;

/**
 * How many lines a result body may draw before the rest is counted instead.
 *
 * One budget for both readers — the frame's cap on the search and listing tools (`grep`,
 * `find`, `ls`, in `./register.ts`) and the no-renderer fallback's preview (`./fallback.ts`) —
 * so a result cannot be shorter on one path than it is on the other.
 */
export const RESULT_PREVIEW_LINES = 10;

export const BLOCK_CONFIG = {
	/**
	 * A running result is active, so its rail takes the accent — the one colour a
	 * tool result spends. A finished result stays neutral and an error keeps the
	 * shared `bad` role, so the rail family still cannot drift.
	 */
	roles: { info: "accent", ok: RAIL_ROLES.ok, bad: RAIL_ROLES.bad } as Record<BlockStatus, TuiRole>,
	/**
	 * The role everything after a call line's tool name spends, so the name is the
	 * block's only accent. `meta` is the kit's own subject role (`lib/surface/tui/tool.ts`
	 * draws every package tool's call line with it), and a subject is not the
	 * primary body text `label` paints.
	 */
	call: { subjectRole: "meta" as TuiRole },
} as const;
