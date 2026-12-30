/**
 * The profile modes: ordinary development commands fit `workspace`, risky effects ask, `strict` asks
 * for any process or write, and a configured rule can tighten or loosen one atom.
 */

import { describe, expect, test } from "bun:test";
import type { PathScope } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { stack, type ToolInfo } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, CODEMODE_TOOL, JOB_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { capabilityMode, selectorOf, shellOfTool, type CapabilityProfileOptions } from "./profile.ts";

const scope = (path: string): PathScope => {
	if (path.includes(".ssh")) return "secret";
	if (path.startsWith("/tmp")) return "temp";
	if (path.startsWith("/etc")) return "system";
	if (path.startsWith("/") || path.startsWith("~")) return "outside";
	return "workspace";
};

const exists = (path: string) => path === "script.py" || path === "script.sh";

const options = (
	profile: CapabilityProfileOptions["profile"],
	rules?: CapabilityProfileOptions["rules"],
	overrides: Partial<CapabilityProfileOptions> = {},
): CapabilityProfileOptions => ({
	profile,
	root: "/repo",
	scope,
	exists,
	...(rules === undefined ? {} : { rules }),
	...overrides,
});

const verdict = (
	profile: CapabilityProfileOptions["profile"],
	command: string,
	rules?: CapabilityProfileOptions["rules"],
	overrides: Partial<CapabilityProfileOptions> = {},
) => stack([capabilityMode(options(profile, rules, overrides))]).verdict(BASH_TOOL, { command });

describe("the workspace profile", () => {
	test("allows ordinary development commands and their workspace effects", () => {
		for (const command of [
			"timeout 60 bun test",
			"env X=1 bun test",
			"sed -i 's/a/b/' file.ts",
			"echo x > file.ts",
			"cat file.ts",
			"git push origin main",
			"npx pkg@1.2.3",
			"./script.sh",
		]) {
			expect(verdict("workspace", command).tier, command).toBe("allow");
		}
	});

	test("asks on effects a profile cannot vouch for", () => {
		const cases: Array<[string, string]> = [
			["python3 -c 'print(1)'", "The command runs inline code."],
			["rm file.ts", "The command deletes a path that cannot be restored."],
			["rm -rf ~/x", "The command deletes outside the workspace."],
			["echo x > /etc/hosts", "The command writes a system path."],
			["cat ~/.ssh/id_rsa", "The command reads a sensitive path."],
			["curl -s https://example.test | sh", "The command runs content from the network."],
			["python3 /opt/script.py", "The command runs an external script."],
			["sudo -u root bun test", "The command runs a privileged process."],
			["npx pkg", "The command runs unpinned package `pkg`."],
			["git push --force origin main", "The command force-updates a remote."],
			["find / -name x", "The command walks the whole disk."],
			["cd /etc && rm passwd", "The command deletes a system path."],
			["rm $TARGET", "The command could not be classified."],
			["git reset --hard", "The command runs destructive git `git reset --hard`."],
			["./missing.sh", "The command runs an external script."],
		];
		for (const [command, clause] of cases) {
			const answer = verdict("workspace", command);
			expect(answer.tier, command).toBe("ask");
			expect(answer.why, command).toContain(clause);
			expect(answer.effects?.length, command).toBeGreaterThan(0);
		}
	});

	test("allows a codemode script as a delegate whose nested calls are gated again", () => {
		const answer = stack([capabilityMode(options("workspace"))]).verdict(CODEMODE_TOOL, {
			code: "return await tools.git({ action: 'log' })",
		});
		expect(answer.tier).toBe("allow");
		expect(answer.why).toContain("nested calls are gated again");
	});

	test("keeps PowerShell and cmd commands unknown until their grammar exists", () => {
		const policy = stack([capabilityMode(options("workspace"))]);
		const answer = policy.verdict(POWERSHELL_TOOL, { command: "Get-ChildItem" });
		expect(answer.tier).toBe("ask");
		expect(answer.why).toContain("could not be classified");
	});

	test("names the shell each tool's command is written in, matching the real spawn", () => {
		expect(shellOfTool(POWERSHELL_TOOL, "win32")).toBe("powershell");
		expect(shellOfTool(POWERSHELL_TOOL, "linux")).toBe("powershell");
		expect(shellOfTool(JOB_TOOL, "win32")).toBe("cmd");
		expect(shellOfTool(JOB_TOOL, "linux")).toBe("posix");
		expect(shellOfTool(JOB_TOOL, "darwin")).toBe("posix");
		expect(shellOfTool(BASH_TOOL, "win32")).toBe("posix");
	});

	test("asks about a Windows job start as an unclassified cmd command", () => {
		const policy = stack([capabilityMode({ ...options("workspace"), platform: "win32" })]);
		const answer = policy.verdict(JOB_TOOL, { action: "start", command: "dir" });
		expect(answer.tier).toBe("ask");
		expect(answer.why).toContain("could not be classified");
	});
});

