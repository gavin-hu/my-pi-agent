/**
 * The settings a board works by: the `team` and `board` sections of `bytefly.json`, composed into
 * the one record a store hands `applyOp`.
 *
 * Each section's own reader is the floor's (`board/settings.ts`) — the shape, the default and the
 * clamp a value is read into — and this module is the composition: both are read when the store
 * opens, because a board that asked the file on every write would spend a stat to answer a question
 * nobody changed. The team has a default rather than a vocabulary: five names, so a repository that
 * states nothing has a name to draw, while a file's own answer — `[]` included — replaces it whole.
 * The arithmetic of a limit stays in `limits.ts`, the seat rule in `lead.ts`, and the label rules in
 * `session/who.ts`; this module is the pair.
 *
 * `extensions/bytefly` reads the floor's two sections instead, so `/bytefly settings` shows what the
 * loader keeps rather than a declared copy of the default.
 */

import {
	DEFAULT_AUTHORITY,
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WIP,
	readAuthoritySetting,
	readTeamConfig,
	readWipSettings,
	type BoardAuthority,
	type TeamConfig,
	type WipLimits,
} from "../board/settings.ts";

/** What one board's `board` and `team` sections say together. */
export interface BoardConfig extends TeamConfig {
	/** How many cards `plan` and `execute` may hold. */
	wip: WipLimits;
	/** Who answers the pen: the person at the keyboard, or the lead's own judgement. */
	authority: BoardAuthority;
}

/** A board's settings when nobody said otherwise: the default team, the limits, and a person's pen. */
export const DEFAULT_BOARD_CONFIG: BoardConfig = {
	...DEFAULT_TEAM_CONFIG,
	wip: DEFAULT_WIP,
	authority: DEFAULT_AUTHORITY,
};

/**
 * A board config as a caller writes one: the defaults, with whatever it states over them.
 *
 * A suite or a harness that cares about one key should not have to restate the rest — a new key
 * then lands in every literal that forgot it, which is what happened when the team arrived here.
 */
export function boardConfig(overrides: Partial<BoardConfig> = {}): BoardConfig {
	return { ...DEFAULT_BOARD_CONFIG, ...overrides };
}

/** One board's settings: the team it belongs to, and the limits its lanes are held to. */
export async function readBoardConfig(cwd: string, options: { agentDir?: string } = {}): Promise<BoardConfig> {
	return {
		...readTeamConfig(cwd, options),
		wip: readWipSettings(cwd, options),
		authority: readAuthoritySetting(cwd, options),
	};
}
