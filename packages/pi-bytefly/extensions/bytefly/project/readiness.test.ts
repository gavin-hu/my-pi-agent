/**
 * Project readiness: the session notice is derived and TUI-only, the hidden context lists unmet
 * rows and refreshes when facts change, and the context hook keeps only the newest copy.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { contextDoorOf, doorOf, PROJECT_CONTEXT_TYPE, registerProjectReadiness, summaryNotice } from "./readiness.ts";

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bytefly-readiness-"));
	agentDir = join(dir, "agent");
	mkdirSync(agentDir, { recursive: true });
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
	sent: unknown[];
	ctx: ExtensionContext;
	execCalls(): number;
	emit(event: string, ctx?: unknown, payload?: unknown): Promise<unknown>;
}

function harness(
	options: { mode?: string; settings?: Record<string, unknown>; gitAvailable?: () => boolean } = {},
): Harness {
	const handlers = new Map<string, Handler[]>();
	const sent: unknown[] = [];
	const tools = [{ name: "read" }, { name: "card" }, { name: "team" }];
	let execCalls = 0;
	const pi = {
		on: (name: string, handler: Handler) => {
			const list = handlers.get(name) ?? [];
			list.push(handler);
			handlers.set(name, list);
		},
		sendMessage: (message: unknown) => sent.push(message),
		registerCommand: () => {},
		registerTool: () => {},
		getSettings: () => options.settings ?? {},
		getActiveTools: () => ["read", "card", "team"],
		getAllTools: () => tools,
		exec: async () => {
			execCalls += 1;
			return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		},
	} as unknown as ExtensionAPI;
	registerProjectReadiness(pi, {
		agentDir,
		...(options.gitAvailable === undefined ? {} : { gitAvailable: options.gitAvailable }),
	});
	const ctx = {
		cwd: dir,
		mode: options.mode ?? "tui",
		hasUI: true,
		model: undefined,
		sessionManager: { getSessionId: () => "s-1", getBranch: () => [] },
		ui: { notify: () => {}, confirm: async () => false },
	} as unknown as ExtensionContext;
	return {
		sent,
		ctx,
		execCalls: () => execCalls,
		async emit(event, override, payload) {
			const target = (override ?? ctx) as ExtensionContext;
			let answer: unknown;
			for (const handler of handlers.get(event) ?? [])
				answer = await handler((payload ?? {}) as Record<string, unknown>, target);
			return answer;
		},
	};
}

describe("readiness text", () => {
	test("names an agent door for each action and never names /start", () => {
		expect(doorOf("git-init")).not.toContain("/start");
		expect(doorOf("git-commit")).not.toContain("/start");
		expect(doorOf("git-install")).toContain("install git");
		expect(doorOf("set-check")).not.toContain("/start");
		expect(doorOf("provide-check")).toContain("check command");
		expect(doorOf("provide-check")).not.toContain("/start");
		expect(contextDoorOf("git-init")).toContain("project");
		expect(contextDoorOf("git-install")).toContain("install git");
		expect(contextDoorOf("set-check")).toContain("project");
		expect(contextDoorOf("set-check")).toContain("tool_search");
		expect(contextDoorOf("provide-check")).toContain("command");
		expect(contextDoorOf("provide-check")).toContain("tool_search");
	});

	test("notice keeps three blockers and points at doctor for the full check", () => {
		const notice = summaryNotice({
			facts: {} as never,
			items: [],
			blockers: Array.from({ length: 4 }, (_, index) => ({
				id: "git" as const,
				state: "missing" as const,
				detail: `blocker ${index + 1}`,
				action: "git-init" as const,
			})),
		});
		expect(notice.content).not.toContain("/start");
		expect(notice.content).toContain("/skill:doctor");
		expect(notice.content).toContain("blocker 3");
		expect(notice.content).not.toContain("blocker 4");
	});
});

describe("registerProjectReadiness", () => {
	test("posts one visible notice per TUI start when blockers exist, and sends a hidden context of unmet rows", async () => {
		const fake = harness();
		await fake.emit("session_start");
		expect(fake.sent).toHaveLength(1);
		expect(fake.sent[0]).toMatchObject({
			customType: NOTICE_TYPE,
			display: true,
			details: { title: "Project readiness" },
		});
		const first = (await fake.emit("before_agent_start")) as {
			message: { customType: string; display: boolean; content: string };
		};
		expect(first.message).toMatchObject({ customType: PROJECT_CONTEXT_TYPE, display: false });
		expect(first.message.content).not.toContain("look");
		expect(first.message.content).not.toContain("price");
		expect(await fake.emit("before_agent_start")).toBeUndefined();
	});

	test("names missing git as an install blocker instead of a repo to initialize", async () => {
		const fake = harness({ gitAvailable: () => false });
		await fake.emit("session_start");
		const notice = fake.sent[0] as { content: string };
		expect(notice.content).toContain("git is not installed or not on PATH");
		expect(notice.content).toContain("install git, then restart Pi");
		const context = (await fake.emit("before_agent_start")) as { message: { content: string } };
		expect(context.message.content).toContain("git is not installed or not on PATH");
		expect(context.message.content).toContain("install git");
		expect(context.message.content).not.toContain("git-init");
	});

	test("keeps a missing check out of the visible notice and asks the agent for a command", async () => {
		const fake = harness();
		await fake.emit("session_start");
		const notice = fake.sent[0] as { content: string };
		expect(notice.content).not.toContain("no check command found");
		const context = (await fake.emit("before_agent_start")) as { message: { content: string } };
		expect(context.message.content).toContain("no check command found");
		expect(context.message.content).toContain("ask the user for the check command");
		expect(context.message.content).toContain('project({ action: "verify", command })');
	});

	test("refreshes the hidden context when a fact changes", async () => {
		const fake = harness();
		const first = (await fake.emit("before_agent_start")) as { message: { content: string } };
		expect(first.message.content).toContain("agents");
		writeFileSync(join(dir, "AGENTS.md"), "# instructions\n");
		const second = (await fake.emit("before_agent_start")) as { message: { content: string } };
		expect(second.message.content).not.toContain("no AGENTS.md here");
		expect(second.message.content).not.toBe(first.message.content);
		expect(await fake.emit("before_agent_start")).toBeUndefined();
	});

	test("reads a plain repository without spawning git on each turn", async () => {
		mkdirSync(join(dir, ".git", "refs", "heads"), { recursive: true });
		writeFileSync(join(dir, ".git", "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(join(dir, ".git", "refs", "heads", "main"), "0123456789abcdef0123456789abcdef01234567\n");
		const fake = harness({ gitAvailable: () => true });
		const first = (await fake.emit("before_agent_start")) as { message: { content: string } };
		expect(first.message.content).toContain("no AGENTS.md here");
		expect(first.message.content).not.toContain("not a git repository yet");
		expect(await fake.emit("before_agent_start")).toBeUndefined();
		expect(fake.execCalls()).toBe(0);
		writeFileSync(join(dir, "AGENTS.md"), "# instructions\n");
		const next = (await fake.emit("before_agent_start")) as { message: { content: string } };
		expect(next.message.content).not.toContain("no AGENTS.md here");
		expect(fake.execCalls()).toBe(0);
	});

	test("posts nothing in headless modes", async () => {
		const fake = harness({ mode: "print" });
		await fake.emit("session_start");
		expect(fake.sent).toEqual([]);
	});

	test("context retains only the newest project context message", async () => {
		const fake = harness();
		const retained = (await fake.emit("context", undefined, {
			messages: [
				{ customType: PROJECT_CONTEXT_TYPE, content: "old" },
				{ customType: "other", content: "keep" },
				{ customType: PROJECT_CONTEXT_TYPE, content: "new" },
			],
		})) as { messages: Array<{ content: string }> };
		expect(retained.messages.map((message) => message.content)).toEqual(["keep", "new"]);
	});
});
