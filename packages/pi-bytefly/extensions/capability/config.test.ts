/**
 * The capability config layers: malformed rules are dropped whole, the project layer may only tighten
 * or deny, only the user layer grants, and a grant applies only inside its repository.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	addCapabilityDenial,
	addCapabilityGrant,
	capabilityRepoRoot,
	denialForVerdict,
	grantForVerdict,
	loadCapabilityState,
	mergeCapabilityLayers,
	readCapabilityLayer,
	readCapabilityRule,
	readUserCapabilityLayer,
	removeCapabilityDenial,
	removeCapabilityGrant,
} from "./config.ts";
import type { Verdict } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { normalizeEffectPath } from "./shell/scope.ts";

const tempRoot = mkdtempSync(join(tmpdir(), "bytefly-capability-config-"));
const WORKTREE_ENV = ["PI_WORKTREE_ROOT", "PI_WORKTREE_BRANCH", "PI_WORKTREE_MAIN"] as const;
const savedEnv = new Map<string, string | undefined>();
beforeAll(() => {
	for (const key of WORKTREE_ENV) {
		savedEnv.set(key, process.env[key]);
		delete process.env[key];
	}
});
afterAll(() => {
	for (const key of WORKTREE_ENV) {
		const value = savedEnv.get(key);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	rmSync(tempRoot, { recursive: true, force: true });
});

function freshDirs(name: string): { root: string; agentDir: string } {
	const base = join(tempRoot, name);
	const root = join(base, "repo");
	const agentDir = join(base, "agent");
	mkdirSync(root, { recursive: true });
	mkdirSync(agentDir, { recursive: true });
	return { root, agentDir };
}

describe("reading one layer", () => {
	test("drops malformed rules whole and keeps valid selectors", () => {
		expect(readCapabilityRule({ effect: "fs.write", tier: "ask", scope: "outside" })).toEqual({
			effect: "fs.write",
			tier: "ask",
			scope: "outside",
		});
		expect(
			readCapabilityRule({ effect: "unknown", tier: "allow", program: "git", verb: "commit", marker: "glob" }),
		).toEqual({ effect: "unknown", tier: "allow", program: "git", verb: "commit", marker: "glob" });
		expect(readCapabilityRule({ effect: "unknown", tier: "allow", marker: "moon" })).toBeUndefined();
		expect(readCapabilityRule({ effect: "fs.write", tier: "nope" })).toBeUndefined();
		expect(readCapabilityRule({ effect: "fs.write", tier: "allow", scope: "moon" })).toBeUndefined();
		expect(readCapabilityRule({ effect: "process.exec", tier: "ask", program: 42 })).toBeUndefined();
		expect(
			readCapabilityRule({
				effect: "process.exec",
				tier: "ask",
				program: "bun",
				privileged: true,
				createdAt: "2026-01-01T00:00:00.000Z",
			}),
		).toEqual({
			effect: "process.exec",
			tier: "ask",
			program: "bun",
			privileged: true,
			createdAt: "2026-01-01T00:00:00.000Z",
		});
		const layer = readCapabilityLayer({
			profile: "workspace",
			rules: [{ effect: "fs.delete", tier: "deny", scope: "outside", ruleId: "no-outside" }, { bad: true }],
			grants: [{ effect: "fs.delete", tier: "allow", scope: "outside", repo: "/repo" }],
			denials: [{ effect: "fs.write", tier: "deny", scope: "outside", repo: "/repo" }],
		});
		expect(layer.profile).toBe("workspace");
		expect(layer.rules).toEqual([{ effect: "fs.delete", tier: "deny", scope: "outside", ruleId: "no-outside" }]);
		expect(layer.grants).toHaveLength(1);
		expect(layer.denials).toHaveLength(1);
	});

	test("rejects removed selectors and effects instead of broadening them", () => {
		const layer = readCapabilityLayer({
			rules: [
				{ effect: "process.exec", tier: "deny", origin: "remote-content", program: "sh", ruleId: "legacy" },
				{ effect: "package.run", tier: "deny" },
				{ effect: "resource.walk", tier: "deny" },
				{ effect: "process.exec", tier: "deny", package: "left-pad" },
			],
		});
		expect(layer.rules).toEqual([]);
		expect(layer.rejected).toEqual([
			'rules[0]: key "origin" is not a supported rule selector',
			'rules[1]: effect "package.run" is not a known effect',
			'rules[2]: effect "resource.walk" is not a known effect',
			'rules[3]: key "package" is not a supported rule selector',
		]);
	});

	test("names every malformed entry it drops, including a bad profile", () => {
		const layer = readCapabilityLayer({
			profile: "loose",
			rules: [
				{ effect: "fs.write", tier: "nope" },
				{ effect: "fs.write", tier: "ask", scope: "moon" },
			],
			grants: "nope",
			denials: "nope",
		});
		expect(layer.rules).toEqual([]);
		expect(layer.grants).toEqual([]);
		expect(layer.denials).toEqual([]);
		expect(layer.rejected).toEqual([
			'profile "loose" is not workspace or off',
			'rules[0]: tier "nope" is not allow, ask or deny',
			'rules[1]: scope "moon" is not a known scope',
			"grants must be an array",
			"denials must be an array",
		]);
	});
});

describe("merging user and project layers", () => {
	const userRule = { effect: "fs.delete", tier: "allow", scope: "outside", ruleId: "user-allow" } as const;
	const projectAllow = { effect: "process.exec", tier: "allow", program: "sh" } as const;
	const projectDeny = { effect: "fs.delete", tier: "deny", scope: "outside", ruleId: "no-outside" } as const;
	const projectStoredDeny = { effect: "fs.write", tier: "deny", repo: "/repo" } as const;

	test("lets the project tighten the setting but never loosen it", () => {
		expect(
			mergeCapabilityLayers(
				{ profile: "off", rules: [], grants: [], denials: [] },
				{ profile: "workspace", rules: [], grants: [], denials: [] },
				"/repo",
			).profile,
		).toBe("workspace");
		expect(
			mergeCapabilityLayers(
				{ profile: "workspace", rules: [], grants: [], denials: [] },
				{ profile: "off", rules: [], grants: [], denials: [] },
				"/repo",
			).profile,
		).toBe("workspace");
	});

	test("ignores project allows, grants and stored denials, and keeps user allows", () => {
		const merged = mergeCapabilityLayers(
			{ profile: "workspace", rules: [userRule], grants: [], denials: [] },
			{
				rules: [projectAllow, projectDeny],
				grants: [{ effect: "fs.write", tier: "allow" }],
				denials: [projectStoredDeny],
			},
			"/repo",
		);
		expect(merged.rules).toContain(userRule);
		expect(merged.rules).toContain(projectDeny);
		expect(merged.rules).not.toContain(projectAllow);
		expect(merged.rules).not.toContain(projectStoredDeny);
		expect(merged.rules.filter((rule) => rule.effect === "fs.write")).toEqual([]);
	});

	test("applies a user grant only inside its repository", () => {
		const grant = { effect: "process.exec", tier: "allow", program: "sh", repo: "/repo-a" } as const;
		const user = { rules: [], grants: [grant], denials: [] };
		expect(mergeCapabilityLayers(user, { rules: [], grants: [], denials: [] }, "/repo-a").rules).toContain(grant);
		expect(mergeCapabilityLayers(user, { rules: [], grants: [], denials: [] }, "/repo-b").rules).not.toContain(grant);
	});
});

describe("loading and writing the user document", () => {
	test("loads project rules tighten-only and ignores project grants", () => {
		const { root, agentDir } = freshDirs("load");
		writeFileSync(
			join(agentDir, "bytefly.json"),
			JSON.stringify({
				capability: {
					profile: "workspace",
					rules: [{ effect: "fs.delete", tier: "ask", scope: "outside" }],
				},
			}),
		);
		mkdirSync(join(root, ".pi"), { recursive: true });
		writeFileSync(
			join(root, ".pi", "bytefly.json"),
			JSON.stringify({
				capability: {
					profile: "workspace",
					rules: [{ effect: "fs.delete", tier: "deny", scope: "outside", ruleId: "project-deny" }],
					grants: [{ effect: "fs.write", tier: "allow" }],
				},
			}),
		);
		const loaded = loadCapabilityState(root, { agentDir });
		expect(loaded.profile).toBe("workspace");
		expect(loaded.rules.map((rule) => rule.effect)).toEqual(["fs.delete", "fs.delete"]);
		expect(loaded.grants).toEqual([]);
	});

	test("ignores project capability policy when the project is untrusted", () => {
		const { root, agentDir } = freshDirs("untrusted");
		writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ capability: { profile: "workspace" } }));
		mkdirSync(join(root, ".pi"), { recursive: true });
		writeFileSync(
			join(root, ".pi", "bytefly.json"),
			JSON.stringify({
				capability: {
					profile: "workspace",
					rules: [{ effect: "fs.delete", tier: "deny", scope: "outside", ruleId: "project-deny" }],
				},
			}),
		);
		const untrusted = loadCapabilityState(root, { agentDir, projectTrusted: false });
		expect(untrusted.profile).toBe("workspace");
		expect(untrusted.rules).toEqual([]);
		expect(untrusted.rejected).toEqual([]);
		expect(untrusted.projectIgnored).toBe(true);
		const trusted = loadCapabilityState(root, { agentDir, projectTrusted: true });
		expect(trusted.profile).toBe("workspace");
		expect(trusted.rules.map((rule) => rule.ruleId)).toEqual(["project-deny"]);
		expect(trusted.projectIgnored).toBeUndefined();
	});

	test("stores, loads and revokes a program/verb trust grant for an unknown command", () => {
		const { root, agentDir } = freshDirs("trust-unknown");
		const repo = capabilityRepoRoot(root);
		const verdict: Verdict = {
			tier: "ask",
			why: "The command could not be classified.",
			key: "capability:unknown:git:commit",
			selector: { effect: "unknown", program: "git", verb: "commit" },
		};
		const grant = grantForVerdict(verdict, repo);
		expect(grant).toEqual({
			effect: "unknown",
			tier: "allow",
			program: "git",
			verb: "commit",
			ruleId: "capability:unknown:git:commit",
			repo,
		});
		if (grant === undefined) return;
		addCapabilityGrant(grant, { agentDir });
		const saved = readUserCapabilityLayer({ agentDir }).grants;
		expect(saved).toEqual([{ ...grant, createdAt: expect.any(String) }]);
		expect(loadCapabilityState(root, { agentDir }).rules).toContainEqual(saved[0]);
		expect(removeCapabilityGrant(repo, "capability:unknown:git:commit", { agentDir })).toBe(true);
		expect(readUserCapabilityLayer({ agentDir }).grants).toEqual([]);
	});

	test("reports dropped user and project entries from the loaded state", () => {
		const { root, agentDir } = freshDirs("rejected");
		writeFileSync(
			join(agentDir, "bytefly.json"),
			JSON.stringify({ capability: { rules: [{ effect: "fs.write", tier: "nope" }] } }),
		);
		mkdirSync(join(root, ".pi"), { recursive: true });
		writeFileSync(join(root, ".pi", "bytefly.json"), JSON.stringify({ capability: { profile: "loose" } }));
		const loaded = loadCapabilityState(root, { agentDir });
		expect(loaded.rejected).toEqual([
			'user rules[0]: tier "nope" is not allow, ask or deny',
			'project profile "loose" is not workspace or off',
		]);
	});

	test("adds, loads and removes a repository grant in the user document", () => {
		const { root, agentDir } = freshDirs("grant");
		writeFileSync(
			join(agentDir, "bytefly.json"),
			JSON.stringify({ price: { currency: "USD" }, capability: { profile: "workspace" } }),
		);
		const repo = capabilityRepoRoot(root);
		const verdict: Verdict = {
			tier: "ask",
			why: "The command runs a privileged process.",
			key: "capability:process.exec:sh:privileged",
			selector: { effect: "process.exec", program: "sh", privileged: true },
		};
		const grant = grantForVerdict(verdict, repo);
		expect(grant).toEqual({
			effect: "process.exec",
			tier: "allow",
			program: "sh",
			privileged: true,
			ruleId: "capability:process.exec:sh:privileged",
			repo,
		});
		expect(grantForVerdict({ tier: "ask", why: "no selector" }, repo)).toBeUndefined();
		if (grant === undefined) return;
		addCapabilityGrant(grant, { agentDir });
		const saved = readUserCapabilityLayer({ agentDir }).grants;
		expect(saved).toEqual([{ ...grant, createdAt: expect.any(String) }]);
		expect(loadCapabilityState(root, { agentDir }).rules).toContainEqual(saved[0]);
		// Another repository does not see the grant.
		const other = freshDirs("other");
		expect(loadCapabilityState(other.root, { agentDir }).rules).toEqual([]);
		expect(removeCapabilityGrant(repo, grant.ruleId as string, { agentDir })).toBe(true);
		expect(removeCapabilityGrant(repo, grant.ruleId as string, { agentDir })).toBe(false);
		expect(readUserCapabilityLayer({ agentDir }).grants).toEqual([]);
	});

	test("coexists the same grant id in two repositories and isolates revoke", () => {
		const first = freshDirs("coexist-a");
		const second = freshDirs("coexist-b");
		const repoA = capabilityRepoRoot(first.root);
		const repoB = capabilityRepoRoot(second.root);
		const verdict: Verdict = {
			tier: "ask",
			why: "The command runs a privileged process.",
			key: "capability:process.exec:sh:privileged",
			selector: { effect: "process.exec", program: "sh", privileged: true },
		};
		const grantA = grantForVerdict(verdict, repoA);
		const grantB = grantForVerdict(verdict, repoB);
		if (grantA === undefined || grantB === undefined) return;
		addCapabilityGrant(grantA, { agentDir: first.agentDir });
		addCapabilityGrant(grantB, { agentDir: first.agentDir });
		const saved = readUserCapabilityLayer({ agentDir: first.agentDir }).grants;
		expect(saved.map((entry) => entry.repo)).toEqual([repoA, repoB]);
		expect(saved.every((entry) => typeof entry.createdAt === "string")).toBe(true);
		expect(loadCapabilityState(first.root, { agentDir: first.agentDir }).rules).toContainEqual(saved[0]);
		expect(loadCapabilityState(first.root, { agentDir: first.agentDir }).rules).not.toContainEqual(saved[1]);
		expect(loadCapabilityState(second.root, { agentDir: first.agentDir }).rules).toContainEqual(saved[1]);
		const id = grantA.ruleId as string;
		expect(removeCapabilityGrant(repoA, id, { agentDir: first.agentDir })).toBe(true);
		expect(readUserCapabilityLayer({ agentDir: first.agentDir }).grants).toEqual([saved[1]]);
		expect(loadCapabilityState(first.root, { agentDir: first.agentDir }).rules).toEqual([]);
		expect(removeCapabilityGrant(repoB, id, { agentDir: first.agentDir })).toBe(true);
		expect(readUserCapabilityLayer({ agentDir: first.agentDir }).grants).toEqual([]);
	});

	test("keeps a legacy grant without a repo readable, applicable and revocable", () => {
		const { root, agentDir } = freshDirs("legacy");
		const legacy = {
			effect: "process.exec",
			tier: "allow",
			program: "sh",
			ruleId: "legacy",
		} as const;
		writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ capability: { grants: [legacy] } }));
		expect(readUserCapabilityLayer({ agentDir }).grants).toEqual([legacy]);
		const loaded = loadCapabilityState(root, { agentDir });
		expect(loaded.grants).toEqual([legacy]);
		expect(loaded.rules).toContainEqual(legacy);
		const repo = capabilityRepoRoot(root);
		expect(removeCapabilityGrant(repo, "legacy", { agentDir })).toBe(true);
		expect(readUserCapabilityLayer({ agentDir }).grants).toEqual([]);
	});

	test("keys a linked worktree subdirectory grant to the main checkout", () => {
		const base = join(tempRoot, "wt-subdir");
		const main = join(base, "main");
		const worktree = join(base, "worktree");
		const nested = join(worktree, "src");
		mkdirSync(join(main, ".git", "worktrees", "worktree"), { recursive: true });
		mkdirSync(nested, { recursive: true });
		writeFileSync(join(worktree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "worktree")}\n`);
		expect(capabilityRepoRoot(nested)).toBe(main);
	});

	test("stores a normalized absolute path for an fs grant", () => {
		const { root, agentDir } = freshDirs("fs-path");
		const repo = capabilityRepoRoot(root);
		const verdict: Verdict = {
			tier: "ask",
			why: "The command writes outside the workspace.",
			key: "capability:fs.write:outside:./sub/../note.txt",
			selector: { effect: "fs.write", scope: "workspace", path: "./sub/../note.txt" },
		};
		const grant = grantForVerdict(verdict, repo);
		expect(grant?.path).toBe(normalizeEffectPath("./sub/../note.txt", repo));
		expect(grant?.path?.endsWith("note.txt")).toBe(true);
		if (grant === undefined) return;
		addCapabilityGrant(grant, { agentDir });
		const saved = readUserCapabilityLayer({ agentDir }).grants[0];
		expect(saved?.createdAt).toEqual(expect.any(String));
		expect(loadCapabilityState(root, { agentDir }).rules).toContainEqual(saved);
	});

	test("removes a legacy rule without a ruleId by its parsed entry", () => {
		const { root, agentDir } = freshDirs("legacy-no-id");
		const repo = capabilityRepoRoot(root);
		const grant = {
			effect: "process.exec",
			tier: "allow",
			program: "npx",
			repo,
		} as const;
		const denial = { ...grant, tier: "deny" } as const;
		writeFileSync(
			join(agentDir, "bytefly.json"),
			JSON.stringify({ capability: { grants: [grant], denials: [denial] } }),
		);
		const loaded = loadCapabilityState(root, { agentDir });
		expect(loaded.grants).toHaveLength(1);
		expect(loaded.denials).toHaveLength(1);
		expect(removeCapabilityGrant(repo, loaded.grants[0] as (typeof loaded.grants)[number], { agentDir })).toBe(true);
		expect(removeCapabilityGrant(repo, loaded.grants[0] as (typeof loaded.grants)[number], { agentDir })).toBe(false);
		expect(readUserCapabilityLayer({ agentDir }).grants).toEqual([]);
		expect(readUserCapabilityLayer({ agentDir }).denials).toHaveLength(1);
		expect(removeCapabilityDenial(repo, loaded.denials[0] as (typeof loaded.denials)[number], { agentDir })).toBe(true);
		expect(readUserCapabilityLayer({ agentDir }).denials).toEqual([]);
	});

	test("stores, loads, scopes and revokes a repository denial", () => {
		const { root, agentDir } = freshDirs("denial");
		const repo = capabilityRepoRoot(root);
		const verdict: Verdict = {
			tier: "ask",
			why: "The command deletes outside the workspace.",
			key: "capability:fs.delete:outside:./out/a.txt",
			selector: { effect: "fs.delete", scope: "outside", path: "./out/a.txt" },
		};
		const denial = denialForVerdict(verdict, repo);
		expect(denial).toEqual({
			effect: "fs.delete",
			tier: "deny",
			scope: "outside",
			path: normalizeEffectPath("./out/a.txt", repo),
			ruleId: "capability:fs.delete:outside:./out/a.txt",
			repo,
			clause: "The command deletes outside the workspace. The human denied it for this repository.",
		});
		expect(denialForVerdict({ tier: "ask", why: "no selector" }, repo)).toBeUndefined();
		if (denial === undefined) return;
		addCapabilityDenial(denial, { agentDir });
		const saved = readUserCapabilityLayer({ agentDir }).denials;
		expect(saved).toEqual([{ ...denial, createdAt: expect.any(String) }]);
		const loaded = loadCapabilityState(root, { agentDir });
		expect(loaded.denials).toContainEqual(saved[0]);
		expect(loaded.rules).toContainEqual(saved[0]);
		const other = freshDirs("denial-other");
		expect(loadCapabilityState(other.root, { agentDir }).denials).toEqual([]);
		expect(loadCapabilityState(other.root, { agentDir }).rules).toEqual([]);
		expect(removeCapabilityDenial(repo, denial.ruleId as string, { agentDir })).toBe(true);
		expect(removeCapabilityDenial(repo, denial.ruleId as string, { agentDir })).toBe(false);
		expect(readUserCapabilityLayer({ agentDir }).denials).toEqual([]);
	});
});