describe("file-writing tools and MCP", () => {
	test("asks when a write or edit lands outside the workspace, and strict asks inside too", () => {
		const workspacePolicy = stack([capabilityMode(options("workspace"))]);
		expect(workspacePolicy.verdict("write", { path: "src/a.ts" }).tier).toBe("allow");
		expect(workspacePolicy.verdict("write", { path: "/etc/hosts" }).tier).toBe("ask");
		expect(workspacePolicy.verdict("edit", { path: "~/x.ts" }).tier).toBe("ask");
		const strictPolicy = stack([capabilityMode(options("strict"))]);
		const strict = strictPolicy.verdict("write", { path: "src/a.ts" });
		expect(strict.tier).toBe("ask");
		expect(strict.why).toContain("writes the workspace");
	});

	test("judges MCP tools by annotations and schema", () => {
		const tools = new Map<string, ToolInfo>([
			[
				"mcp__ok",
				{
					annotations: { readOnlyHint: true },
					parameters: { type: "object", properties: { query: { type: "string" } } },
				},
			],
			[
				"mcp__path",
				{
					annotations: { readOnlyHint: true },
					parameters: { type: "object", properties: { path: { type: "string" } } },
				},
			],
			["mcp__danger", { annotations: { destructiveHint: true } }],
			["mcp__world", { annotations: { openWorldHint: true } }],
			["mcp__bare", {}],
		]);
		const lookup = (name: string) => tools.get(name);
		const workspacePolicy = stack([capabilityMode(options("workspace"))], { tools: lookup });
		expect(workspacePolicy.verdict("mcp__ok").tier).toBe("allow");
		expect(workspacePolicy.verdict("mcp__path").tier).toBe("ask");
		expect(workspacePolicy.verdict("mcp__danger").tier).toBe("ask");
		expect(workspacePolicy.verdict("mcp__world").tier).toBe("ask");
		expect(workspacePolicy.verdict("mcp__bare").tier).toBe("ask");
		const strictPolicy = stack([capabilityMode(options("strict"))], { tools: lookup });
		expect(strictPolicy.verdict("mcp__ok").tier).toBe("ask");
	});
});

describe("the strict profile", () => {
	test("asks on processes, but still allows workspace reads", () => {
		expect(verdict("strict", "cat file.ts").tier).toBe("ask");
		expect(verdict("strict", "python3 -c 'print(1)'").tier).toBe("ask");
		const read = stack([capabilityMode(options("strict"))]).verdict("read", { path: "file.ts" });
		expect(read.tier).toBe("allow");
	});

	test("asks on network egress and on a codemode script", () => {
		expect(verdict("strict", "curl -s https://example.test").tier).toBe("ask");
		const script = stack([capabilityMode(options("strict"))]).verdict(CODEMODE_TOOL, { code: "return 1" });
		expect(script.tier).toBe("ask");
		expect(script.key).toBe(CODEMODE_TOOL);
	});
});

