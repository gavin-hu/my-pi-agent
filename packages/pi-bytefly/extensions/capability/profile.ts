/**
 * The capability profiles as policy modes: `workspace` allows ordinary development effects and asks
 * about the risky ones; `strict` asks about any write, process or network effect. Each shell command
 * is read into effect atoms first, so the mode judges a delete, an external script or a force push
 * rather than the spelling that reached it.
 */

import { createHash } from "node:crypto";
import {
	atomLabel,
	effectConsequences,
	factNames,
	type ConsequenceFacts,
	type EffectAtom,
	type PathScope,
	type ProcessOrigin,
	type UnknownMarker,
} from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import {
	type Mode,
	type ToolInfo,
	stack,
	takesPath,
	TIER_ORDER,
	type Tier,
	type Verdict,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { spawnShell, type ShellFlavor } from "@gavin-hu/pi-bytefly/lib/host/platform.ts";
import {
	BASH_TOOL,
	EDIT_TOOL,
	JOB_TOOL,
	POWERSHELL_TOOL,
	WRITE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { effectsOf } from "./shell/effects.ts";
import { existsIn, normalizeEffectPath, scopeResolver } from "./shell/scope.ts";

/** The two session profiles; `off` disables the gate instead of building a Mode. */
export type CapabilityProfile = "workspace" | "strict";

/** The shell grammar a command is written in; defined with the host platform facts. */
export type { ShellFlavor };

/** Root, platform and command used to normalize effects when matching rules and keys. */
export interface PathIdentityOptions {
	root?: string;
	platform?: NodeJS.Platform;
	/** The command text, when a session key needs a digest because the atom has no concrete target. */
	command?: string;
	/** Recoverability evidence for a delete target; absent means no evidence. */
	restorable?: (path: string) => boolean;
	/** Whether a path is on a protected startup or configuration surface. */
	isProtected?: (path: string) => boolean;
}

/** What consequence derivation reads from its environment. */
export interface ConsequenceContext {
	root: string;
	platform: NodeJS.Platform;
	restorable?: (path: string) => boolean;
	isProtected?: (path: string) => boolean;
}

/** The consequence facts of one atom plus whether its path is protected. */
export interface AtomConsequences extends ConsequenceFacts {
	protected: boolean;
}

/** The consequence facts of an atom, with environment evidence applied to file writes and deletes. */
export function consequenceOf(atom: EffectAtom, context: ConsequenceContext): AtomConsequences {
	const facts: AtomConsequences = { ...effectConsequences(atom), protected: false };
	if (atom.kind !== "fs.write" && atom.kind !== "fs.delete") return facts;
	if (context.isProtected?.(atom.path) === true) facts.protected = true;
	if (atom.kind === "fs.delete" && context.restorable?.(atom.path) === true) facts.irreversible = false;
	return facts;
}

/** The sentence labels for one atom's facts, including the scope-derived floors. */
export function factLabelsOf(atom: EffectAtom, facts: AtomConsequences): string[] {
	const labels = factNames(facts);
	if (facts.protected) labels.push("protected");
	if ((atom.kind === "fs.read" || atom.kind === "fs.write" || atom.kind === "fs.delete") && atom.scope === "secret")
		labels.push("secret");
	return labels;
}

/** Whether an atom is held at least at ask by a floor no rule can lower. */
function floored(atom: EffectAtom, facts: AtomConsequences): boolean {
	if (facts.protected) return true;
	return (atom.kind === "fs.read" || atom.kind === "fs.write" || atom.kind === "fs.delete") && atom.scope === "secret";
}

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
	verb?: string;
	/** The dynamic marker an `unknown` rule narrows to, when one is named. */
	marker?: UnknownMarker;
	privileged?: boolean;
	/** The package spec for a `package.run` rule, when a runner name alone is too broad. */
	package?: string;
	/** The repository root a stored grant applies to; ignored on ordinary rules. */
	repo?: string;
	/** When a stored grant was written; metadata only, ignored on ordinary rules. */
	createdAt?: string;
}

/** What one profile mode needs from its session and its injected filesystem facts. */
export interface CapabilityProfileOptions {
	profile: CapabilityProfile;
	/** The session's active workspace root. */
	root: string;
	/** The repository family root; enables the `checkout` scope when different from `root`. */
	repoRoot?: string;
	platform?: NodeJS.Platform;
	/** Configured rules; project rules are merged tighten-only by the config loader. */
	rules?: readonly CapabilityRule[];
	/** Path-scope resolver override, for fixtures. */
	scope?: (path: string) => PathScope;
	/** Script-existence override, for fixtures. */
	exists?: (path: string) => boolean;
	/** Repo-boundary script lookup, for `repo-script` provenance. */
	repoExists?: (path: string) => boolean;
	/** Recoverability evidence for a delete target; absent means no evidence. */
	restorable?: (path: string) => boolean;
	/** Whether a path is on a protected startup or configuration surface. */
	isProtected?: (path: string) => boolean;
}

/** Whether a configured rule matches one effect atom. */
export function ruleMatches(rule: CapabilityRule, atom: EffectAtom, options: PathIdentityOptions = {}): boolean {
	if (rule.effect !== atom.kind) return false;
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete": {
			if (rule.scope !== undefined && rule.scope !== atom.scope) return false;
			if (rule.path === undefined) return true;
			const root = options.root ?? process.cwd();
			const platform = options.platform ?? process.platform;
			return normalizeEffectPath(rule.path, root, platform) === normalizeEffectPath(atom.path, root, platform);
		}
		case "process.exec":
			if (rule.origin !== undefined && rule.origin !== atom.origin) return false;
			if (rule.program !== undefined && rule.program !== atom.program) return false;
			if (rule.privileged !== undefined && rule.privileged !== (atom.privileged === true)) return false;
			return true;
		case "package.run":
			if (rule.program !== undefined && rule.program !== atom.program) return false;
			if (rule.package !== undefined && rule.package !== atom.spec) return false;
			return rule.pinned === undefined || rule.pinned === atom.pinned;
		case "net.read":
		case "net.write":
			return rule.host === undefined || rule.host === atom.host;
		case "git.remote":
			return rule.forced === undefined || rule.forced === (atom.forced === true);
		case "git.destructive":
			return rule.verb === undefined || rule.verb === atom.verb;
		case "resource.walk":
			return true;
		case "unknown": {
			if (atom.sink !== undefined) return false;
			if (rule.program !== undefined && rule.program !== atom.program) return false;
			if (rule.verb !== undefined && rule.verb !== atom.verb) return false;
			if (rule.marker !== undefined && rule.marker !== atom.marker) return false;
			return true;
		}
	}
}

