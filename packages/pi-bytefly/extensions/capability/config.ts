/**
 * The `capability` section of `bytefly.json`: profile, rules and repository decisions.
 *
 * The user document is the only layer that may store grants, denials or loosen a default; the project
 * document may state a stricter profile and add ask/deny rules, but its allow rules, grants and stored
 * denials are ignored so a checkout cannot authorize itself. Grants and denials carry a repository root
 * and apply only inside it.
 */

import { join, resolve } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import {
	configSection,
	projectDocumentRoot,
	SHARED_CONFIG_FILE,
	writeConfigValueAt,
} from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import {
	EFFECT_KINDS,
	PATH_SCOPES,
	UNKNOWN_MARKERS,
	type EffectAtom,
	type PathScope,
	type UnknownMarker,
} from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { readJson, readJsonResult } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { Tier, Verdict } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { linkedWorktreeCheckout } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { CapabilityRule } from "./profile.ts";
import { normalizeEffectPath } from "./shell/scope.ts";

/** The configured setting: the workspace policy or `off`. */
export type CapabilitySetting = "workspace" | "off";

/** One normalized layer of the `capability` section. */
export interface CapabilityLayer {
	profile?: CapabilitySetting;
	rules: CapabilityRule[];
	grants: CapabilityRule[];
	denials: CapabilityRule[];
	/** Malformed entries dropped while reading, each with its reason. */
	rejected?: string[];
}