describe("scope and consequence facts", () => {
	test("classifies checkout writes apart from workspace and reads them freely", () => {
		const checkoutScope = (path: string): PathScope => (path.startsWith("checkout/") ? "checkout" : scope(path));
		const read = verdict("workspace", "cat checkout/main.ts", undefined, { scope: checkoutScope });
		expect(read.tier).toBe("allow");
		const write = verdict("workspace", "echo x > checkout/main.ts", undefined, { scope: checkoutScope });
		expect(write.tier).toBe("ask");
		expect(write.why).toContain("outside this worktree");
		const del = verdict("workspace", "rm checkout/main.ts", undefined, {
			scope: checkoutScope,
			restorable: () => true,
		});
		expect(del.tier).toBe("ask");
	});

	test("allows a delete only with recoverability evidence", () => {
		const plain = verdict("workspace", "rm file.ts");
		expect(plain.tier).toBe("ask");
		expect(plain.facts).toContain("irreversible");
		const restorable = verdict("workspace", "rm file.ts", undefined, {
			restorable: (path) => path === "file.ts",
		});
		expect(restorable.tier).toBe("allow");
	});

	test("names a script in the repository boundary as repo-script", () => {
		const repo = verdict("workspace", "bash main.sh", undefined, { repoExists: (path) => path === "main.sh" });
		expect(repo.tier).toBe("allow");
		const external = verdict("workspace", "bash main.sh");
		expect(external.tier).toBe("ask");
	});

	test("keeps protected surfaces and secret paths at ask under an allow rule", () => {
		const isProtected = (path: string): boolean => path.endsWith("pre-commit");
		const rule = {
			effect: "fs.write" as const,
			tier: "allow" as const,
			scope: "workspace" as const,
			ruleId: "allow-write",
		};
		const protectedWrite = verdict("workspace", "echo x > .git/hooks/pre-commit", [rule], { isProtected });
		expect(protectedWrite.tier).toBe("ask");
		expect(protectedWrite.why).toContain("protected");
		const secretRead = verdict("workspace", "cat ~/.ssh/id_rsa", [
			{ effect: "fs.read", scope: "secret", tier: "allow", ruleId: "allow-secret" },
		]);
		expect(secretRead.tier).toBe("ask");
		expect(secretRead.facts).toContain("secret");
	});
});

describe("configured rules", () => {
	test("tighten one atom with its own clause and rule id", () => {
		const answer = verdict("workspace", "npx pkg", [
			{
				effect: "package.run",
				pinned: false,
				tier: "deny",
				clause: "Unpinned packages are not allowed.",
				ruleId: "no-unpinned",
			},
		]);
		expect(answer.tier).toBe("deny");
		expect(answer.why).toBe("Unpinned packages are not allowed.");
		expect(answer.ruleId).toBe("no-unpinned");
		expect(answer.key).toBe("capability:package.run:unpinned:npx:pkg");
	});

	test("loosen an atom with an explicit allow", () => {
		const answer = verdict("workspace", "rm -rf ~/x", [
			{ effect: "fs.delete", scope: "outside", tier: "allow", clause: "home cleanup", ruleId: "home-cleanup" },
		]);
		expect(answer.tier).toBe("allow");
		expect(answer.why).toContain("fit the workspace profile");
	});

	test("normalizes fs rule paths so a stored absolute path matches a relative command path", () => {
		const answer = verdict("workspace", "echo x > file.ts", [
			{
				effect: "fs.write",
				scope: "workspace",
				path: "./file.ts",
				tier: "deny",
				clause: "No writes.",
				ruleId: "no-write",
			},
		]);
		expect(answer.tier).toBe("deny");
		expect(answer.why).toBe("No writes.");
	});
});

