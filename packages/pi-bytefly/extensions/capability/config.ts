/**
 * The `capability` section of `bytefly.json`: profile, rules and repository grants.
 *
 * The user document is the only layer that may store grants or loosen a default; the project document
 * may state a stricter profile and add ask/deny rules, but its allow rules and grants are ignored so a
 * checkout cannot authorize itself. Grants carry a repository root and apply only inside it.
 */

import { join, resolve } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import {
	configSection,
	projectDocumentRoot,
	SHARED_CONFIG_FILE,
	writeConfigValueAt,
} from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import type { EffectAtom, PathScope, ProcessOrigin } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { readJson } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { Tier, Verdict } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { linkedWorktreeCheckout } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { CapabilityProfile, CapabilityRule } from "./profile.ts";

/** The configured profile, including `off` as the loosest setting. */
export type CapabilitySetting = CapabilityProfile | "off";

/** One normalized layer of the `capability` section. */
export interface CapabilityLayer {
	profile?: CapabilitySetting;
	rules: CapabilityRule[];
	grants: CapabilityRule[];
}

/** What one session reads from the two config layers for its repository. */
export interface CapabilityState {
	profile: CapabilitySetting;
	/** Effective rules: user rules, tightened project rules, and this repository's grants. */
	rules: CapabilityRule[];
	/** User grants scoped to this repository, for listing and revoking. */
	grants: CapabilityRule[];
	repo: string;
}

/** The user document path the capability section is written to. */
export function capabilityConfigPath(options: { agentDir?: string } = {}): string {
	return join(options.agentDir ?? getAgentDir(), SHARED_CONFIG_FILE);
}