/** What one session reads from the two config layers for its repository. */
export interface CapabilityState {
	profile: CapabilitySetting;
	/** Effective rules: user rules, tightened project rules, and this repository's grants and denials. */
	rules: CapabilityRule[];
	/** User grants scoped to this repository, for listing and revoking. */
	grants: CapabilityRule[];
	/** User denials scoped to this repository, for listing and revoking. */
	denials: CapabilityRule[];
	repo: string;
	/** Malformed user or project entries dropped while reading, with their reasons. */
	rejected: string[];
	/** Whether an untrusted project's `.pi/bytefly.json` existed and was not read. */
	projectIgnored?: boolean;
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

const PROFILES: ReadonlySet<string> = new Set(["workspace", "off"]);
const TIERS: ReadonlySet<string> = new Set(["allow", "ask", "deny"]);
const EFFECT_KINDS_SET: ReadonlySet<string> = new Set(EFFECT_KINDS);
const SCOPES: ReadonlySet<string> = new Set(PATH_SCOPES);
const MARKERS: ReadonlySet<string> = new Set(UNKNOWN_MARKERS);
/** Every key a stored rule may carry; anything else is rejected rather than silently widened. */
const RULE_KEYS: ReadonlySet<string> = new Set([
	"effect",
	"tier",
	"clause",
	"ruleId",
	"createdAt",
	"scope",
	"path",
	"program",
	"host",
	"forced",
	"verb",
	"marker",
	"privileged",
	"repo",
]);

type RuleParse = { rule: CapabilityRule } | { reason: string };

/** Read one rule, naming why it was rejected instead of broadening it. */
function parseCapabilityRule(raw: unknown): RuleParse {
	const record = asRecord(raw);
	if (record === undefined) return { reason: "rule is not an object" };
	for (const key of Object.keys(record)) {
		if (!RULE_KEYS.has(key)) return { reason: `key ${JSON.stringify(key)} is not a supported rule selector` };
	}
	if (typeof record.effect !== "string" || !EFFECT_KINDS_SET.has(record.effect))
		return { reason: `effect ${JSON.stringify(record.effect)} is not a known effect` };
	if (typeof record.tier !== "string" || !TIERS.has(record.tier))
		return { reason: `tier ${JSON.stringify(record.tier)} is not allow, ask or deny` };
	const rule: CapabilityRule = { effect: record.effect as EffectAtom["kind"], tier: record.tier as Tier };
	if (record.clause !== undefined) {
		if (typeof record.clause !== "string") return { reason: "clause must be a string" };
		rule.clause = record.clause;
	}
	if (record.ruleId !== undefined) {
		if (typeof record.ruleId !== "string") return { reason: "ruleId must be a string" };
		rule.ruleId = record.ruleId;
	}
	if (record.createdAt !== undefined) {
		if (typeof record.createdAt !== "string") return { reason: "createdAt must be a string" };
		rule.createdAt = record.createdAt;
	}
	for (const key of ["program", "host", "path", "verb", "repo"] as const) {
		if (record[key] === undefined) continue;
		if (typeof record[key] !== "string") return { reason: `${key} must be a string` };
		rule[key] = record[key] as string;
	}
	if (record.scope !== undefined) {
		if (typeof record.scope !== "string" || !SCOPES.has(record.scope))
			return { reason: `scope ${JSON.stringify(record.scope)} is not a known scope` };
		rule.scope = record.scope as PathScope;
	}
	if (record.marker !== undefined) {
		if (typeof record.marker !== "string" || !MARKERS.has(record.marker))
			return { reason: `marker ${JSON.stringify(record.marker)} is not a known uncertainty marker` };
		rule.marker = record.marker as UnknownMarker;
	}
	for (const key of ["forced", "privileged"] as const) {
		if (record[key] === undefined) continue;
		if (typeof record[key] !== "boolean") return { reason: `${key} must be a boolean` };
		rule[key] = record[key] as boolean;
	}
	return { rule };
}

/** Read one rule, returning undefined when malformed. */
export function readCapabilityRule(raw: unknown): CapabilityRule | undefined {
	const parsed = parseCapabilityRule(raw);
	return "rule" in parsed ? parsed.rule : undefined;
}

function readRules(raw: unknown, label: string): { rules: CapabilityRule[]; rejected: string[] } {
	if (raw === undefined) return { rules: [], rejected: [] };
	if (!Array.isArray(raw)) return { rules: [], rejected: [`${label} must be an array`] };
	const rules: CapabilityRule[] = [];
	const rejected: string[] = [];
	raw.forEach((entry, index) => {
		const parsed = parseCapabilityRule(entry);
		if ("rule" in parsed) rules.push(parsed.rule);
		else rejected.push(`${label}[${index}]: ${parsed.reason}`);
	});
	return { rules, rejected };
}

/** Normalize one layer's raw section. */
export function readCapabilityLayer(raw: unknown): CapabilityLayer {
	const section = asRecord(raw);
	if (section === undefined) return { rules: [], grants: [], denials: [], rejected: [] };
	const rejected: string[] = [];
	let profile: CapabilitySetting | undefined;
	if (section.profile !== undefined) {
		if (typeof section.profile === "string" && PROFILES.has(section.profile)) {
			profile = section.profile as CapabilitySetting;
		} else {
			rejected.push(`profile ${JSON.stringify(section.profile)} is not workspace or off`);
		}
	}
	const rules = readRules(section.rules, "rules");
	const grants = readRules(section.grants, "grants");
	const denials = readRules(section.denials, "denials");
	return {
		...(profile === undefined ? {} : { profile }),
		rules: rules.rules,
		grants: grants.rules,
		denials: denials.rules,
		rejected: [...rejected, ...rules.rejected, ...grants.rejected, ...denials.rejected],
	};
}

const PROFILE_RANK: Readonly<Record<CapabilitySetting, number>> = { off: 0, workspace: 1 };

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
	// Project `denials` are ignored like its `grants`; a project denies through its `rules`.
	const denials = user.denials.filter((denial) => denial.repo === undefined || sameRepo(denial.repo, repo));
	return {
		profile,
		rules: [...user.rules, ...projectRules, ...grants, ...denials],
		grants,
		denials,
		repo,
		rejected: [
			...(user.rejected ?? []).map((entry) => `user ${entry}`),
			...(project.rejected ?? []).map((entry) => `project ${entry}`),
		],
	};
}

/** Read the user layer only, for grant writes and listing. */
export function readUserCapabilityLayer(options: { agentDir?: string } = {}): CapabilityLayer {
	const document = readJson(capabilityConfigPath(options));
	return readCapabilityLayer(configSection(document, "capability"));
}

/** Load the effective capability state for one workspace root; an untrusted project contributes nothing. */
export function loadCapabilityState(
	cwd: string,
	options: { agentDir?: string; projectTrusted?: boolean } = {},
): CapabilityState {
	const agentDir = options.agentDir ?? getAgentDir();
	const projectTrusted = options.projectTrusted ?? true;
	const userDocument = readJson(capabilityConfigPath({ agentDir }));
	const projectPath = join(projectDocumentRoot(cwd), CONFIG_DIR_NAME, SHARED_CONFIG_FILE);
	const projectDocument = projectTrusted ? readJson(projectPath) : undefined;
	const projectIgnored = !projectTrusted && readJsonResult(projectPath).state !== "absent";
	const user = readCapabilityLayer(configSection(userDocument, "capability"));
	const project = readCapabilityLayer(configSection(projectDocument, "capability"));
	const merged = mergeCapabilityLayers(user, project, capabilityRepoRoot(cwd));
	return projectIgnored ? { ...merged, projectIgnored: true } : merged;
}