/** The default tier of one atom under a profile: facts first, scope second. */
export function defaultTier(
	profile: CapabilityProfile,
	atom: EffectAtom,
	context: ConsequenceContext = { root: process.cwd(), platform: process.platform },
): Tier {
	if (profile === "strict") {
		switch (atom.kind) {
			case "fs.read":
				return atom.scope === "workspace" || atom.scope === "temp" || atom.scope === "system" ? "allow" : "ask";
			case "fs.write":
			case "fs.delete":
			case "process.exec":
			case "package.run":
			case "net.read":
			case "net.write":
			case "git.remote":
			case "git.destructive":
			case "resource.walk":
			case "unknown":
				return "ask";
		}
	}
	if (atom.kind === "fs.read") return atom.scope === "secret" ? "ask" : "allow";
	const facts = consequenceOf(atom, context);
	if (floored(atom, facts)) return "ask";
	if (atom.kind === "fs.write" || atom.kind === "fs.delete") {
		if (facts.irreversible) return "ask";
		return atom.scope === "workspace" || atom.scope === "temp" ? "allow" : "ask";
	}
	if (facts.egress || facts.opaque || facts.escalated || facts.broad) return "ask";
	switch (atom.kind) {
		case "process.exec":
			return "allow";
		case "package.run":
			return "allow";
		case "net.read":
			return "allow";
		case "net.write":
			return "ask";
		case "git.remote":
			return "allow";
		case "git.destructive":
			return "ask";
		case "resource.walk":
			return "ask";
		case "unknown":
			return "ask";
	}
}

/** A file effect's sentence by the surface its path lands on. */
function fileClause(verb: "reads" | "writes" | "deletes", scope: PathScope): string {
	switch (scope) {
		case "secret":
			return `The command ${verb} a sensitive path.`;
		case "workspace":
			return `The command ${verb} the workspace.`;
		case "checkout":
			return `The command ${verb} the repository outside this worktree.`;
		case "temp":
			return `The command ${verb} a temporary file.`;
		case "system":
			return `The command ${verb} a system path.`;
		case "outside":
			return `The command ${verb} outside the workspace.`;
	}
}

