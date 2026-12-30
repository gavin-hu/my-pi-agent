/**
 * The capability brief's own invariants: the contract is a short index naming the policy door and
 * the escape hatches, the environment line names what a tool may assume before a gate, and the
 * assembled model and status faces carry only the current facts.
 */

import { describe, expect, test } from "bun:test";
import { contractText, environmentLine, modelBrief, statusBrief } from "./brief.ts";

describe("the environment line", () => {
	test("names the non-git directory as still open to plan and todo", () => {
		const line = environmentLine({ kind: "none" });
		expect(line.startsWith("env      ")).toBe(true);
		expect(line).toContain("plan and todo");
		expect(line).toContain("round");
		expect(line).not.toContain("team");
	});

	test("names the commit an unborn repository owes before worktree or landing", () => {
		expect(environmentLine({ kind: "unborn" })).toContain("commit");
	});

	test("names a missing git and the install door", () => {
		const line = environmentLine({ kind: "no-git" });
		expect(line).toContain("git is not on PATH");
		expect(line).toContain("install git");
	});

	test("tells a linked worktree from the main checkout", () => {
		expect(environmentLine({ kind: "repo" })).toContain("main checkout");
		expect(environmentLine({ kind: "repo", inWorktree: true })).toContain("worktree");
		expect(environmentLine({ kind: "repo", inWorktree: true })).not.toContain("main checkout");
	});
});

describe("the contract", () => {
	const text = contractText();
	const lines = text.split("\n");

	test("opens with the one rule, and stays an index", () => {
		expect(lines[0]).toBe("Capabilities: use a tool before a shell command.");
		expect(lines[1]).toBe("");
		expect(text.length).toBeLessThanOrEqual(1_100);
	});

	test("is the header, the policy row and the door — and nothing else", () => {
		expect(lines.length).toBe(4);
		for (const label of ["policy", "escape"]) {
			expect(lines.filter((line) => line.startsWith(label)).length).toBe(1);
		}
	});

	test("names no tool, because the harness prints the session's own tool block", () => {
		expect(lines.some((line) => line.startsWith("tools"))).toBe(false);
	});

	test("names the profile and explain doors", () => {
		expect(text.includes("/capability profile")).toBe(true);
		expect(text.includes("/capability explain")).toBe(true);
	});

	test("leaves install and missing-program guidance to tool-guide", () => {
		expect(lines.some((line) => line.startsWith("missing"))).toBe(false);
	});
});

describe("the assembled brief", () => {
	const facts = {
		profile: "strict" as const,
		environment: "env      repository · main checkout",
		sandbox: "seccomp",
	};

	test("model brief carries the contract, environment, policy and sandbox", () => {
		const text = modelBrief(facts);
		expect(text).toContain(contractText());
		expect(text).toContain("env      repository · main checkout");
		expect(text).toContain("policy   strict");
		expect(text).toContain("sandbox  seccomp");
		expect(text).not.toContain("snippets");
	});

	test("status brief names the profile and hides the contract when off", () => {
		const open = statusBrief({ ...facts, profile: "workspace" });
		expect(open).toContain("profile workspace");
		expect(open).toContain("policy   workspace");
		expect(open).toContain(contractText());
		expect(open).not.toContain("snippets");
		const off = statusBrief({ ...facts, profile: "off", sandbox: undefined });
		expect(off).toContain("profile off");
		expect(off).toContain("sandbox  none");
		expect(off).not.toContain("Capabilities:");
	});

	test("status brief lists rejected config entries and the model brief stays quiet", () => {
		const rejected = ['user rules[0]: tier "nope" is not allow, ask or deny'];
		expect(statusBrief({ ...facts, rejected })).toContain('ignored  user rules[0]: tier "nope"');
		expect(modelBrief({ ...facts, rejected })).not.toContain("ignored");
	});

	test("status brief names an ignored untrusted project config and the model brief stays quiet", () => {
		expect(statusBrief({ ...facts, projectIgnored: true })).toContain("project  untrusted — .pi/bytefly.json ignored");
		expect(modelBrief({ ...facts, projectIgnored: true })).not.toContain(".pi/bytefly.json");
	});
});