/** Turn the deciding atom's selector into a stored allow or deny rule for one repository. */
function storedDecisionForVerdict(verdict: Verdict, repo: string, tier: "allow" | "deny"): CapabilityRule | undefined {
	if (verdict.selector === undefined) return undefined;
	const selector = verdict.selector;
	const path =
		typeof selector.path === "string" &&
		(selector.effect === "fs.read" || selector.effect === "fs.write" || selector.effect === "fs.delete")
			? normalizeEffectPath(selector.path, repo)
			: selector.path;
	return readCapabilityRule({
		...selector,
		...(path === undefined ? {} : { path }),
		tier,
		ruleId: verdict.key ?? (tier === "allow" ? "capability:grant" : "capability:deny"),
		repo,
		...(tier === "deny" ? { clause: `${verdict.why} The human denied it for this repository.` } : {}),
	});
}

/** Turn the deciding atom's selector into a stored allow rule for one repository. */
export function grantForVerdict(verdict: Verdict, repo: string): CapabilityRule | undefined {
	return storedDecisionForVerdict(verdict, repo, "allow");
}

/** Turn the deciding atom's selector into a stored deny rule for one repository. */
export function denialForVerdict(verdict: Verdict, repo: string): CapabilityRule | undefined {
	return storedDecisionForVerdict(verdict, repo, "deny");
}

/** Whether two stored decisions share the `(repo, ruleId)` identity used for replacement and removal. */
function sameStoredRule(left: CapabilityRule, right: CapabilityRule): boolean {
	if (left.ruleId !== right.ruleId) return false;
	if (left.repo === undefined || right.repo === undefined) return left.repo === right.repo;
	return sameRepo(left.repo, right.repo);
}

type StoredDecisionSection = "grants" | "denials";

function storedRulesOf(layer: CapabilityLayer, section: StoredDecisionSection): CapabilityRule[] {
	return section === "grants" ? layer.grants : layer.denials;
}

/** Append one stored decision, replacing an entry with the same `(repo, ruleId)` identity. */
function addStoredRule(
	section: StoredDecisionSection,
	rule: CapabilityRule,
	options: { agentDir?: string } = {},
): void {
	const existing = storedRulesOf(readUserCapabilityLayer(options), section).filter(
		(entry) => !sameStoredRule(entry, rule),
	);
	const stored: CapabilityRule = { ...rule, createdAt: rule.createdAt ?? new Date().toISOString() };
	writeConfigValueAt(capabilityConfigPath(options), "capability", [section], [...existing, stored]);
}

/** Whether two stored rules are the same parsed entry, including a legacy rule without a `ruleId`. */
function sameStoredEntry(left: CapabilityRule, right: CapabilityRule): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

/** Remove one stored decision by `(repo, id)` or by its parsed rule entry. */
function removeStoredRule(
	section: StoredDecisionSection,
	repo: string,
	target: string | CapabilityRule,
	options: { agentDir?: string } = {},
): boolean {
	const existing = storedRulesOf(readUserCapabilityLayer(options), section);
	const next = existing.filter((entry) => {
		if (typeof target === "string") {
			return !(entry.ruleId === target && (entry.repo === undefined || sameRepo(entry.repo, repo)));
		}
		return !sameStoredEntry(entry, target);
	});
	if (next.length === existing.length) return false;
	writeConfigValueAt(capabilityConfigPath(options), "capability", [section], next);
	return true;
}

/** Append one grant to the user document, replacing one with the same `(repo, ruleId)` identity. */
export function addCapabilityGrant(rule: CapabilityRule, options: { agentDir?: string } = {}): void {
	addStoredRule("grants", rule, options);
}

/**
 * Remove one grant from the user document by `(repo, id)` or by its parsed stored rule; a legacy
 * grant without `repo` matches from any repository, and false answers when no grant matches.
 */
export function removeCapabilityGrant(
	repo: string,
	target: string | CapabilityRule,
	options: { agentDir?: string } = {},
): boolean {
	return removeStoredRule("grants", repo, target, options);
}

/** Append one denial to the user document, replacing one with the same `(repo, ruleId)` identity. */
export function addCapabilityDenial(rule: CapabilityRule, options: { agentDir?: string } = {}): void {
	addStoredRule("denials", rule, options);
}

/**
 * Remove one denial from the user document by `(repo, id)` or by its parsed stored rule; a legacy
 * denial without `repo` matches from any repository, and false answers when no denial matches.
 */
export function removeCapabilityDenial(
	repo: string,
	target: string | CapabilityRule,
	options: { agentDir?: string } = {},
): boolean {
	return removeStoredRule("denials", repo, target, options);
}