/** The repository identity a grant is scoped to: the checkout a linked worktree belongs to, else the root. */
export function capabilityRepoRoot(root: string): string {
	return resolve(linkedWorktreeCheckout(root) ?? root);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

const PROFILES: ReadonlySet<string> = new Set(["workspace", "strict", "off"]);
const TIERS: ReadonlySet<string> = new Set(["allow", "ask", "deny"]);
const EFFECT_KINDS: ReadonlySet<string> = new Set([
	"fs.read",
	"fs.write",
	"fs.delete",
	"process.exec",
	"package.run",
	"net.read",
	"net.write",
	"git.remote",
	"git.destructive",
	"resource.walk",
	"unknown",
]);
const SCOPES: ReadonlySet<string> = new Set(["workspace", "temp", "system", "outside", "secret"]);
const ORIGINS: ReadonlySet<string> = new Set([
	"program",
	"workspace-script",
	"inline",
	"external",
	"remote-content",
	"unknown",
]);

/** Read one rule, rejecting a rule whose selectors are malformed rather than broadening it. */
export function readCapabilityRule(raw: unknown): CapabilityRule | undefined {
	const record = asRecord(raw);
	if (record === undefined) return undefined;
	if (typeof record.effect !== "string" || !EFFECT_KINDS.has(record.effect)) return undefined;
	if (typeof record.tier !== "string" || !TIERS.has(record.tier)) return undefined;
	const rule: CapabilityRule = { effect: record.effect as EffectAtom["kind"], tier: record.tier as Tier };
	if (record.clause !== undefined) {
		if (typeof record.clause !== "string") return undefined;
		rule.clause = record.clause;
	}
	if (record.ruleId !== undefined) {
		if (typeof record.ruleId !== "string") return undefined;
		rule.ruleId = record.ruleId;
	}
	for (const key of ["program", "host", "path", "verb", "repo"] as const) {
		if (record[key] === undefined) continue;
		if (typeof record[key] !== "string") return undefined;
		rule[key] = record[key] as string;
	}
	if (record.scope !== undefined) {
		if (typeof record.scope !== "string" || !SCOPES.has(record.scope)) return undefined;
		rule.scope = record.scope as PathScope;
	}
	if (record.origin !== undefined) {
		if (typeof record.origin !== "string" || !ORIGINS.has(record.origin)) return undefined;
		rule.origin = record.origin as ProcessOrigin;
	}
	for (const key of ["pinned", "forced", "privileged"] as const) {
		if (record[key] === undefined) continue;
		if (typeof record[key] !== "boolean") return undefined;
		rule[key] = record[key] as boolean;
	}
	return rule;
}

function readRules(raw: unknown): CapabilityRule[] {
	if (!Array.isArray(raw)) return [];
	return raw.map(readCapabilityRule).filter((rule): rule is CapabilityRule => rule !== undefined);
}

/** Normalize one layer's raw section. */
export function readCapabilityLayer(raw: unknown): CapabilityLayer {
	const section = asRecord(raw);
	if (section === undefined) return { rules: [], grants: [] };
	const profile =
		typeof section.profile === "string" && PROFILES.has(section.profile)
			? (section.profile as CapabilitySetting)
			: undefined;
	return {
		...(profile === undefined ? {} : { profile }),
		rules: readRules(section.rules),
		grants: readRules(section.grants),
	};
}

const PROFILE_RANK: Readonly<Record<CapabilitySetting, number>> = { off: 0, workspace: 1, strict: 2 };

function sameRepo(left: string, right: string): boolean {
	return resolve(left) === resolve(right);
}

/** Merge the user and project layers: project may only tighten, never grant or allow. */
export function mergeCapabilityLayers(user: CapabilityLayer, project: CapabilityLayer, repo: string): CapabilityState {
	let profile: CapabilitySetting = "workspace";
	if (user.profile !== undefined) profile = user.profile;
	if (project.profile !== undefined && PROFILE_RANK[project.profile] > PROFILE_RANK[profile]) profile = project.profile;
	const projectRules = project.rules.filter((rule) => rule.tier !== "allow");
	const grants = user.grants.filter((grant) => grant.repo === undefined || sameRepo(grant.repo, repo));
	return {
		profile,
		rules: [...user.rules, ...projectRules, ...grants],
		grants,
		repo,
	};
}

/** Read the user layer only, for grant writes and listing. */
export function readUserCapabilityLayer(options: { agentDir?: string } = {}): CapabilityLayer {
	const document = readJson(capabilityConfigPath(options));
	return readCapabilityLayer(configSection(document, "capability"));
}

/** Load the effective capability state for one workspace root. */
export function loadCapabilityState(cwd: string, options: { agentDir?: string } = {}): CapabilityState {
	const agentDir = options.agentDir ?? getAgentDir();
	const userDocument = readJson(capabilityConfigPath({ agentDir }));
	const projectDocument = readJson(join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, SHARED_CONFIG_FILE));
	const user = readCapabilityLayer(configSection(userDocument, "capability"));
	const project = readCapabilityLayer(configSection(projectDocument, "capability"));
	return mergeCapabilityLayers(user, project, capabilityRepoRoot(cwd));
}

/** Turn the deciding atom's selector into a stored allow rule for one repository. */
export function grantForVerdict(verdict: Verdict, repo: string): CapabilityRule | undefined {
	if (verdict.selector === undefined) return undefined;
	return readCapabilityRule({
		...verdict.selector,
		tier: "allow",
		ruleId: verdict.key ?? "capability:grant",
		repo,
	});
}

/** Append one grant to the user document, replacing an existing grant with the same id. */
export function addCapabilityGrant(rule: CapabilityRule, options: { agentDir?: string } = {}): void {
	const existing = readUserCapabilityLayer(options).grants.filter((grant) => grant.ruleId !== rule.ruleId);
	writeConfigValueAt(capabilityConfigPath(options), "capability", ["grants"], [...existing, rule]);
}

/** Remove one grant by id from the user document; false when no grant has that id. */
export function removeCapabilityGrant(id: string, options: { agentDir?: string } = {}): boolean {
	const existing = readUserCapabilityLayer(options).grants;
	const next = existing.filter((grant) => grant.ruleId !== id);
	if (next.length === existing.length) return false;
	writeConfigValueAt(capabilityConfigPath(options), "capability", ["grants"], next);
	return true;
}
