/**
 * The capability profiles as policy modes: `workspace` allows ordinary development effects and asks
 * about the risky ones; `strict` asks about any write, process or network effect. Each shell command
 * is read into effect atoms first, so the mode judges a delete, an external script or a force push
 * rather than the spelling that reached it.
 */

import {
	atomLabel,
	type EffectAtom,
	type PathScope,
	type ProcessOrigin,
} from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import {
	type Mode,
	stack,
	TIER_ORDER,
	type Tier,
	type Verdict,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, JOB_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { effectsOf } from "./shell/effects.ts";
import { existsIn, scopeResolver } from "./shell/scope.ts";

/** The two session profiles; `off` disables the gate instead of building a Mode. */
export type CapabilityProfile = "workspace" | "strict";

/** One configured rule: a tier for the atoms that match every stated selector. */
export interface CapabilityRule {
	/** The effect kind this rule speaks for. */
	effect: EffectAtom["kind"];
	/** The tier this rule gives a matching atom. */
	tier: Tier;
	/** The sentence shown when this rule decides; defaults to the atom's own clause. */
	clause?: string;
	/** A stable identifier for `explain` and audit; optional. */
	ruleId?: string;
	scope?: PathScope;
	path?: string;
	origin?: ProcessOrigin;
	program?: string;
	pinned?: boolean;
	host?: string;
	forced?: boolean;
	privileged?: boolean;
	/** The repository root a stored grant applies to; ignored on ordinary rules. */
	repo?: string;
}

/** What one profile mode needs from its session and its injected filesystem facts. */
export interface CapabilityProfileOptions {
	profile: CapabilityProfile;
	/** The session's active workspace root. */
	root: string;
	platform?: NodeJS.Platform;
	/** Configured rules; project rules are merged tighten-only by the config loader. */
	rules?: readonly CapabilityRule[];
	/** Path-scope resolver override, for fixtures. */
	scope?: (path: string) => PathScope;
	/** Script-existence override, for fixtures. */
	exists?: (path: string) => boolean;
}

/** Whether a configured rule matches one effect atom. */
export function ruleMatches(rule: CapabilityRule, atom: EffectAtom): boolean {
	if (rule.effect !== atom.kind) return false;
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete":
			if (rule.scope !== undefined && rule.scope !== atom.scope) return false;
			return rule.path === undefined || rule.path === atom.path;
		case "process.exec":
			if (rule.origin !== undefined && rule.origin !== atom.origin) return false;
			if (rule.program !== undefined && rule.program !== atom.program) return false;
			if (rule.privileged !== undefined && rule.privileged !== (atom.privileged === true)) return false;
			return true;
		case "package.run":
			if (rule.program !== undefined && rule.program !== atom.program) return false;
			return rule.pinned === undefined || rule.pinned === atom.pinned;
		case "net.read":
		case "net.write":
			return rule.host === undefined || rule.host === atom.host;
		case "git.remote":
			return rule.forced === undefined || rule.forced === (atom.forced === true);
		case "resource.walk":
		case "unknown":
			return true;
	}
}

/** The default tier of one atom under a profile. */
export function defaultTier(profile: CapabilityProfile, atom: EffectAtom): Tier {
	if (profile === "strict") {
		switch (atom.kind) {
			case "fs.read":
				return atom.scope === "workspace" || atom.scope === "temp" || atom.scope === "system" ? "allow" : "ask";
			case "fs.write":
			case "fs.delete":
				return "ask";
			case "process.exec":
			case "package.run":
			case "net.read":
			case "net.write":
			case "git.remote":
			case "resource.walk":
			case "unknown":
				return "ask";
		}
	}
	switch (atom.kind) {
		case "fs.read":
			return atom.scope === "secret" ? "ask" : "allow";
		case "fs.write":
		case "fs.delete":
			return atom.scope === "workspace" || atom.scope === "temp" ? "allow" : "ask";
		case "process.exec":
			if (atom.privileged === true) return "ask";
			return atom.origin === "program" || atom.origin === "inline" || atom.origin === "workspace-script"
				? "allow"
				: "ask";
		case "package.run":
			return atom.pinned ? "allow" : "ask";
		case "net.read":
			return "allow";
		case "net.write":
			return "ask";
		case "git.remote":
			return atom.forced === true ? "ask" : "allow";
		case "resource.walk":
		case "unknown":
			return "ask";
	}
}

/** The sentence a profile uses when no configured rule supplied one. */
function defaultClause(atom: EffectAtom): string {
	switch (atom.kind) {
		case "fs.read":
			return atom.scope === "secret" ? "The command reads a sensitive path." : "The command reads outside the workspace.";
		case "fs.write":
			return atom.scope === "secret" ? "The command writes a sensitive path." : "The command writes outside the workspace.";
		case "fs.delete":
			return atom.scope === "secret" ? "The command deletes a sensitive path." : "The command deletes outside the workspace.";
		case "process.exec":
			if (atom.privileged === true) return "The command runs a privileged process.";
			switch (atom.origin) {
				case "inline":
					return "The command runs inline code.";
				case "external":
					return "The command runs an external script.";
				case "remote-content":
					return "The command runs content from the network.";
				case "unknown":
					return "The command's program could not be classified.";
				default:
					return `The command starts \`${atom.program}\`.`;
			}
		case "package.run":
			return atom.pinned
				? `The command runs pinned package \`${atom.program}\`.`
				: `The command runs unpinned package \`${atom.program}\`.`;
		case "net.read":
			return "The command reads from the network.";
		case "net.write":
			return "The command sends data to the network.";
		case "git.remote":
			return atom.forced === true ? "The command force-updates a remote." : "The command reaches a remote.";
		case "resource.walk":
			return "The command walks the whole disk.";
		case "unknown":
			return "The command could not be classified.";
	}
}

