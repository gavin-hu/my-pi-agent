/**
 * The `board` section of `bytefly.json`: the one file a board's settings live in.
 *
 * The section is the floor's, so its reader is too — this module reads the file, clamps what it
 * states, and reaches no rule. It takes the shape and the default from `workflow/limits.ts` and
 * nothing else from the domain: the arithmetic that spends a number is `limits.ts`'s, and the
 * composite a store hands to `applyOp` is `workflow/config.ts`'s, which loads this module with
 * `import()` when a store opens so no entry pays for the read at registration.
 */

import { asRecord, clampInteger } from "../json.ts";
import { loadConfigSection } from "../config.ts";
import { DEFAULT_WIP, type WipLimits } from "../workflow/limits.ts";

/** The largest limit a misconfigured file may ask for. */
export const MAX_WIP = 20;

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
