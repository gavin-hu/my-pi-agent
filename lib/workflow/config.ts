/**
 * The `team` and `board` sections of `bytefly.json`: the names a signature belongs to, and the
 * two numbers a lane is held to.
 *
 * Both are read when the store opens: a board that asked the file on every write would spend a
 * stat to answer a question nobody changed, and two readers of one section are how the settings
 * screen and the gate drift apart. The team has a default rather than a vocabulary: one lead and
 * five names, so a repository that states nothing has a signer and a name to draw, while a file's
 * own answer — `[]` included — replaces it whole. The arithmetic of a limit stays in `limits.ts`,
 * the signer rule in `lead.ts`, and the label rules in `session-address.ts`; this module is the file.
 *
 * `extensions/bytefly` imports it too, so `/bytefly settings` shows what the loader keeps rather
 * than a declared copy of the default. That is allowed because it is `lib/`: a shared body, not
 * one extension reaching into another.
 */

import { asRecord } from "../json.ts";
import { loadConfigSection } from "../config.ts";
import type { Lead } from "../board/contract.ts";
import { labelKey, normalizeLabel } from "../session/who.ts";
import { normalizeLead } from "../board/sign.ts";
import { DEFAULT_WIP, normalizeWip, type WipLimits } from "./limits.ts";

/** What a project's `team` section says: who signs, and who is on the team. */
export interface TeamConfig {
	/** The team name whose signature satisfies the two gates; empty only when a file states none. */
	lead: Lead;
	/**
	 * The team's names, in the order they are drawn or stated.
	 *
	 * `DEFAULT_TEAM_CONFIG` fills this when no file names a team; a file that states a list replaces
	 * it whole, and an empty list is a team of nobody — the footer draws a session's name only when it
	 * is one of these, so a project that states none draws no chip. The list is the one place a
	 * repository says who is on its team.
	 */
	teammates: readonly string[];
}

/**
 * The team a project starts with: the name whose signature the gates take, and five names to draw.
 *
 * A default rather than a vocabulary — a file states the team it wants, `[]` included, and this is
 * only what a file that states nothing leaves. The lead is a name, not a role: only a session
 * called `gavin` signs. A session may not take the lead's own name, so `tom` is the first name a
 * nameless one draws — and a repository holding all five leaves it drawn by its address, with no
 * sixth name invented.
 */
export const DEFAULT_TEAM_CONFIG: TeamConfig = { lead: "gavin", teammates: ["gavin", "tom", "jack", "mike", "sam"] };

/** What one board's `board` and `team` sections say together. */
export interface BoardConfig extends TeamConfig {
	/** How many cards `plan` and `execute` may hold. */
	wip: WipLimits;
}

/** A board's settings when nobody said otherwise: three planning, five in flight, and the default team. */
export const DEFAULT_BOARD_CONFIG: BoardConfig = { ...DEFAULT_TEAM_CONFIG, wip: DEFAULT_WIP };

/**
 * A board config as a caller writes one: the defaults, with whatever it states over them.
 *
 * A suite or a harness that cares about one key should not have to restate the rest — a new key
 * then lands in every literal that forgot it, which is what happened when the team arrived here.
 */
export function boardConfig(overrides: Partial<BoardConfig> = {}): BoardConfig {
	return { ...DEFAULT_BOARD_CONFIG, ...overrides };
}

/**
 * The settings a `team` section asks for.
 *
 * Each key falls back on its own, so a file that sets only `lead` keeps the team it was given and
 * one that sets only `teammates` keeps its lead. The project's layer is normalized over the
 * global one, so a key the nearer file does not state keeps the farther file's answer. A key the
 * file does state is taken as written — including an empty list, which is a project saying what
 * its team is rather than a file that said nothing.
 */
export function normalizeTeamConfig(
	raw: Record<string, unknown> | undefined,
	base: TeamConfig = DEFAULT_TEAM_CONFIG,
): TeamConfig {
	return {
		lead: normalizeLead(raw?.lead, base.lead),
		teammates: normalizeTeammates(raw?.teammates, base.teammates),
	};
}

/** The limits a `board` section asks for, each clamped into range. */
export function normalizeWipConfig(raw: Record<string, unknown> | undefined, base: WipLimits = DEFAULT_WIP): WipLimits {
	return normalizeWip(asRecord(raw?.wip), base);
}

/** The team a project states: the project's `team` section over the global one. */
export function readTeamConfig(cwd: string, options: { agentDir?: string } = {}): TeamConfig {
	return loadConfigSection(cwd, "team", DEFAULT_TEAM_CONFIG, normalizeTeamConfig, options);
}

/** One board's settings: the team it belongs to, and the limits its lanes are held to. */
export function readBoardConfig(cwd: string, options: { agentDir?: string } = {}): BoardConfig {
	return {
		...readTeamConfig(cwd, options),
		wip: loadConfigSection(cwd, "board", DEFAULT_WIP, normalizeWipConfig, options),
	};
}

/** The most names a team may hold: the bar compares a session's name against each one. */
export const MAX_TEAMMATES = 20;

/**
 * The names a file states as a team: the labels it wrote, in the order it says them.
 *
 * The project's list is the whole vocabulary — a file that says nothing keeps the base the caller
 * hands in, and a stated list replaces it — so a name is kept as one line, the way every label is,
 * and a name stated twice is dropped because a team is a set. An empty list is an answer and stays
 * empty: it is a project saying nobody is on its team, which is not the same as a file that said
 * nothing, and it is how a project clears the default names. Past {@link MAX_TEAMMATES} the rest is
 * not a team a bar can keep.
 */
export function normalizeTeammates(raw: unknown, base: readonly string[] = []): readonly string[] {
	if (!Array.isArray(raw)) return base;
	const kept: string[] = [];
	for (const value of raw) {
		if (typeof value !== "string") continue;
		const name = labelKey(normalizeLabel(value, ""));
		if (name === "" || kept.includes(name)) continue;
		kept.push(name);
		if (kept.length === MAX_TEAMMATES) break;
	}
	return kept;
}
