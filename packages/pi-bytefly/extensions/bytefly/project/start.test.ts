/**
 * Project Start: the session notice is derived and TUI-only, the context is hidden and repeated
 * only once per session, `/start` is read-only and `/start verify` confirms before writing.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { checklistText, doorOf, PROJECT_CONTEXT_TYPE, registerProjectStart } from "./start.ts";

let dir = "";
let agentDir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "bytefly-start-"));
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
	notices: string[];
	ctx: ExtensionContext;
	commands: Map<string, (args: string, ctx: ExtensionContext) => Promise<void> | void>;
	emit(event: string, ctx?: unknown): Promise<unknown>;
}

function harness(
	options: { confirm?: boolean; hasUI?: boolean; mode?: string; settings?: Record<string, unknown> } = {},
): Harness {
	const handlers = new Map<string, Handler[]>();
	const sent: unknown[] = [];
	const notices: string[] = [];
	const commands = new Map<string, (args: string, ctx: ExtensionContext) => Promise<void> | void>();
	const tools = [{ name: "read" }, { name: "card" }, { name: "team" }];
	const pi = {
		on: (name: string, handler: Handler) => {
			const list = handlers.get(name) ?? [];
			list.push(handler);
			handlers.set(name, list);
		},
		sendMessage: (message: unknown) => sent.push(message),
		registerCommand: (
			name: string,
			command: { handler: (args: string, ctx: ExtensionContext) => Promise<void> | void },
		) => {
			commands.set(name, command.handler);
		},
		getSettings: () => options.settings ?? {},
		getActiveTools: () => ["read", "card", "team"],
		getAllTools: () => tools,
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
	} as unknown as ExtensionAPI;
	registerProjectStart(pi, { agentDir });
	const ctx = {
		cwd: dir,
		mode: options.mode ?? "tui",
		hasUI: options.hasUI ?? true,
		model: undefined,
		sessionManager: { getSessionId: () => "s-1", getBranch: () => [] },
		ui: {
			notify: (text: string) => notices.push(text),
			confirm: async () => options.confirm ?? true,
		},
	} as unknown as ExtensionContext;
	return {
		sent,
		notices,
		ctx,
		commands,
		async emit(event, override) {
			const target = (override ?? ctx) as ExtensionContext;
			let answer: unknown;
			for (const handler of handlers.get(event) ?? []) answer = await handler({}, target);
			return answer;
		},
	};
}

describe("project start text", () => {
	test("names the door for each action and renders the checklist", () => {
		expect(doorOf("git-init")).toContain("/start git");
		expect(checklistText({ facts: {} as never, items: [], blockers: [] }, dir)).toContain("nothing written by /start");
	});
});

describe("registerProjectStart", () => {
	test("posts one visible notice per TUI start when blockers exist, and sends the hidden context once", async () => {
		const fake = harness();
		await fake.emit("session_start");
		expect(fake.sent).toHaveLength(1);
		expect(fake.sent[0]).toMatchObject({
			customType: NOTICE_TYPE,
			display: true,
			details: { title: "Project start" },
		});
		const first = (await fake.emit("before_agent_start")) as { message: { customType: string; display: boolean } };
		expect(first.message).toMatchObject({ customType: PROJECT_CONTEXT_TYPE, display: false });
		expect(await fake.emit("before_agent_start")).toBeUndefined();
	});

	test("posts nothing in headless modes", async () => {
		const fake = harness({ mode: "print" });
		await fake.emit("session_start");
		expect(fake.sent).toEqual([]);
	});

	test("/start prints the checklist and writes nothing", async () => {
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const fake = harness();
		const command = fake.commands.get("start");
		if (command === undefined) throw new Error("no /start command");
		await command("", fake.ctx);
		expect(fake.notices.at(-1)).toContain("Project start —");
		expect(fake.notices.at(-1)).toContain("nothing written by /start");
		expect(existsSync(join(dir, ".pi", "bytefly.json"))).toBe(false);
	});

	test("/start verify writes team.land.gate after confirmation", async () => {
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const fake = harness({ confirm: true });
		const command = fake.commands.get("start");
		if (command === undefined) throw new Error("no /start command");
		await command("verify", fake.ctx);
		const target = join(dir, ".pi", "bytefly.json");
		expect(existsSync(target)).toBe(true);
		expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ team: { land: { gate: "bun run check" } } });
	});

	test("/start verify declines without writing and headless prints only", async () => {
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		const declined = harness({ confirm: false });
		const command = declined.commands.get("start");
		if (command === undefined) throw new Error("no /start command");
		await command("verify", declined.ctx);
		expect(existsSync(join(dir, ".pi", "bytefly.json"))).toBe(false);

		const headless = harness({ hasUI: false, mode: "print" });
		const headlessCommand = headless.commands.get("start");
		await headlessCommand?.("verify", headless.ctx);
		expect(existsSync(join(dir, ".pi", "bytefly.json"))).toBe(false);
		expect(headless.notices.at(-1)).toContain("Run /start verify");
	});
});
