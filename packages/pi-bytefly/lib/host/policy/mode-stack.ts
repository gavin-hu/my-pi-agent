/**
 * The mode stack: a mode's tiers, rules and door as data, and the policy that composes them.
 *
 * `stack` answers one call by its effect class, rules and door, and answers a tool's active-set
 * question by its easiest call. The effect table it reads is `effect-table.ts`; `policy.ts`
 * re-exports both. Value-only: one construction answers one caller and holds no state.
 */

import type { ToolAnnotations } from "@earendil-works/pi-coding-agent";
import type { EffectClass } from "../effects.ts";
import { effectOf, isWork, takesPath, type PolicyTable } from "./effect-table.ts";

/** The three answers a mode gives one call. */
export type Tier = "allow" | "ask" | "deny";

/** The ladder, loosest first: a stack answers the maximum of its modes', so a mode can only tighten. */
export const TIER_ORDER: Readonly<Record<Tier, number>> = { allow: 0, ask: 1, deny: 2 };

/**
 * What one call answers: the tier, the sentence a dialog or a refusal reads, and the key a remembered
 * yes is filed under.
 */
export interface Verdict {
	tier: Tier;
	/** One sentence: what this call would do. A deny's ends with the hatch of the mode that made it. */
	why: string;
	/**
	 * The key a "for this session" answer is filed under — the tool, and the verb when the call names
	 * one. Absent where nobody has said what the tool is (the annotation door), so its yes is `once`.
	 */
	key?: string;
	/** The prefix the gate prepends to a refusal or declined answer, from the mode that decided it. */
	prefix?: string;
	/** The effect atoms the call was judged to have, when the judge could name them. */
	effects?: readonly string[];
	/** The atom or effect label that decided the call, when the judge named one. */
	deciding?: string;
	/** The policy rule that decided the call, when one matched. */
	ruleId?: string;
	/** The consequence facts of the deciding effect, when the judge named them. */
	facts?: readonly string[];
	/** The selector that would allow the deciding atom, for a pasted rule or repository grant. */
	selector?: Readonly<Record<string, unknown>>;
	/** How a headless caller can pre-authorize the decision, when the gate has a suggestion. */
	hint?: string;
}

/** The registration a mode's door reads: the hint a tool declares and the schema it publishes. */
export interface ToolInfo {
	annotations?: ToolAnnotations;
	parameters?: unknown;
}

/** The tools a stack resolves, so the door can read the schema beside the hint. */
export type ToolLookup = (name: string) => ToolInfo | undefined;

/**
 * One call a class cannot answer: a verb that lands elsewhere than its neighbour's, a published flag, a
 * body that leaves for a third party.
 *
 * `tier` moves the call off its class default in either direction — `git fetch` up to `ask`, a landing
 * down to `deny` — and `clause` is the sentence a dialog or a refusal reads for it, so the rule applied
 * and the words told cannot disagree. A rule names a *call*, which is why it stands as written where a
 * class default is held to the work guard: a person wrote this line about this verb.
 */
export interface Rule {
	/** The tool it speaks for. */
	tool: string;
	/** The verbs of that tool it answers for, from the tool's own table; omitted answers every call. */
	actions?: readonly string[];
	tier: Tier;
	clause: string;
	/** A further condition, for a call a verb list cannot separate — `method: "POST"`, a pin. */
	when?: (input: unknown) => boolean;
}

/**
 * A call-specific judge: the finer answer a class cannot express, computed from the call's input and the
 * tool's registration. It returns `undefined` to leave the call to the mode's rules and classes.
 */
export type ModeJudge = (toolName: string, input: unknown, tool: ToolInfo | undefined) => Verdict | undefined;

/**
 * One mode as data.
 *
 * `tiers` is a tier per effect class, and an absent class is `deny` — a tool added tomorrow is refused
 * until a mode names its class. `door` is the tier an unclassified tool earns from its own hint beside a
 * path-free schema. `rules` carries the calls a class cannot answer. `judge` answers a call whose effects
 * come from its input — a shell command's targets, a file path's scope. `pin` corrects a call's input before
 * the verdict is read, and answers the refusal when the tool cannot honour it. `prefix` is prepended by the
 * gate to a refusal or declined answer this mode made. `hatch` is the sentence a refusal ends with.
 */