/** The sentence a profile uses when no configured rule supplied one. */
function defaultClause(atom: EffectAtom, facts: AtomConsequences): string {
	switch (atom.kind) {
		case "fs.read":
			return fileClause("reads", atom.scope);
		case "fs.write":
			if (facts.protected) return "The command writes a protected startup or configuration surface.";
			return fileClause("writes", atom.scope);
		case "fs.delete":
			if (facts.protected) return "The command deletes a protected startup or configuration surface.";
			if (facts.irreversible && (atom.scope === "workspace" || atom.scope === "temp"))
				return "The command deletes a path that cannot be restored.";
			return fileClause("deletes", atom.scope);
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
				? `The command runs pinned package \`${atom.spec}\`.`
				: `The command runs unpinned package \`${atom.spec}\`.`;
		case "net.read":
			return "The command reads from the network.";
		case "net.write":
			return "The command sends data to the network.";
		case "git.remote":
			return atom.forced === true ? "The command force-updates a remote." : "The command reaches a remote.";
		case "git.destructive":
			return `The command runs destructive git \`git ${atom.verb}\`.`;
		case "resource.walk":
			return "The command walks the whole disk.";
		case "unknown":
			return "The command could not be classified.";
	}
}

/** The selector a rule or a repository grant would need to allow one atom, when it is grantable at all. */
export function selectorOf(
	atom: EffectAtom,
	options: PathIdentityOptions = {},
): Readonly<Record<string, unknown>> | undefined {
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete": {
			const root = options.root ?? process.cwd();
			const platform = options.platform ?? process.platform;
			return { effect: atom.kind, scope: atom.scope, path: normalizeEffectPath(atom.path, root, platform) };
		}
		case "process.exec":
			return {
				effect: "process.exec",
				origin: atom.origin,
				program: atom.program,
				...(atom.privileged === true ? { privileged: true } : {}),
			};
		case "package.run":
			return { effect: "package.run", program: atom.program, package: atom.spec, pinned: atom.pinned };
		case "net.read":
		case "net.write":
			return atom.host === undefined ? undefined : { effect: atom.kind, host: atom.host };
		case "git.remote":
			return { effect: "git.remote", ...(atom.forced === true ? { forced: true } : {}) };
		case "git.destructive":
			return { effect: "git.destructive", verb: atom.verb };
		case "resource.walk":
			return undefined;
		case "unknown":
			if (atom.sink !== undefined || atom.program === undefined) return undefined;
			return {
				effect: "unknown",
				program: atom.program,
				...(atom.verb === undefined ? {} : { verb: atom.verb }),
			};
	}
}

/** A short stable digest of the command, for atoms whose target the command text alone names. */
function commandDigest(command: string | undefined): string {
	if (command === undefined) return "*";
	return createHash("sha256").update(command).digest("hex").slice(0, 12);
}

/** The session-grant key for the atom that decided a verdict. */
function atomKey(atom: EffectAtom, command: string | undefined): string {
	const digest = commandDigest(command);
	const scoped = command === undefined ? "" : `:${digest}`;
	switch (atom.kind) {
		case "fs.read":
		case "fs.write":
		case "fs.delete":
			return `capability:${atom.kind}:${atom.scope}:${atom.path}`;
		case "process.exec": {
			const base = `capability:process.exec:${atom.origin}:${atom.program}${atom.privileged === true ? ":privileged" : ""}`;
			const code =
				atom.origin === "inline" ||
				atom.origin === "remote-content" ||
				atom.origin === "external" ||
				atom.origin === "unknown";
			return code ? `${base}${scoped}` : base;
		}
		case "package.run":
			return `capability:package.run:${atom.pinned ? "pinned" : "unpinned"}:${atom.program}:${atom.spec}`;
		case "net.read":
		case "net.write":
			return atom.host === undefined
				? `capability:${atom.kind}:unknown${scoped}`
				: `capability:${atom.kind}:${atom.host}`;
		case "git.remote":
			return atom.forced === true ? `capability:git.remote:forced${scoped}` : "capability:git.remote";
		case "git.destructive":
			return `capability:git.destructive:${atom.verb}`;
		case "resource.walk":
			return `capability:resource.walk${scoped}`;
		case "unknown": {
			if (atom.sink !== undefined || atom.program === undefined) return `capability:unknown${scoped}`;
			const verb = atom.verb === undefined ? "" : `:${atom.verb}`;
			return `capability:unknown:${atom.program}${verb}`;
		}
	}
}

