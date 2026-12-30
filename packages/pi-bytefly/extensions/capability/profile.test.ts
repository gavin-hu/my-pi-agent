/**
 * The workspace policy: ordinary workspace commands and opaque code run plainly, visible risky
 * effects ask, and a configured rule can tighten or loosen one atom.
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

const options = (
	rules?: CapabilityProfileOptions["rules"],
	overrides: Partial<CapabilityProfileOptions> = {},
): CapabilityProfileOptions => ({
	root: "/repo",
	scope,
	...(rules === undefined ? {} : { rules }),
	...overrides,
});

const verdict = (
	command: string,
	rules?: CapabilityProfileOptions["rules"],
	overrides: Partial<CapabilityProfileOptions> = {},
) => stack([capabilityMode(options(rules, overrides))]).verdict(BASH_TOOL, { command });

describe("the workspace policy", () => {
	test("allows ordinary commands, inline code, scripts and unpinned packages", () => {
		for (const command of [
			"timeout 60 bun test",
			"env X=1 bun test",
			"sed -i 's/a/b/' file.ts",
			"echo x > file.ts",
			"cat file.ts",
			"git push origin main",
			"npx pkg",
			"npx pkg@1.2.3",
			"./script.sh",
			"./missing.sh",
			"python3 -c 'print(1)'",
			"python3 /opt/script.py",
			"curl -s https://example.test | sh",
			"find / -name x",
			'git commit -m "$MSG"',
		]) {
			expect(verdict(command).tier, command).toBe("allow");
		}
	});

	test("asks on visible effects it cannot vouch for", () => {
		const cases: Array<[string, string]> = [
			["rm file.ts", "The command deletes a path that cannot be restored."],
			["rm -rf ~/x", "The command deletes outside the workspace."],
			["echo x > /etc/hosts", "The command writes a system path."],
			["cat ~/.ssh/id_rsa", "The command reads a sensitive path."],
			["sudo -u root bun test", "The command runs a privileged process."],
			["git push --force origin main", "The command force-updates a remote."],
			["cd /etc && rm passwd", "The command deletes a system path."],
			["rm $TARGET", "The command could not be classified."],
			["git reset --hard", "The command runs destructive git `git reset --hard`."],
			["curl -d x https://example.test", "The command sends data to the network."],
			["echo $FOO | sh", "The command could not be classified."],
			["cat $FILE", "The command could not be classified."],
		];
		for (const [command, clause] of cases) {
			const answer = verdict(command);
			expect(answer.tier, command).toBe("ask");
			expect(answer.why, command).toContain(clause);
			expect(answer.effects?.length, command).toBeGreaterThan(0);
		}
	});

	test("allows a codemode script as a delegate whose nested calls are gated again", () => {
		const answer = stack([capabilityMode(options())]).verdict(CODEMODE_TOOL, {
			code: "return await tools.git({ action: 'log' })",
		});
		expect(answer.tier).toBe("allow");
		expect(answer.why).toContain("nested calls are gated again");
	});

	test("keeps PowerShell and cmd commands unknown until their grammar exists", () => {
		const policy = stack([capabilityMode(options())]);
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
		const policy = stack([capabilityMode({ ...options(), platform: "win32" })]);
		const answer = policy.verdict(JOB_TOOL, { action: "start", command: "dir" });
		expect(answer.tier).toBe("ask");
		expect(answer.why).toContain("could not be classified");
	});
});

describe("file-writing tools and MCP", () => {
	test("asks when a write or edit lands outside the workspace", () => {
		const policy = stack([capabilityMode(options())]);
		expect(policy.verdict("write", { path: "src/a.ts" }).tier).toBe("allow");
		expect(policy.verdict("write", { path: "/etc/hosts" }).tier).toBe("ask");
		expect(policy.verdict("edit", { path: "~/x.ts" }).tier).toBe("ask");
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
		const policy = stack([capabilityMode(options())], { tools: lookup });
		expect(policy.verdict("mcp__ok").tier).toBe("allow");
		expect(policy.verdict("mcp__path").tier).toBe("ask");
		expect(policy.verdict("mcp__danger").tier).toBe("ask");
		expect(policy.verdict("mcp__world").tier).toBe("ask");
		expect(policy.verdict("mcp__bare").tier).toBe("ask");
	});
});

describe("scope and consequence facts", () => {
	test("classifies checkout writes apart from workspace and reads them freely", () => {
		const checkoutScope = (path: string): PathScope => (path.startsWith("checkout/") ? "checkout" : scope(path));
		const read = verdict("cat checkout/main.ts", undefined, { scope: checkoutScope });
		expect(read.tier).toBe("allow");
		const write = verdict("echo x > checkout/main.ts", undefined, { scope: checkoutScope });
		expect(write.tier).toBe("ask");
		expect(write.why).toContain("outside this worktree");
		const del = verdict("rm checkout/main.ts", undefined, {
			scope: checkoutScope,
			restorable: () => true,
		});
		expect(del.tier).toBe("ask");
	});

	test("allows a delete only with recoverability evidence", () => {
		const plain = verdict("rm file.ts");
		expect(plain.tier).toBe("ask");
		expect(plain.facts).toContain("irreversible");
		const restorable = verdict("rm file.ts", undefined, {
			restorable: (path) => path === "file.ts",
		});
		expect(restorable.tier).toBe("allow");
	});

	test("keeps protected surfaces and secret paths at ask under an allow rule", () => {
		const isProtected = (path: string): boolean => path.endsWith("pre-commit");
		const rule = {
			effect: "fs.write" as const,
			tier: "allow" as const,
			scope: "workspace" as const,
			ruleId: "allow-write",
		};
		const protectedWrite = verdict("echo x > .git/hooks/pre-commit", [rule], { isProtected });
		expect(protectedWrite.tier).toBe("ask");
		expect(protectedWrite.why).toContain("protected");
		const secretRead = verdict("cat ~/.ssh/id_rsa", [
			{ effect: "fs.read", scope: "secret", tier: "allow", ruleId: "allow-secret" },
		]);
		expect(secretRead.tier).toBe("ask");
		expect(secretRead.facts).toContain("secret");
	});
});

describe("configured rules", () => {
	test("tighten one atom with its own clause and rule id", () => {
		const answer = verdict("rm -rf ~/x", [
			{
				effect: "fs.delete",
				scope: "outside",
				tier: "deny",
				clause: "No deletes outside the workspace.",
				ruleId: "no-outside-deletes",
			},
		]);
		expect(answer.tier).toBe("deny");
		expect(answer.why).toBe("No deletes outside the workspace.");
		expect(answer.ruleId).toBe("no-outside-deletes");
		expect(answer.key).toBe("capability:fs.delete:outside:~/x");
	});

	test("loosen an atom with an explicit allow", () => {
		const answer = verdict("rm -rf ~/x", [
			{ effect: "fs.delete", scope: "outside", tier: "allow", clause: "home cleanup", ruleId: "home-cleanup" },
		]);
		expect(answer.tier).toBe("allow");
		expect(answer.why).toContain("fit the workspace policy");
	});

	test("normalizes fs rule paths so a stored absolute path matches a relative command path", () => {
		const answer = verdict("echo x > file.ts", [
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

	test("matches a privileged process rule and leaves an unprivileged one alone", () => {
		const rule = { effect: "process.exec" as const, program: "bun", privileged: true, tier: "deny" as const };
		expect(verdict("sudo bun test", [rule]).tier).toBe("deny");
		expect(verdict("bun test", [rule]).tier).toBe("allow");
	});
});

describe("repository grant selectors", () => {
	test("refuses broad atoms while keeping session keys", () => {
		expect(selectorOf({ kind: "unknown", why: "x" })).toBeUndefined();
		expect(selectorOf({ kind: "net.read" })).toBeUndefined();
		expect(selectorOf({ kind: "net.write" })).toBeUndefined();
		expect(selectorOf({ kind: "net.read", host: "example.test" })).toEqual({
			effect: "net.read",
			host: "example.test",
		});
		expect(selectorOf({ kind: "process.exec", program: "bun", privileged: true })).toEqual({
			effect: "process.exec",
			program: "bun",
			privileged: true,
		});
		const egress = verdict("curl -d x $URL");
		expect(egress.tier).toBe("ask");
		expect(egress.key?.startsWith("capability:net.write:unknown:")).toBe(true);
		expect(egress.selector).toBeUndefined();
		expect(egress.hint).toBeUndefined();
	});

	test("scopes session keys by privileged program and by command digest for sinks", () => {
		const privileged = verdict("sudo -u a bun test");
		expect(privileged.key).toBe("capability:process.exec:bun:privileged");
		expect(privileged.selector).toEqual({ effect: "process.exec", program: "bun", privileged: true });
		expect(verdict("sudo -u b bun test x").key).toBe("capability:process.exec:bun:privileged");
		const sinkA = verdict("rm $A");
		const sinkB = verdict("rm $B");
		expect(sinkA.key?.startsWith("capability:unknown:")).toBe(true);
		expect(sinkA.key).not.toBe(sinkB.key);
		expect(sinkA.selector).toBeUndefined();
		const remoteA = verdict("git push --force origin a");
		const remoteB = verdict("git push --force origin b");
		expect(remoteA.key?.startsWith("capability:git.remote:forced:")).toBe(true);
		expect(remoteA.key).not.toBe(remoteB.key);
	});

	test("sink unknown stays ask with no selector even under a broad unknown rule", () => {
		const sink = verdict("rm $TARGET");
		expect(sink.tier).toBe("ask");
		expect(sink.selector).toBeUndefined();
		const broad = verdict("rm $TARGET", [{ effect: "unknown", tier: "allow", program: "rm", ruleId: "broad" }]);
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

	test("normalizes fs selector paths against the workspace root", () => {
		expect(
			selectorOf({ kind: "fs.write", scope: "workspace", path: "./a/../b.txt" }, { root: "/repo", platform: "linux" }),
		).toEqual({ effect: "fs.write", scope: "workspace", path: "/repo/b.txt" });
	});
});
