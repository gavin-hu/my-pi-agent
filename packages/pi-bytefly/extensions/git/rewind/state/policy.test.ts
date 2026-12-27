import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { buildPolicyTable } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { DEFAULT_CONFIG } from "../config/config.ts";
import { createSnapshotPolicy } from "./policy.ts";

const table = buildPolicyTable([
	{
		effects: {
			card: {
				class: "record",
				byAction: (raw) => {
					const action = (raw as { action?: unknown } | undefined)?.action;
					return action === "list" || action === "show" ? "none" : "record";
				},
			},
			team: {
				class: "record",
				byAction: (raw) => {
					const action = (raw as { action?: unknown } | undefined)?.action;
					return action === "read" || action === "status" ? "none" : "record";
				},
			},
			send_wechat: { class: "remote" },
		},
	},
]);

const tools = [
	{ name: "read", parameters: { properties: { path: { type: "string" } } } },
	{ name: "write", parameters: { properties: { path: { type: "string" } } } },
	{ name: "bash", parameters: { properties: { command: { type: "string" } } } },
	{ name: "git", parameters: { properties: { action: { type: "string" } } } },
	{ name: "memory", parameters: { properties: { action: { type: "string" } } } },
	{ name: "plan", parameters: { properties: {} } },
	{ name: "open_path", parameters: { properties: { path: { type: "string" } } } },
	{ name: "send_wechat", parameters: { properties: { text: { type: "string" } } } },
	{ name: "card", parameters: { properties: { action: { type: "string" } } } },
	{ name: "team", parameters: { properties: { action: { type: "string" } } } },
	{
		name: "mcp_reader",
		annotations: { readOnlyHint: true },
		parameters: { properties: { query: { type: "string" } } },
	},
	{
		name: "mcp_path_reader",
		annotations: { readOnlyHint: true },
		parameters: { properties: { path: { type: "string" } } },
	},
	{
		name: "mcp_writer",
		annotations: { readOnlyHint: false },
		parameters: { properties: { query: { type: "string" } } },
	},
];

const pi = { getAllTools: () => tools } as unknown as ExtensionAPI;

function policyWith(overrides: Partial<typeof DEFAULT_CONFIG> = {}) {
	return createSnapshotPolicy(pi, { ...DEFAULT_CONFIG, ...overrides }, table);
}

describe("rewind snapshot policy", () => {
	test("never snapshots none-class readers and trackers", () => {
		const policy = policyWith();
		for (const name of ["read", "todo", "goal", "question"]) {
			expect(policy.shouldSnapshot(name, {}), name).toBe(false);
		}
	});

	test("distinguishes git reads from git write verbs", () => {
		const policy = policyWith();
		for (const action of ["status", "diff", "log", "show"]) {
			expect(policy.shouldSnapshot("git", { action }), action).toBe(false);
		}
		for (const action of ["restore", "switch", "commit", "branch", "fetch", "push"]) {
			expect(policy.shouldSnapshot("git", { action }), action).toBe(true);
		}
	});

	test("snapshots tree/process/record calls and skips session/remote calls", () => {
		const policy = policyWith();
		for (const name of ["write", "edit", "bash", "worktree", "subagent"]) {
			expect(policy.shouldSnapshot(name, {}), name).toBe(true);
		}
		for (const name of ["memory", "plan", "open_path", "send_wechat"]) {
			expect(policy.shouldSnapshot(name, {}), name).toBe(false);
		}
		expect(policy.shouldSnapshot("card", { action: "list" })).toBe(false);
		expect(policy.shouldSnapshot("card", { action: "add" })).toBe(true);
		expect(policy.shouldSnapshot("team", { action: "read" })).toBe(false);
		expect(policy.shouldSnapshot("team", { action: "send" })).toBe(true);
	});

	test("uses readOnlyHint beside a path-free schema for unknown tools", () => {
		const policy = policyWith();
		expect(policy.shouldSnapshot("mcp_reader", {})).toBe(false);
		expect(policy.shouldSnapshot("mcp_path_reader", {})).toBe(true);
		expect(policy.shouldSnapshot("mcp_writer", {})).toBe(true);
		expect(policy.shouldSnapshot("never_registered", {})).toBe(true);
	});

	test("watch forces a read and ignore wins over both", () => {
		expect(policyWith({ watch: ["read"] }).shouldSnapshot("read", {})).toBe(true);
		expect(policyWith({ ignore: ["git"] }).shouldSnapshot("git", { action: "restore" })).toBe(false);
		expect(policyWith({ watch: ["git"], ignore: ["git"] }).shouldSnapshot("git", { action: "status" })).toBe(
			false,
		);
	});
});
