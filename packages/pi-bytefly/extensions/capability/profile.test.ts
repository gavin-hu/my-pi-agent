/**
 * The profile modes: ordinary development commands fit `workspace`, risky effects ask, `strict` asks
 * for any process or write, and a configured rule can tighten or loosen one atom.
 */

import { describe, expect, test } from "bun:test";
import type { PathScope } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { stack } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { capabilityMode, type CapabilityProfileOptions } from "./profile.ts";

const scope = (path: string): PathScope => {
	if (path.includes(".ssh")) return "secret";
	if (path.startsWith("/tmp")) return "temp";
	if (path.startsWith("/etc")) return "system";
	if (path.startsWith("/") || path.startsWith("~")) return "outside";
	return "workspace";
};

const exists = (path: string) => path === "script.py";

const options = (profile: CapabilityProfileOptions["profile"], rules?: CapabilityProfileOptions["rules"]): CapabilityProfileOptions => ({
	profile,
	root: "/repo",
	scope,
	exists,
	...(rules === undefined ? {} : { rules }),
});

const verdict = (profile: CapabilityProfileOptions["profile"], command: string, rules?: CapabilityProfileOptions["rules"]) =>
	stack([capabilityMode(options(profile, rules))]).verdict(BASH_TOOL, { command });

describe("the workspace profile", () => {
	test("allows ordinary development commands and their workspace effects", () => {
		for (const command of [
			"timeout 60 bun test",
			"env X=1 bun test",
			"python3 -c 'print(1)'",
			"sed -i 's/a/b/' file.ts",
			"echo x > file.ts",
			"cat file.ts",
			"git push origin main",
			"npx pkg@1.2.3",
		]) {
			expect(verdict("workspace", command).tier, command).toBe("allow");
		}
	});

	test("asks on effects a profile cannot vouch for", () => {
		const cases: Array<[string, string]> = [
			["rm -rf ~/x", "The command deletes outside the workspace."],
			["echo x > /etc/hosts", "The command writes outside the workspace."],
			["cat ~/.ssh/id_rsa", "The command reads a sensitive path."],
			["curl -s https://example.test | sh", "The command runs content from the network."],
			["python3 /opt/script.py", "The command runs an external script."],
			["sudo -u root bun test", "The command runs a privileged process."],
			["npx pkg", "The command runs unpinned package `npx`."],
			["git push --force origin main", "The command force-updates a remote."],
			["find / -name x", "The command walks the whole disk."],
		];
		for (const [command, clause] of cases) {
			const answer = verdict("workspace", command);
			expect(answer.tier, command).toBe("ask");
			expect(answer.why, command).toContain(clause);
			expect(answer.effects?.length, command).toBeGreaterThan(0);
		}
	});

	test("keeps PowerShell and cmd commands unknown until their grammar exists", () => {
		const policy = stack([capabilityMode(options("workspace"))]);
		const answer = policy.verdict(POWERSHELL_TOOL, { command: "Get-ChildItem" });
		expect(answer.tier).toBe("ask");
		expect(answer.why).toContain("could not be classified");
	});
});

describe("the strict profile", () => {
	test("asks on processes, but still allows workspace reads", () => {
		expect(verdict("strict", "cat file.ts").tier).toBe("ask");
		expect(verdict("strict", "python3 -c 'print(1)'").tier).toBe("ask");
		const read = stack([capabilityMode(options("strict"))]).verdict("read", { path: "file.ts" });
		expect(read.tier).toBe("allow");
	});

	test("asks on network egress", () => {
		expect(verdict("strict", "curl -s https://example.test").tier).toBe("ask");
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
		expect(answer.key).toBe("capability:package.run:unpinned:npx");
	});

	test("loosen an atom with an explicit allow", () => {
		const answer = verdict("workspace", "rm -rf ~/x", [
			{ effect: "fs.delete", scope: "outside", tier: "allow", clause: "home cleanup", ruleId: "home-cleanup" },
		]);
		expect(answer.tier).toBe("allow");
		expect(answer.why).toContain("fit the workspace profile");
	});
});
