/**
 * First-write repository activation: a missing git on PATH is named once per root without a confirm
 * or a spawn, while a host with git keeps the existing one-confirm flow.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

interface ExecAnswer {
	stdout?: string;
	stderr?: string;
	code?: number;
}

function harness(
	options: {
		gitAvailable?: () => boolean;
		confirm?: boolean;
		exec?: (args: string[]) => ExecAnswer;
	} = {},
): Harness {
	const handlers = new Map<string, Handler[]>();
	const state = { confirm: 0, exec: 0 };
	const notifications: Array<{ message: string; level: string }> = [];
	const pi = {
		on: (name: string, handler: Handler) => {
			const list = handlers.get(name) ?? [];
			list.push(handler);
			handlers.set(name, list);
		},
		exec: async (_command: string, args: string[]) => {
			state.exec += 1;
			const answer = options.exec?.(args) ?? {};
			return {
				stdout: answer.stdout ?? "",
				stderr: answer.stderr ?? "",
				code: answer.code ?? 1,
				killed: false,
				truncated: false,
			};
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

function repoExec(calls: string[][], committed: boolean) {
	return (args: string[]): ExecAnswer => {
		calls.push(args);
		const joined = args.join(" ");
		const ok = (stdout = "") => ({ stdout, code: 0 });
		if (joined === "rev-parse --show-toplevel") return ok(`${dir}\n`);
		if (joined === "rev-parse --abbrev-ref HEAD") return ok("main\n");
		if (joined === "rev-parse --absolute-git-dir") return ok(`${join(dir, ".git")}\n`);
		if (joined === "rev-parse --path-format=absolute --git-common-dir") return ok(`${join(dir, ".git")}\n`);
		if (joined === "rev-parse --git-path info/exclude") return ok(`${join(dir, ".git", "info", "exclude")}\n`);
		if (joined === "rev-parse --verify --quiet HEAD") return committed ? ok("abc\n") : { stderr: "no head", code: 1 };
		if (joined === "commit --allow-empty -m chore: initialize repository") return ok();
		return { stderr: "fatal", code: 1 };
	};
}

describe("registerProjectActivation in an existing repository", () => {
	test("offers a baseline commit once on the first write in an unborn repository", async () => {
		mkdirSync(join(dir, ".git"), { recursive: true });
		const calls: string[][] = [];
		const fake = harness({
			gitAvailable: () => true,
			confirm: true,
			exec: repoExec(calls, false),
		});
		await fake.emit("session_start");
		await fake.emit("tool_call", { toolName: WRITE_TOOL });
		expect(fake.confirmCalls()).toBe(1);
		expect(calls.map((args) => args[0])).toContain("commit");
		expect(calls.some((args) => args[0] === "init")).toBe(false);
		expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8")).toContain(".pi/");
		expect(fake.notifications).toMatchObject([{ level: "info", message: "Created the baseline commit" }]);

		await fake.emit("tool_call", { toolName: WRITE_TOOL });
		expect(fake.confirmCalls()).toBe(1);
	});

	test("does not ask or commit in a repository that already has a commit", async () => {
		mkdirSync(join(dir, ".git"), { recursive: true });
		const calls: string[][] = [];
		const fake = harness({
			gitAvailable: () => true,
			confirm: true,
			exec: repoExec(calls, true),
		});
		await fake.emit("session_start");
		await fake.emit("tool_call", { toolName: WRITE_TOOL });
		expect(fake.confirmCalls()).toBe(0);
		expect(calls.map((args) => args[0])).not.toContain("commit");
		expect(fake.notifications).toEqual([]);
	});
});