export interface Mode {
	name: string;
	tiers: Partial<Record<EffectClass, Tier>>;
	door?: Tier;
	rules?: readonly Rule[];
	judge?: ModeJudge;
	pin?: (toolName: string, input: unknown, tool: ToolInfo | undefined) => string | undefined;
	prefix?: string;
	hatch: string;
}

/** What a stack answers: the active-set question, the call's question, and the hatch. */
export interface Policy {
	/** The easiest call the tool can make: `allow`, `ask` or `deny`. The active-set question. */
	tierOf(toolName: string): Tier;
	/** This call's answer, with the sentence a dialog or a refusal reads. */
	verdict(toolName: string, input?: unknown): Verdict;
	/** Whether the tool may stay in the active set: `allow` or `ask`, never `deny`. */
	allows(toolName: string): boolean;
	/** The sentence a refusal of this stack ends with. */
	hatch(): string;
}

/** One class's sentence, for a tier a mode gave no clause of its own. */
const CLASS_SENTENCE: Readonly<Record<EffectClass, string>> = {
	none: "reads",
	session: "writes this session's own state",
	record: "writes a shared record",
	tree: "writes the working tree",
	remote: "leaves the machine",
	process: "starts a command",
	delegate: "runs a script whose nested calls are gated again",
};

/** The verb a call names, or undefined for a call with no `action`. */
function actionOf(input: unknown): string | undefined {
	const action = (input as { action?: unknown } | undefined)?.action;
	return typeof action === "string" ? action : undefined;
}

/** The key a remembered answer is filed under: the tool, and the verb when the call names one. */
function keyOf(toolName: string, action: string | undefined): string {
	return action === undefined ? toolName : `${toolName}:${action}`;
}

/** The sentence a call the record refuses by class earns, before its mode's hatch. */
export function notReadOnly(toolName: string): string {
	return `"${toolName}" is not read-only.`;
}

/** The sentence a tool no row in the effect table classifies earns. */
function unclassified(toolName: string): string {
	return `"${toolName}" is not classified by the policy.`;
}

/** The sentence a work call earns when a rule tried to admit it into a mode that refuses the tree. */
function workRefusal(toolName: string, action: string | undefined): string {
	const call = action === undefined ? `\`${toolName}\`` : `\`${toolName}\` \`${action}\``;
	return `${call} runs a command in the working tree.`;
}

/**
 * A stack of modes as one policy: each answers one call, and the stack takes the tightest — `deny` over
 * `ask` over `allow` — so a mode can only ever narrow another's. A refusal ends with the hatch of the mode
 * that made it.
 *
 * Two questions and no third. `verdict` answers the call, from the unvalidated `input`, so a verb the
 * tool's table does not name falls back to its class rather than reading as a read. `tierOf` answers the
 * *easiest* call a tool can make, which is what the active set asks: a tool hidden while its own verb is
 * merely `ask` could never be asked about.
 */