/** The verdict one command's atoms earn under a profile and its rules. */
export function verdictForAtoms(
	atoms: readonly EffectAtom[],
	profile: CapabilityProfile,
	rules: readonly CapabilityRule[] = [],
	options: PathIdentityOptions = {},
): Verdict {
	const context: ConsequenceContext = {
		root: options.root ?? process.cwd(),
		platform: options.platform ?? process.platform,
		...(options.restorable === undefined ? {} : { restorable: options.restorable }),
		...(options.isProtected === undefined ? {} : { isProtected: options.isProtected }),
	};
	let worst: Tier = "allow";
	let deciding: EffectAtom | undefined;
	let decidingClause = `The command's effects fit the ${profile} profile.`;
	let decidingRule: string | undefined;
	let decidingFacts: readonly string[] | undefined;
	for (const atom of atoms) {
		const facts = consequenceOf(atom, context);
		const matched = rules.filter((rule) => ruleMatches(rule, atom, options));
		let tier: Tier;
		let clause: string;
		let ruleId: string | undefined;
		if (matched.length > 0) {
			let best = matched[0] as CapabilityRule;
			for (const rule of matched) {
				if (TIER_ORDER[rule.tier] > TIER_ORDER[best.tier]) best = rule;
			}
			tier = best.tier;
			// Secret paths and protected surfaces keep their floor even under an allow rule.
			if (tier === "allow" && floored(atom, facts)) tier = "ask";
			clause = best.clause ?? defaultClause(atom, facts);
			ruleId = best.ruleId;
		} else {
			tier = defaultTier(profile, atom, context);
			clause = defaultClause(atom, facts);
		}
		if (TIER_ORDER[tier] > TIER_ORDER[worst] || (deciding === undefined && tier !== "allow")) {
			worst = tier;
			deciding = atom;
			decidingClause = clause;
			decidingRule = ruleId;
			decidingFacts = factLabelsOf(atom, facts);
		}
	}
	const effects = atoms.map(atomLabel);
	if (worst === "allow") return { tier: "allow", why: `The command's effects fit the ${profile} profile.`, effects };
	const selector = deciding === undefined ? undefined : selectorOf(deciding, options);
	const hint =
		worst === "ask" && selector !== undefined
			? `To allow it in bytefly.json: ${JSON.stringify({ capability: { rules: [{ ...selector, tier: "allow" }] } })}`
			: undefined;
	return {
		tier: worst,
		why: decidingClause,
		...(deciding === undefined ? {} : { key: atomKey(deciding, options.command), deciding: atomLabel(deciding) }),
		...(decidingFacts === undefined ? {} : { facts: decidingFacts }),
		effects,
		...(decidingRule === undefined ? {} : { ruleId: decidingRule }),
		...(selector === undefined ? {} : { selector }),
		...(hint === undefined ? {} : { hint }),
	};
}

/** The shell grammar a tool's command is written in. */
export function shellOfTool(toolName: string, platform: NodeJS.Platform = process.platform): ShellFlavor {
	if (toolName === POWERSHELL_TOOL) return "powershell";
	if (toolName === JOB_TOOL) return spawnShell(platform);
	return "posix";
}

/** One command's extracted atoms and verdict, shared by the gate and `/capability explain`. */
export interface CommandDecision {
	atoms: readonly EffectAtom[];
	verdict: Verdict;
}

