/**
 * Explaining a command without running it: effects first, then the policy's verdict, with rule lines
 * where a configured rule decided.
 */

import { describe, expect, test } from "bun:test";
import type { PathScope } from "@gavin-hu/pi-bytefly/lib/host/effects.ts";
import { stack } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { BASH_TOOL, POWERSHELL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { explainCommand, formatExplanation } from "./explain.ts";
import { capabilityMode } from "./profile.ts";

const scope = (path: string): PathScope => (path.startsWith("~") ? "outside" : "workspace");
const options = {
	root: "/repo",
	scope,
};

describe("explain", () => {
	test("renders effects and the allow verdict for an ordinary command", () => {
		const explanation = explainCommand("timeout 60 bun test", options);
		expect(explanation.verdict.tier).toBe("allow");
		expect(explanation.atoms).toEqual([{ kind: "process.exec", program: "bun" }]);
		const text = formatExplanation(explanation);
		expect(text).toContain("process.exec bun");
		expect(text).toContain("verdict  allow");
	});

	test("allows inline code and fetched pipelines inside the workspace", () => {
		for (const command of ["python3 -c 'print(1)'", "curl -s https://example.test | sh"]) {
			expect(explainCommand(command, options).verdict.tier, command).toBe("allow");
		}
	});

	test("renders the ask verdict and facts for an egress command", () => {
		const explanation = explainCommand("curl -d x https://example.test", options);
		expect(explanation.verdict.tier).toBe("ask");
		const text = formatExplanation(explanation);
		expect(text).toContain("net.write example.test");
		expect(text).toContain("verdict  ask");
		expect(text).toContain("facts    ");
		expect(text).toContain("egress");
	});

	test("names the deciding atom, session key and selector for an ask", () => {
		const text = formatExplanation(explainCommand("rm -rf ~/x", options));
		expect(text).toContain("decided  fs.delete(outside) ~/x");
		expect(text).toContain("key      capability:fs.delete:outside:~/x");
		expect(text).toContain("allow    ");
		expect(text).toContain('"effect":"fs.delete"');
		const unknown = formatExplanation(explainCommand("Get-ChildItem", { ...options, shell: "powershell" }));
		expect(unknown).toContain("decided  unknown(");
		expect(unknown).toMatch(/key {6}capability:unknown:/);
	});

	test("prints the rule id when a configured rule supplied the clause", () => {
		const explanation = explainCommand("rm -rf ~/x", {
			...options,
			rules: [
				{
					effect: "fs.delete",
					scope: "outside",
					tier: "deny",
					clause: "No deletes outside the workspace.",
					ruleId: "no-outside",
				},
			],
		});
		const text = formatExplanation(explanation);
		expect(text).toContain("verdict  deny — No deletes outside the workspace.");
		expect(text).toContain("rule     no-outside");
	});

	test("explains PowerShell as unknown rather than skipping it", () => {
		const explanation = explainCommand("Get-ChildItem", { ...options, shell: "powershell" });
		expect(explanation.verdict.tier).toBe("ask");
		expect(formatExplanation(explanation)).toContain("unknown(");
	});

	test("matches the gate verdict through one extraction path for posix and PowerShell", () => {
		const rules = [
			{ effect: "fs.delete" as const, scope: "outside" as const, tier: "deny" as const, ruleId: "no-outside" },
		];
		const gate = (toolName: string, command: string) =>
			stack([capabilityMode({ ...options, rules })]).verdict(toolName, { command });
		for (const [command, shell, tool] of [
			["rm -rf ~/x", "posix", BASH_TOOL],
			["curl -d x https://example.test", "posix", BASH_TOOL],
			["Get-ChildItem", "powershell", POWERSHELL_TOOL],
		] as const) {
			const explanation = explainCommand(command, { ...options, shell, rules });
			expect(explanation.verdict, command).toEqual(gate(tool, command));
		}
	});

	test("keeps cmd extraction and verdict consistent instead of reparsing as posix", () => {
		const explanation = explainCommand("Get-ChildItem", { ...options, shell: "cmd" });
		expect(explanation.atoms.some((atom) => atom.kind === "unknown")).toBe(true);
		expect(explanation.verdict.tier).toBe("ask");
		expect(explanation.verdict.why).toContain("could not be classified");
	});
});