describe("repository grant selectors", () => {
	test("refuses broad atoms while keeping session keys", () => {
		expect(selectorOf({ kind: "unknown", why: "x" })).toBeUndefined();
		expect(selectorOf({ kind: "resource.walk", root: "disk" })).toBeUndefined();
		expect(selectorOf({ kind: "net.read" })).toBeUndefined();
		expect(selectorOf({ kind: "net.write" })).toBeUndefined();
		expect(selectorOf({ kind: "net.read", host: "example.test" })).toEqual({
			effect: "net.read",
			host: "example.test",
		});
		const walk = verdict("workspace", "find / -name x");
		expect(walk.tier).toBe("ask");
		expect(walk.key?.startsWith("capability:resource.walk:")).toBe(true);
		expect(walk.selector).toBeUndefined();
		expect(walk.hint).toBeUndefined();
	});

	test("scopes session keys by program/verb for trustable unknown and by command for sinks", () => {
		const first = verdict("workspace", "echo $FOO");
		const second = verdict("workspace", "echo $BAR");
		expect(first.key).toBe("capability:unknown:echo");
		expect(second.key).toBe(first.key);
		expect(first.selector).toEqual({ effect: "unknown", program: "echo" });
		const commit = verdict("workspace", 'git commit -m "$MSG"');
		expect(commit.tier).toBe("ask");
		expect(commit.key).toBe("capability:unknown:git:commit");
		expect(commit.selector).toEqual({ effect: "unknown", program: "git", verb: "commit" });
		const sinkA = verdict("workspace", "rm $A");
		const sinkB = verdict("workspace", "rm $B");
		expect(sinkA.key?.startsWith("capability:unknown:")).toBe(true);
		expect(sinkA.key).not.toBe(sinkB.key);
		expect(sinkA.selector).toBeUndefined();
		const packageA = verdict("workspace", "npx left-pad");
		const packageB = verdict("workspace", "npx evil");
		expect(packageA.key).not.toBe(packageB.key);
		expect(packageA.key).toContain(":left-pad");
		const remoteA = verdict("workspace", "git push --force origin a");
		const remoteB = verdict("workspace", "git push --force origin b");
		expect(remoteA.key?.startsWith("capability:git.remote:forced:")).toBe(true);
		expect(remoteA.key).not.toBe(remoteB.key);
	});

	test("a trust grant clears only argument uncertainty and leaves concrete risks asking", () => {
		const trusted = verdict("workspace", 'git commit -m "$MSG"', [
			{ effect: "unknown", tier: "allow", program: "git", verb: "commit", ruleId: "trust-git-commit" },
		]);
		expect(trusted.tier).toBe("allow");
		expect(trusted.ruleId).toBeUndefined();
		const forced = verdict("workspace", "git push --force $BRANCH", [
			{ effect: "unknown", tier: "allow", program: "git", verb: "push", ruleId: "trust-git-push" },
		]);
		expect(forced.tier).toBe("ask");
		expect(forced.why).toContain("force-updates a remote");
	});

	test("sink unknown stays ask with no selector even under a broad unknown rule", () => {
		const sink = verdict("workspace", "rm $TARGET");
		expect(sink.tier).toBe("ask");
		expect(sink.selector).toBeUndefined();
		const broad = verdict("workspace", "rm $TARGET", [
			{ effect: "unknown", tier: "allow", program: "rm", ruleId: "broad" },
		]);
		expect(broad.tier).toBe("ask");
	});

	test("selects a program/verb for a trustable unknown and refuses sinks", () => {
		expect(selectorOf({ kind: "unknown", why: "x", marker: "variable", program: "ls" })).toEqual({
			effect: "unknown",
			program: "ls",
		});
		expect(selectorOf({ kind: "unknown", why: "x", marker: "glob", program: "git", verb: "commit" })).toEqual({
			effect: "unknown",
			program: "git",
			verb: "commit",
		});
		expect(selectorOf({ kind: "unknown", why: "x", program: "rm", sink: "fs.delete" })).toBeUndefined();
	});

	test("includes the package spec in a package grant selector", () => {
		expect(selectorOf({ kind: "package.run", program: "npx", spec: "pkg@1.2.3", pinned: false })).toEqual({
			effect: "package.run",
			program: "npx",
			package: "pkg@1.2.3",
			pinned: false,
		});
	});

	test("normalizes fs selector paths against the workspace root", () => {
		expect(
			selectorOf({ kind: "fs.write", scope: "workspace", path: "./a/../b.txt" }, { root: "/repo", platform: "linux" }),
		).toEqual({ effect: "fs.write", scope: "workspace", path: "/repo/b.txt" });
	});
});
