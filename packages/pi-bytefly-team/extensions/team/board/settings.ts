/**
 * The `team` section of `bytefly.json`: the one section a round's settings live in.
 *
 * The section is the floor's, so its reader is too — this module reads the file, clamps what it
 * states, and reaches no rule. The shape and the default a setting is read into are stated here and
 * `limits.ts` imports them downward: the arithmetic that spends a number is `limits.ts`'s, and the
 * composite a store hands to `applyOp` is `team/card/config.ts`'s, which loads this module when a
 * store opens. A surface reads the same section here rather than through that composite, because a
 * screen that declared its own default would drift from the loader's.
 */

import { asRecord, clampInteger } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { loadConfigSection } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { labelKey, normalizeLabel } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { Contract, ContractRule } from "./contract.ts";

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

/** The authority a file asks for; anything this build does not know is the safe default, not an error. */
export function normalizeAuthority(raw: unknown, base: BoardAuthority = DEFAULT_AUTHORITY): BoardAuthority {
	if (raw === "lead" || raw === "person") return raw;
	return raw === undefined ? base : DEFAULT_AUTHORITY;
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

/** The gate a file asks for; anything that is not a line is the absent default, not an error. */
export function normalizeGate(raw: unknown, base: BoardGate = DEFAULT_GATE): BoardGate {
	if (raw === undefined) return base;
	if (typeof raw !== "string") return DEFAULT_GATE;
	const text = raw.trim();
	if (text === "" || text.length > MAX_GATE_COMMAND || text.includes("\n")) return DEFAULT_GATE;
	return text;
}

/** Which trunk a landing publishes to: auto picks remote when origin exists, local otherwise. */
export type LandingMode = "auto" | "remote" | "local";

/** Auto when nobody said: an origin lands remotely, a repository without one lands locally. */
export const DEFAULT_LANDING_MODE: LandingMode = "auto";

/** A landing mode a file asks for; missing keeps the base, and an unknown word clamps to auto. */
export function normalizeLandingMode(raw: unknown, base: LandingMode = DEFAULT_LANDING_MODE): LandingMode {
	if (raw === "auto" || raw === "remote" || raw === "local") return raw;
	return raw === undefined ? base : DEFAULT_LANDING_MODE;
}

/** Who answers the pen. */
export interface TeamPenConfig {
	authority: BoardAuthority;
}

/** The default each delegated check applies when a card states none. */
export interface TeamContractConfig {
	deps: ContractRule;
	tests: ContractRule;
	paths: ContractRule;
}

/** The repository's own merge gate and the trunk mode, stated under the round's land rule. */
export interface TeamLandConfig {
	gate?: BoardGate;
	mode: LandingMode;
}

/** How long mail is kept, and whether a read ends the notes it told. */
export interface TeamMailConfig {
	ttlMinutes: number;
	unheldGraceMinutes: number;
	clearOnRead: boolean;
}

/** Whether a team card's work must happen in a linked worktree. */
export interface TeamWorktreeConfig {
	/** When true, `card take`/`resume` and the write gate refuse work outside a linked worktree. */
	required: boolean;
}

/** Off when nobody said: a solo board in the main checkout is the ordinary flow. */
export const DEFAULT_WORKTREE_REQUIRED = false;

/** The worktree rule a file asks for: only literal `true` turns it on, a missing key keeps the base. */
export function normalizeWorktreeConfig(
	raw: unknown,
	base: TeamWorktreeConfig = { required: DEFAULT_WORKTREE_REQUIRED },
): TeamWorktreeConfig {
	const record = asRecord(raw);
	if (!record) return base;
	return { required: record.required === undefined ? base.required : record.required === true };
}

/** The one section a round reads: names, lanes, pen, delegated checks, land, mail and worktree. */
export interface TeamConfig {
	/**
	 * The team's names, in the order they are drawn or stated.
	 *
	 * `DEFAULT_TEAM_CONFIG` fills this when no file names a team; a file that states a list replaces
	 * it whole, and an empty list is a team of nobody — the footer draws a session's name only when it
	 * is one of these, so a project that states none draws no chip. The list is the one place a
	 * repository says who is on its team.
	 */
	names: readonly string[];
	wip: WipLimits;
	pen: TeamPenConfig;
	contract: TeamContractConfig;
	land: TeamLandConfig;
	mail: TeamMailConfig;
	worktree: TeamWorktreeConfig;
}

/** The mail ages a file states in minutes, and the most either may ask for: one week. */
const MAX_AGE_MINUTES = 7 * 24 * 60;

/**
 * The team a project starts with: five names to draw, the default lanes, a person's pen, closed
 * delegated checks, no gate and a day's mail.
 */
export const DEFAULT_TEAM_CONFIG: TeamConfig = {
	names: ["gavin", "tom", "jack", "mike", "sam"],
	wip: DEFAULT_WIP,
	pen: { authority: DEFAULT_AUTHORITY },
	contract: { deps: "closed", tests: "closed", paths: "closed" },
	land: { gate: DEFAULT_GATE, mode: DEFAULT_LANDING_MODE },
	mail: { ttlMinutes: 1_440, unheldGraceMinutes: 60, clearOnRead: false },
	worktree: { required: DEFAULT_WORKTREE_REQUIRED },
};

/**
 * The settings a `team` section asks for.
 *
 * The project's layer is normalized over the global one leaf by leaf, so a key the nearer file
 * does not state keeps the farther file's answer. A list the file states is taken as written —
 * including an empty list, which is a project saying what its team is rather than a file that
 * said nothing.
 */
export function normalizeTeamConfig(
	raw: Record<string, unknown> | undefined,
	base: TeamConfig = DEFAULT_TEAM_CONFIG,
): TeamConfig {
	const record = asRecord(raw);
	if (!record) return base;
	return {
		names: normalizeTeammates(record.names, base.names),
		wip: normalizeWip(asRecord(record.wip), base.wip),
		pen: normalizePenConfig(record.pen, base.pen),
		contract: normalizeContractConfig(record.contract, base.contract),
		land: normalizeLandConfig(record.land, base.land),
		mail: normalizeMailConfig(record.mail, base.mail),
		worktree: normalizeWorktreeConfig(record.worktree, base.worktree),
	};
}

/** One team's pen: the word falls back on the base and an unknown word clamps safe. */
function normalizePenConfig(raw: unknown, base: TeamPenConfig): TeamPenConfig {
	const record = asRecord(raw);
	if (!record) return base;
	return {
		authority: normalizeAuthority(record.authority, base.authority),
	};
}

/** One team's delegated checks: each rule falls back on its own and an unknown word closes. */
function normalizeContractConfig(raw: unknown, base: TeamContractConfig): TeamContractConfig {
	const record = asRecord(raw);
	if (!record) return base;
	return {
		deps: normalizeRule(record.deps, base.deps),
		tests: normalizeRule(record.tests, base.tests),
		paths: normalizeRule(record.paths, base.paths),
	};
}

/** One contract rule word, or the safe closed default when the file states anything else. */
function normalizeRule(raw: unknown, base: ContractRule): ContractRule {
	if (raw === "open" || raw === "lead" || raw === "closed") return raw;
	return raw === undefined ? base : "closed";
}

/** One team's land rule: a gate line and its landing mode. */
function normalizeLandConfig(raw: unknown, base: TeamLandConfig): TeamLandConfig {
	const record = asRecord(raw);
	if (!record) return base;
	return {
		gate: normalizeGate(record.gate, base.gate),
		mode: normalizeLandingMode(record.mode, base.mode),
	};
}

/** One team's mail: two clamped ages and a switch that turns on only at the literal true. */
function normalizeMailConfig(raw: unknown, base: TeamMailConfig): TeamMailConfig {
	const record = asRecord(raw);
	if (!record) return base;
	return {
		ttlMinutes: clampInteger(record.ttlMinutes, base.ttlMinutes, 1, MAX_AGE_MINUTES),
		unheldGraceMinutes: clampInteger(record.unheldGraceMinutes, base.unheldGraceMinutes, 0, MAX_AGE_MINUTES),
		clearOnRead: record.clearOnRead === undefined ? base.clearOnRead : record.clearOnRead === true,
	};
}

/** The team a project states: the project's `team` section over the global one. */
export function readTeamConfig(cwd: string, options: { agentDir?: string } = {}): TeamConfig {
	return loadConfigSection(cwd, "team", DEFAULT_TEAM_CONFIG, normalizeTeamConfig, options);
}

/**
 * The authority a card's gates may spend: the stricter of the board's and the contract's.
 *
 * A `person` board never loosens from a card's `lead`, while a `lead` board's card `person` tightens
 * the card's gates to the keyboard; a card that states nothing keeps the board's answer.
 */
export function effectiveAuthority(board: BoardAuthority, contract?: Pick<Contract, "authority">): BoardAuthority {
	if (board === "person") return "person";
	const stated = contract?.authority;
	if (stated === undefined || stated === "lead") return board;
	return "person";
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
