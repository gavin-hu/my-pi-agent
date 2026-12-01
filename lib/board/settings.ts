/**
 * The `board` section of `bytefly.json`: the one file a board's settings live in.
 *
 * The section is the floor's, so its reader is too — this module reads the file, clamps what it
 * states, and reaches no rule. The shape and the default a setting is read into are the section's,
 * so they are stated here and `limits.ts` imports them downward: the arithmetic that spends a
 * number is `limits.ts`'s, and the composite a store hands to `applyOp` is `workflow/config.ts`'s,
 * which loads this module with `import()` when a store opens so no entry pays for the read at
 * registration.
 */

import { asRecord, clampInteger } from "../json.ts";
import { loadConfigSection } from "../config.ts";

/** The largest limit a misconfigured file may ask for. */
export const MAX_WIP = 20;

/** The lanes a limit applies to: the two a card is pulled into. */
export type LimitedLane = "plan" | "execute";

/** The limits one board enforces: two lanes, and one session. */
export type WipLimits = Record<LimitedLane, number> & {
	/**
	 * How many cards one session may hold in flight. The lane caps bound a team; this bounds a
	 * session, which is the "one card at a time" rule with a number behind it.
	 */
	perOwner: number;
};

/** A board's limits when nobody said otherwise: one card per session, three planning, five in flight. */
export const DEFAULT_WIP: WipLimits = { perOwner: 1, plan: 3, execute: 5 };

/**
 * The limits a config section asks for, each clamped into range.
 *
 * A missing key keeps the default, so a user who sets only `execute` keeps the ordinary
 * `plan` limit rather than a zero that would freeze the board.
 */
export function normalizeWip(raw: Record<string, unknown> | undefined, base: WipLimits = DEFAULT_WIP): WipLimits {
	return {
		perOwner: clampInteger(raw?.perOwner, base.perOwner, 1, MAX_WIP),
		plan: clampInteger(raw?.plan, base.plan, 1, MAX_WIP),
		execute: clampInteger(raw?.execute, base.execute, 1, MAX_WIP),
	};
}

/** The limits a `board` section asks for, each clamped into range. */
export function normalizeWipConfig(raw: Record<string, unknown> | undefined, base: WipLimits = DEFAULT_WIP): WipLimits {
	return normalizeWip(asRecord(raw?.wip), base);
}

/** One board's limits: the `board` section, the project's layer over the global one. */
export function readWipSettings(cwd: string, options: { agentDir?: string } = {}): WipLimits {
	return loadConfigSection(cwd, "board", DEFAULT_WIP, normalizeWipConfig, options);
}
