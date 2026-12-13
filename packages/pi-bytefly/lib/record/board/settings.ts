/**
 * The `board`, `pen` and `team` sections of `bytefly.json`: the one file a board's settings live in.
 *
 * The sections are the floor's, so their readers are too — this module reads the file, clamps what
 * it states, and reaches no rule. The shape and the default a setting is read into are the
 * section's, so they are stated here and `limits.ts` imports them downward: the arithmetic that
 * spends a number is `limits.ts`'s, and the composite a store hands to `applyOp` is
 * `workflow/config.ts`'s, which loads this module with `import()` when a store opens so no entry
 * pays for the read at registration. A surface reads the same two sections here rather than through
 * that composite, because a screen that declared its own default would drift from the loader's.
 */

import { asRecord, clampInteger } from "../../base/value.ts";
import { loadConfigSection } from "../../host/config.ts";
import { labelKey, normalizeLabel } from "../session/who.ts";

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

/**
 * Who answers the pen's gates: the person at the keyboard, or the lead's own judgement.
 *
 * The file states it as `pen.who`; the word is the same one the sign record keeps. Two words, and the
 * same two a sign records, so a round, a setting and an audit line cannot carry
 * three ideas: `person` is a board where a human signs, `lead` is one that runs unattended — the
 * lead signs, lands and decides for itself. The default is `person`, because a board that grants
 * itself judgement the first time nobody says otherwise is the failure this setting exists against.
 */
export type BoardAuthority = "person" | "lead";

/** Who answers when nobody said: the person, so autonomy is a decision a file makes. */
export const DEFAULT_AUTHORITY: BoardAuthority = "person";

/** The authority a file asks for; anything this build does not know is the default, not an error. */
export function normalizeAuthority(raw: unknown, base: BoardAuthority = DEFAULT_AUTHORITY): BoardAuthority {
	return raw === "lead" || raw === "person" ? raw : base;
}

/** Who answers the pen: the `pen` section's `who`, the project's layer over the global one. */
export function readAuthoritySetting(cwd: string, options: { agentDir?: string } = {}): BoardAuthority {
	return loadConfigSection(cwd, "pen", DEFAULT_AUTHORITY, (raw, base) => normalizeAuthority(raw?.who, base), options);
}

/**
 * Whether the pen may excuse a spot-check: the grant a card is closed under without one.
 *
 * The file states it as `pen.waiver`, beside `who`, because both are the pen's answer and neither is
 * a lane limit. Not `who`'s word, and it does not widen it: `who` answers who holds the pen for a
 * judgement somebody made; a waiver is the pen deciding that no judgement is needed, and a board
 * that could grant that to itself in the same breath as its own signature would have one switch
 * for two claims — "I read this" and "nobody needs to". `off` is the default for the same reason
 * `DEFAULT_AUTHORITY` is: autonomy is a decision a file makes, and here it also costs one recorded
 * reason per card.
 */
export type BoardWaiver = "off" | "lead";

/** Nobody may waive a spot-check until a file says so. */
export const DEFAULT_WAIVER: BoardWaiver = "off";

/** The grant a file asks for; anything this build does not know is the default, not an error. */
export function normalizeWaiver(raw: unknown, base: BoardWaiver = DEFAULT_WAIVER): BoardWaiver {
	return raw === "lead" || raw === "off" ? raw : base;
}

/** One board's waiver grant: the `pen` section's `waiver`, the project's layer over the global one. */
export function readWaiverSetting(cwd: string, options: { agentDir?: string } = {}): BoardWaiver {
	return loadConfigSection(cwd, "pen", DEFAULT_WAIVER, (raw, base) => normalizeWaiver(raw?.waiver, base), options);
}

/**
 * The command a repository's own gate runs, when it says: the diagnosis a red check earns.
 *
 * Absent by default, because it is the repository's fact and not the board's guess — a board that
 * invented one would run another project's suite. Stated once in `bytefly.json`, it buys the better
 * sentence on a failure and nothing else: the review runs the card's own check whether this is set or
 * not, and no pre-run is spelled here.
 */
export type BoardGate = string | undefined;

/** Nowhere states its gate until a file does. */
export const DEFAULT_GATE: BoardGate = undefined;

/** How long one gate command may be: a line, not a script. */
export const MAX_GATE_COMMAND = 200;

/** The gate a file asks for; anything that is not a line is the default, not an error. */
export function normalizeGate(raw: unknown, base: BoardGate = DEFAULT_GATE): BoardGate {
	if (typeof raw !== "string") return base;
	const text = raw.trim();
	if (text === "" || text.length > MAX_GATE_COMMAND || text.includes("\n")) return base;
	return text;
}

/** One board's declared gate: the `pen` section's `gate`, the project's layer over the global one. */
export function readGateSetting(cwd: string, options: { agentDir?: string } = {}): BoardGate {
	return loadConfigSection(cwd, "pen", DEFAULT_GATE, (raw, base) => normalizeGate(raw?.gate, base), options);
}

/** What a project's `team` section says: who is on the team. */
export interface TeamConfig {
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
 * The team a project starts with: five names to draw.
 *
 * A default rather than a vocabulary — a file states the team it wants, `[]` included, and this is
 * only what a file that states nothing leaves. `gavin` is the first name a nameless session draws,
 * and a repository holding all five leaves it drawn by its address, with no sixth name invented.
 */
export const DEFAULT_TEAM_CONFIG: TeamConfig = { teammates: ["gavin", "tom", "jack", "mike", "sam"] };

/**
 * The settings a `team` section asks for.
 *
 * The project's layer is normalized over the global one, so a list the nearer file does not
 * state keeps the farther file's answer. A list the file does state is taken as written —
 * including an empty list, which is a project saying what its team is rather than a file that
 * said nothing.
 */
export function normalizeTeamConfig(
	raw: Record<string, unknown> | undefined,
	base: TeamConfig = DEFAULT_TEAM_CONFIG,
): TeamConfig {
	return { teammates: normalizeTeammates(raw?.teammates, base.teammates) };
}

/** The team a project states: the project's `team` section over the global one. */
export function readTeamConfig(cwd: string, options: { agentDir?: string } = {}): TeamConfig {
	return loadConfigSection(cwd, "team", DEFAULT_TEAM_CONFIG, normalizeTeamConfig, options);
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
function normalizeTeammates(raw: unknown, base: readonly string[] = []): readonly string[] {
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