export function stack(modes: readonly Mode[], options: { tools?: ToolLookup; table?: PolicyTable } = {}): Policy {
	const lookup = options.tools;
	const table = options.table;
	const toolOf = (toolName: string): ToolInfo | undefined => lookup?.(toolName);
	const opens = modes.some((mode) => mode.door !== undefined);

	const hatched = (mode: Mode, why: string): string => (mode.hatch === "" ? why : `${why} ${mode.hatch}`);

	/** One mode's answer for one call. */
	const ofMode = (mode: Mode, toolName: string, input: unknown): Verdict => {
		const action = actionOf(input);
		const kind = effectOf(toolName, input, table);
		const judged = mode.judge?.(toolName, input, toolOf(toolName));
		if (judged !== undefined) return judged;
		// A rule is a person's answer about one call, so it stands as written. What the guard below stops is a
		// *class* admitting work by default — the shape that let a landing ride in on a shared record's `ask`.
		for (const rule of mode.rules ?? []) {
			if (rule.tool !== toolName) continue;
			if (rule.actions !== undefined && (action === undefined || !rule.actions.includes(action))) continue;
			if (rule.when !== undefined && !rule.when(input)) continue;
			return rule.tier === "ask"
				? { tier: rule.tier, why: rule.clause, key: keyOf(toolName, action) }
				: { tier: rule.tier, why: rule.clause };
		}
		if (kind !== undefined) {
			const tier = mode.tiers[kind] ?? "deny";
			// A call that runs a command in the tree is never merely asked about in a mode that refuses the tree:
			// this is what makes "an ask never starts a process" true of every class, not of a rule table.
			if (
				tier !== "deny" &&
				mode.tiers.tree === "deny" &&
				isWork(toolName, toolOf(toolName)?.annotations, input, table)
			)
				return { tier: "deny", why: workRefusal(toolName, action) };
			if (tier !== "ask")
				return { tier, why: tier === "deny" ? notReadOnly(toolName) : `\`${toolName}\` ${CLASS_SENTENCE[kind]}.` };
			return { tier, why: `\`${toolName}\` ${CLASS_SENTENCE[kind]}.`, key: keyOf(toolName, action) };
		}
		// The gap: no row anywhere, so only the tool's own testimony answers, and only through a door a
		// mode opened. It is never remembered — nobody has said what this tool is.
		const tool = toolOf(toolName);
		const hinted = tool?.annotations?.readOnlyHint === true;
		const path = opens && hinted && takesPath(tool?.parameters);
		if (mode.door !== undefined && hinted && !takesPath(tool?.parameters))
			return { tier: mode.door, why: `\`${toolName}\` declares itself read-only.` };
		return {
			tier: "deny",
			why: path ? `"${toolName}" takes a file path and is not a known reader.` : unclassified(toolName),
		};
	};

	/** Every mode's answer, composed: the tightest tier wins, and a deny ends with its mode's hatch. */
	const verdictOf = (toolName: string, input: unknown): Verdict => {
		for (const mode of modes) {
			const refusal = mode.pin?.(toolName, input, toolOf(toolName));
			if (refusal !== undefined)
				return {
					tier: "deny",
					why: hatched(mode, refusal),
					...(mode.prefix === undefined ? {} : { prefix: mode.prefix }),
				};
		}
		let best: { verdict: Verdict; mode: Mode } | undefined;
		for (const mode of modes) {
			const verdict = ofMode(mode, toolName, input);
			if (best === undefined || TIER_ORDER[verdict.tier] > TIER_ORDER[best.verdict.tier]) best = { verdict, mode };
		}
		if (best === undefined) return { tier: "deny", why: unclassified(toolName) };
		const prefix = best.mode.prefix;
		if (best.verdict.tier !== "deny")
			return prefix === undefined || best.verdict.tier === "allow" ? best.verdict : { ...best.verdict, prefix };
		return {
			tier: "deny",
			why: hatched(best.mode, best.verdict.why),
			...(best.verdict.key ? { key: best.verdict.key } : {}),
			...(prefix === undefined ? {} : { prefix }),
			...(best.verdict.effects === undefined ? {} : { effects: best.verdict.effects }),
			...(best.verdict.deciding === undefined ? {} : { deciding: best.verdict.deciding }),
			...(best.verdict.ruleId === undefined ? {} : { ruleId: best.verdict.ruleId }),
			...(best.verdict.facts === undefined ? {} : { facts: best.verdict.facts }),
			...(best.verdict.selector === undefined ? {} : { selector: best.verdict.selector }),
			...(best.verdict.hint === undefined ? {} : { hint: best.verdict.hint }),
		};
	};

	/** The easiest call a tool can make, over every mode: the question the active set asks by name. */
	const tierOf = (toolName: string): Tier => {
		let best: Tier = "deny";
		const consider = (tier: Tier): void => {
			if (TIER_ORDER[tier] < TIER_ORDER[best]) best = tier;
		};
		const kind = effectOf(toolName, undefined, table);
		for (const mode of modes) {
			const rules = (mode.rules ?? []).filter((rule) => rule.tool === toolName);
			// A rule that names the tool and no verb speaks for every call it has, so the class is unreachable
			// and reading it would keep a tool visible that every call of which is refused.
			const blanket = rules.some((rule) => rule.actions === undefined);
			if (kind !== undefined && !blanket) consider(mode.tiers[kind] ?? "deny");
			for (const rule of rules) consider(rule.tier);
			if (kind !== undefined || blanket || mode.door === undefined) continue;
			const tool = toolOf(toolName);
			if (tool?.annotations?.readOnlyHint === true && !takesPath(tool.parameters)) consider(mode.door);
		}
		return best;
	};

	return {
		tierOf,
		verdict: (toolName, input) => verdictOf(toolName, input),
		allows: (toolName) => tierOf(toolName) !== "deny",
		hatch: () => modes[0]?.hatch ?? "",
	};
}