/** Extract one command's atoms once and return the verdict the profile and rules give them. */
export function judgeCommand(
	command: string,
	options: CapabilityProfileOptions & { shell?: ShellFlavor },
): CommandDecision {
	const platform = options.platform ?? process.platform;
	const scope =
		options.scope ??
		scopeResolver({
			root: options.root,
			...(options.repoRoot === undefined ? {} : { repoRoot: options.repoRoot }),
			platform,
		});
	const exists = options.exists ?? existsIn(options.root, platform);
	const rules = options.rules ?? [];
	const atoms = effectsOf(command, {
		scope,
		exists,
		...(options.repoExists === undefined ? {} : { repoExists: options.repoExists }),
		shell: options.shell ?? "posix",
	});
	const verdict: Verdict =
		atoms.length === 0
			? { tier: "allow", why: `The command has no effects under the ${options.profile} profile.`, effects: [] }
			: verdictForAtoms(atoms, options.profile, rules, {
					root: options.root,
					platform,
					command,
					...(options.restorable === undefined ? {} : { restorable: options.restorable }),
					...(options.isProtected === undefined ? {} : { isProtected: options.isProtected }),
				});
	return { atoms, verdict };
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

/** The path a file-writing tool names, when the call has one. */
function writePathOf(toolName: string, input: unknown): string | undefined {
	if (toolName !== WRITE_TOOL && toolName !== EDIT_TOOL) return undefined;
	const fields = input as { path?: unknown; file_path?: unknown } | undefined;
	const path = typeof fields?.path === "string" ? fields.path : fields?.file_path;
	return typeof path === "string" && path !== "" ? path : undefined;
}

/** An MCP call's verdict from its server's annotations and published schema. */
function mcpVerdict(toolName: string, tool: ToolInfo | undefined, profile: CapabilityProfile): Verdict | undefined {
	if (!toolName.startsWith("mcp__")) return undefined;
	const annotations = tool?.annotations;
	const readOnly = annotations?.readOnlyHint === true;
	const destructive = annotations?.destructiveHint === true;
	const openWorld = annotations?.openWorldHint === true;
	if (destructive || openWorld || !readOnly) {
		const kind = destructive ? "destructive" : openWorld ? "open-world" : "unannotated";
		const why = destructive
			? "The MCP tool may be destructive."
			: openWorld
				? "The MCP tool reaches an open world."
				: "The MCP tool declares no read-only hint.";
		return { tier: "ask", why, key: `capability:mcp:${toolName}:${kind}` };
	}
	if (takesPath(tool?.parameters)) {
		return {
			tier: "ask",
			why: "The MCP tool declares itself read-only but takes a file path.",
			key: `capability:mcp:${toolName}:path`,
		};
	}
	if (profile === "strict") {
		return {
			tier: "ask",
			why: "The MCP tool is read-only; strict asks before every remote call.",
			key: `capability:mcp:${toolName}:strict`,
		};
	}
	return {
		tier: "allow",
		why: "The MCP tool declares itself read-only and takes no path.",
		effects: [`mcp:${toolName}`],
	};
}

/** Build the policy mode for one profile over one session workspace. */
export function capabilityMode(options: CapabilityProfileOptions): Mode {
	const platform = options.platform ?? process.platform;
	const scope =
		options.scope ??
		scopeResolver({
			root: options.root,
			...(options.repoRoot === undefined ? {} : { repoRoot: options.repoRoot }),
			platform,
		});
	const exists = options.exists ?? existsIn(options.root, platform);
	const rules = options.rules ?? [];
	const tiers =
		options.profile === "strict"
			? ({
					none: "allow",
					session: "ask",
					record: "ask",
					tree: "ask",
					remote: "ask",
					process: "ask",
					delegate: "ask",
				} as const)
			: ({
					none: "allow",
					session: "allow",
					record: "allow",
					tree: "allow",
					remote: "allow",
					process: "allow",
					delegate: "allow",
				} as const);
	return {
		name: `capability:${options.profile}`,
		tiers,
		door: "ask",
		hatch: "",
		judge: (toolName, input, tool) => {
			const mcp = mcpVerdict(toolName, tool, options.profile);
			if (mcp !== undefined) return mcp;
			const path = writePathOf(toolName, input);
			if (path !== undefined)
				return verdictForAtoms([{ kind: "fs.write", path, scope: scope(path) }], options.profile, rules, {
					root: options.root,
					platform,
					...(options.restorable === undefined ? {} : { restorable: options.restorable }),
					...(options.isProtected === undefined ? {} : { isProtected: options.isProtected }),
				});
			const command = shellCommandOf(toolName, input);
			if (command === undefined) return undefined;
			const decision = judgeCommand(command, {
				...options,
				shell: shellOfTool(toolName, platform),
				scope,
				exists,
				rules,
			});
			if (decision.atoms.length === 0) return undefined;
			return decision.verdict;
		},
	};
}

/** The policy for one profile, for callers that need the active-set and verdict answers together. */
export function capabilityPolicy(options: CapabilityProfileOptions) {
	return stack([capabilityMode(options)]);
}
