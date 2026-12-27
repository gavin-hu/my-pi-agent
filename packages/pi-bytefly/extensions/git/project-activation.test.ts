/**
 * First-write repository activation: a missing git on PATH is named once per root without a confirm
 * or a spawn, while a host with git keeps the existing one-confirm flow.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { WRITE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { registerProjectActivation } from "./index.ts";

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-git-project-activation-"));
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
	if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
	else process.env.PI_WORKTREE_MAIN = previousCheckout;
	rmSync(dir, { recursive: true, force: true });
});

type Handler = (event: Record<string, unknown>, ctx: ExtensionContext) => unknown;

interface Harness {
	ctx: ExtensionContext;
	emit(event: string, payload?: Record<string, unknown>): Promise<void>;
	confirmCalls: () => number;
	notifications: Array<{ message: string; level: string }>;
	execCalls: () => number;
}

function harness(options: { gitAvailable?: () => boolean; confirm?: boolean } = {}): Harness {
	const handlers = new Map<string, Handler[]>();
	const state = { confirm: 0, exec: 0 };
	const notifications: Array<{ message: string; level: string }> = [];
	const pi = {
		on: (name: string, handler: Handler) => {
			const list = handlers.get(name) ?? [];
			list.push(handler);
			handlers.set(name, list);
		},
		exec: async () => {
			state.exec += 1;
			return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		},
	} as unknown as ExtensionAPI;
	registerProjectActivation(pi, options.gitAvailable === undefined ? {} : { gitAvailable: options.gitAvailable });
	const ctx = {
		cwd: dir,
		hasUI: true,
		ui: {
			confirm: async () => {
				state.confirm += 1;
				return options.confirm ?? false;
			},
			notify: (message: string, level: string) => notifications.push({ message, level }),
		},
	} as unknown as ExtensionContext;
	return {
		ctx,
		async emit(event, payload = {}) {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		},
		confirmCalls: () => state.confirm,
		notifications,
		execCalls: () => state.exec,
	};
}

describe("registerProjectActivation", () => {
	test("warns once per root about missing git without confirming or spawning", async () => {
		const fake = harness({ gitAvailable: () => false });
		await fake.emit("session_start");
		await fake.emit("tool_call", { toolName: WRITE_TOOL });
		expect(fake.confirmCalls()).toBe(0);
		expect(fake.execCalls()).toBe(0);
		expect(fake.notifications).toHaveLength(1);
		expect(fake.notifications[0]?.level).toBe("warning");
		expect(fake.notifications[0]?.message).toContain("Git is not installed or not on PATH");
		expect(fake.notifications[0]?.message).toContain("install git, then restart Pi");
		expect(existsSync(join(dir, ".git"))).toBe(false);

		await fake.emit("tool_call", { toolName: WRITE_TOOL });
		expect(fake.notifications).toHaveLength(1);
	});

	test("keeps the one-confirm flow when git is available", async () => {
		const fake = harness({ gitAvailable: () => true, confirm: false });
		await fake.emit("session_start");
		await fake.emit("tool_call", { toolName: WRITE_TOOL });
		expect(fake.confirmCalls()).toBe(1);
		expect(fake.execCalls()).toBe(0);
		expect(fake.notifications).toEqual([]);
	});
});