/** The selector a rule or a repository grant would need to allow one atom. */
export function selectorOf(atom: EffectAtom): Readonly<Record<string, unknown>> {
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete":
			return { effect: atom.kind, scope: atom.scope, path: atom.path };
		case "process.exec":
			return {
				effect: "process.exec",
				origin: atom.origin,
				program: atom.program,
				...(atom.privileged === true ? { privileged: true } : {}),
			};
		case "package.run":
			return { effect: "package.run", program: atom.program, pinned: atom.pinned };
		case "net.read":
		case "net.write":
			return { effect: atom.kind, ...(atom.host === undefined ? {} : { host: atom.host }) };
		case "git.remote":
			return { effect: "git.remote", ...(atom.forced === true ? { forced: true } : {}) };
		case "resource.walk":
			return { effect: "resource.walk" };
		case "unknown":
			return { effect: "unknown" };
	}
}

/** The session-grant key for the atom that decided a verdict. */
function atomKey(atom: EffectAtom): string {
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete":
			return `capability:${atom.kind}:${atom.scope}:${atom.path}`;
		case "process.exec":
			return `capability:process.exec:${atom.origin}:${atom.program}${atom.privileged === true ? ":privileged" : ""}`;
		case "package.run":
			return `capability:package.run:${atom.pinned ? "pinned" : "unpinned"}:${atom.program}`;
		case "net.read":
		case "net.write":
			return `capability:${atom.kind}:${atom.host ?? "*"}`;
		case "git.remote":
			return `capability:git.remote${atom.forced === true ? ":forced" : ""}`;
		case "resource.walk":
			return "capability:resource.walk";
		case "unknown":
			return "capability:unknown";
	}
}

/** The verdict one command's atoms earn under a profile and its rules. */
export function verdictForAtoms(
	atoms: readonly EffectAtom[],
	profile: CapabilityProfile,
	rules: readonly CapabilityRule[] = [],
): Verdict {
	let worst: Tier = "allow";
	let deciding: EffectAtom | undefined;
	let decidingClause = `The command's effects fit the ${profile} profile.`;
	let decidingRule: string | undefined;
	for (const atom of atoms) {
		const matched = rules.filter((rule) => ruleMatches(rule, atom));
		let tier: Tier;
		let clause: string;
		let ruleId: string | undefined;
		if (matched.length > 0) {
			let best = matched[0] as CapabilityRule;
			for (const rule of matched) {
				if (TIER_ORDER[rule.tier] > TIER_ORDER[best.tier]) best = rule;
			}
			tier = best.tier;
			clause = best.clause ?? defaultClause(atom);
			ruleId = best.ruleId;
		} else {
			tier = defaultTier(profile, atom);
			clause = defaultClause(atom);
		}
		if (TIER_ORDER[tier] > TIER_ORDER[worst] || (deciding === undefined && tier !== "allow")) {
			worst = tier;
			deciding = atom;
			decidingClause = clause;
			decidingRule = ruleId;
		}
	}
	const effects = atoms.map(atomLabel);
	if (worst === "allow") return { tier: "allow", why: `The command's effects fit the ${profile} profile.`, effects };
	const selector = deciding === undefined ? undefined : selectorOf(deciding);
	const hint =
		worst === "ask" && selector !== undefined
			? `To allow it in bytefly.json: ${JSON.stringify({ capability: { rules: [{ ...selector, tier: "allow" }] } })}`
			: undefined;
	return {
		tier: worst,
		why: decidingClause,
		...(deciding === undefined ? {} : { key: atomKey(deciding) }),
		effects,
		...(decidingRule === undefined ? {} : { ruleId: decidingRule }),
		...(selector === undefined ? {} : { selector }),
		...(hint === undefined ? {} : { hint }),
	};
}

/** The command field a process tool carries, when the call starts a shell. */
function shellCommandOf(toolName: string, input: unknown): string | undefined {
	const fields = input as { command?: unknown; action?: unknown } | undefined;
	if (toolName === BASH_TOOL || toolName === POWERSHELL_TOOL) {
		return typeof fields?.command === "string" ? fields.command : undefined;
	}
	if (toolName === JOB_TOOL && fields?.action === "start") {
		return typeof fields?.command === "string" ? fields.command : undefined;
	}
	return undefined;
}

/** Build the policy mode for one profile over one session workspace. */
export function capabilityMode(options: CapabilityProfileOptions): Mode {
	const platform = options.platform ?? process.platform;
	const scope = options.scope ?? scopeResolver({ root: options.root, platform });
	const exists = options.exists ?? existsIn(options.root, platform);
	const rules = options.rules ?? [];
	const tiers =
		options.profile === "strict"
			? ({ none: "allow", session: "ask", record: "ask", tree: "ask", remote: "ask", process: "ask" } as const)
			: ({ none: "allow", session: "allow", record: "allow", tree: "allow", remote: "allow", process: "allow" } as const);
	return {
		name: `capability:${options.profile}`,
		tiers,
		door: "ask",
		hatch: "",
		judge: (toolName, input) => {
			const command = shellCommandOf(toolName, input);
			if (command === undefined) return undefined;
			const shell =
				toolName === POWERSHELL_TOOL || (toolName === JOB_TOOL && platform === "win32") ? "powershell" : "posix";
			const atoms = effectsOf(command, { scope, exists, shell });
			if (atoms.length === 0) return undefined;
			return verdictForAtoms(atoms, options.profile, rules);
		},
	};
}

/** The policy for one profile, for callers that need the active-set and verdict answers together. */
export function capabilityPolicy(options: CapabilityProfileOptions) {
	return stack([capabilityMode(options)]);
}
