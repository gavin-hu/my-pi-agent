/**
 * The settings a board works by: the `team` section of `bytefly.json`, flattened into the one record
 * a store hands `applyOp`.
 *
 * The section's own reader is the floor's (`board/settings.ts`) — the shape, the default and the
 * clamp a value is read into — and this module is the flat view its callers already use. It is read
 * at the call that needs it, through a reader that stamps the two documents and parses them only
 * when one moved: a setting written while a session runs is obeyed by its next call, and a board
 * that asked the file on every write would still spend a stat to answer a question nobody changed.
 * The team has a default rather than a vocabulary: five names, so a repository that states nothing
 * has a name to draw, while a file's own answer — `[]` included — replaces it whole. The arithmetic
 * of a limit stays in `limits.ts`, the seat rule in `lead.ts`, and the label rules in
 * `session/who.ts`.
 *
 * `extensions/bytefly` reads the floor's section instead, so `/bytefly` shows what the
 * loader keeps rather than a declared copy of the default.
 */

import {
	DEFAULT_AUTHORITY,
	DEFAULT_LANDING_MODE,
	DEFAULT_LOCK_WAIT_MS,
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WIP,
	readTeamConfig,
	type BoardAuthority,
	type BoardGate,
	type LandingMode,
	type TeamContractConfig,
	type WipLimits,
} from "../board/settings.ts";
import { configStamp, sameConfigStamp, type ConfigStamp } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { readGateSetting } from "./gate.ts";

/** What one board's `team` section says, flattened for the round's callers. */
export interface BoardConfig {
	/** The names a bare join draws from. */
	names: readonly string[];
	/** How many cards `plan` and `execute` may hold. */
	wip: WipLimits;
	/** Who answers the pen: the person at the keyboard, or the lead's own judgement. */
	authority: BoardAuthority;
	/** The command the repository's own gate runs (`project.check`), absent until a file states it: a red check's diagnosis. */
	gate?: BoardGate;
	/** Which trunk the landing publishes to: auto picks remote with origin, local without. */
	landMode: LandingMode;
	/** The rule each delegated check applies when a card states none. */
	contract: TeamContractConfig;
	/** Whether a card's work must happen in a linked worktree (team.worktree.required). */
	worktreeRequired: boolean;
	/** How long a board write waits for the write lock, in milliseconds (team.lock.waitMs). */
	lockWaitMs: number;
}

/** A board's settings when nobody said otherwise: the default team, the limits, and a person's pen. */
export const DEFAULT_BOARD_CONFIG: BoardConfig = {
	names: DEFAULT_TEAM_CONFIG.names,
	wip: DEFAULT_WIP,
	authority: DEFAULT_AUTHORITY,
	landMode: DEFAULT_LANDING_MODE,
	contract: DEFAULT_TEAM_CONFIG.contract,
	worktreeRequired: DEFAULT_TEAM_CONFIG.worktree.required,
	lockWaitMs: DEFAULT_LOCK_WAIT_MS,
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

/** One board's settings: its team section, read once and flattened for the round. */
export function boardConfigNow(cwd: string, options: { agentDir?: string } = {}): BoardConfig {
	const team = readTeamConfig(cwd, options);
	return {
		names: team.names,
		wip: team.wip,
		authority: team.pen.authority,
		gate: readGateSetting(cwd, options),
		landMode: team.land.mode,
		contract: team.contract,
		worktreeRequired: team.worktree.required,
		lockWaitMs: team.lock.waitMs,
	};
}

/** One board's settings, for a caller that reads them once: the `async` face of the same read. */
export async function readBoardConfig(cwd: string, options: { agentDir?: string } = {}): Promise<BoardConfig> {
	return boardConfigNow(cwd, options);
}

/**
 * The settings as the documents state them now, re-read only when one of them moved.
 *
 * `BoardStore.config()` is asked on every card call and every turn, so this is where a setting
 * written mid-session starts being obeyed: the stamp is two stats, and a parse happens only when a
 * document changed — which is the whole difference between a board that answers the file and one
 * that answers what the file said when it opened. The stamp is taken before the read, so a document
 * written between the two is caught by the next call rather than missed.
 */
export function boardConfigReader(cwd: string, options: { agentDir?: string } = {}): () => BoardConfig {
	let stamp: ConfigStamp | undefined;
	let config = DEFAULT_BOARD_CONFIG;
	return () => {
		const now = configStamp(cwd, options);
		if (stamp !== undefined && sameConfigStamp(stamp, now)) return config;
		stamp = now;
		config = boardConfigNow(cwd, options);
		return config;
	};
}
