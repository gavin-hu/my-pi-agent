import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { Page, PageOptions, PageOutcome } from "../page/types.ts";
import { codeWorkspacePages, workspaceRoot } from "../page/workspace.ts";
import { browseDoor } from "./browse.ts";

type Handler = (event: unknown, ctx: ExtensionContext) => unknown;

function host() {
	const handlers = new Map<string, Handler[]>();
	let command: ((args: string, ctx: ExtensionContext) => unknown) | undefined;
	const events = {
		on: () => () => undefined,
		emit: () => undefined,
	};
	const pi = {
		registerCommand: (_name: string, spec: { handler: (args: string, ctx: ExtensionContext) => unknown }) => {
			command = spec.handler;
		},
		on: (event: string, handler: Handler) => {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		events,
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
	} as unknown as ExtensionAPI;
	return {
		pi,
		run: (args: string, ctx: ExtensionContext) => command?.(args, ctx),
		async fire(event: string, payload: unknown, ctx: ExtensionContext): Promise<void> {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		},
	};
}

function ctxOf(cwd: string, id: string) {
	const notices: string[] = [];
	const ctx = {
		cwd,
		sessionManager: { getSessionId: () => id },
		ui: { notify: (line: string) => notices.push(line) },
	} as unknown as ExtensionContext;
	return { ctx, notices };
}

function fakePage(root: string, onClose: () => void): Page {
	return {
		base: "/code",
		port: 4781,
		origin: "http://127.0.0.1:4781",
		attach: () => () => {},
		get root() {
			return root;
		},
		url: "http://127.0.0.1:4781/code",
		async close() {
			onClose();
		},
	};
}

async function openedDoor(dir: string, id: string) {
	const state = host();
	const opened: string[] = [];
	const asks: PageOptions[] = [];
	let created = 0;
	let closes = 0;
	browseDoor(state.pi, {
		readers: async () => ({}),
		open: (url) => opened.push(url),
		createServer: async (options): Promise<PageOutcome> => {
			created += 1;
			asks.push(options);
			return { kind: "served", page: fakePage(options.root, () => (closes += 1)) };
		},
	});
	const { ctx, notices } = ctxOf(dir, id);
	await state.fire("session_start", undefined, ctx);
	return { state, ctx, notices, opened, asks, created: () => created, closes: () => closes };
}

describe("the browse door's workspace lifetime", () => {
	let dir = "";
	let savedRoot: string | undefined;

	beforeEach(() => {
		savedRoot = process.env[ENV_ROOT];
		delete process.env[ENV_ROOT];
		dir = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-browse-workspace-")));
		codeWorkspacePages().clear();
	});

	afterEach(() => {
		if (savedRoot === undefined) delete process.env[ENV_ROOT];
		else process.env[ENV_ROOT] = savedRoot;
		codeWorkspacePages().clear();
		rmSync(dir, { recursive: true, force: true });
	});

	test("a disabled serve refuses before the workspace registry or browser is touched", async () => {
		const saved = process.env.PI_DISABLED_EXTENSIONS;
		process.env.PI_DISABLED_EXTENSIONS = "serve";
		try {
			const door = await openedDoor(dir, "s1");
			await door.state.run("/browse", door.ctx);
			expect(door.created()).toBe(0);
			expect(door.opened).toHaveLength(0);
			expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
			expect(door.notices.some((line) => line.includes("serve extension is not loaded"))).toBe(true);
		} finally {
			if (saved === undefined) delete process.env.PI_DISABLED_EXTENSIONS;
			else process.env.PI_DISABLED_EXTENSIONS = saved;
		}
	});

	test("a replacement session resumes the descriptor on the same root and stops it", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		expect(first.created()).toBe(1);
		expect(first.opened).toHaveLength(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))?.runtime).toBeDefined();

		await first.state.fire("session_shutdown", { reason: "new" }, first.ctx);
		expect(first.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))?.runtime).toBeUndefined();

		const second = await openedDoor(dir, "s2");
		expect(second.created()).toBe(1);
		expect(second.asks[0]).toMatchObject({ scope: "workspace", root: workspaceRoot(dir) });
		await second.state.run("", second.ctx);
		expect(second.created()).toBe(1);
		expect(second.opened).toEqual(first.opened);
		await second.state.run("status", second.ctx);
		await second.state.run("stop", second.ctx);
		expect(first.closes()).toBe(1);
		expect(second.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
	});

	test("a replacement session removes its old door listener and still reaches the page", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		await first.state.fire("session_shutdown", { reason: "new" }, first.ctx);
		expect(first.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeDefined();

		const second = await openedDoor(dir, "s2");
		await second.state.run("stop", second.ctx);
		expect(first.closes()).toBe(1);
		expect(second.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
	});

	test("a replacement module epoch keeps the descriptor generation and installs its own runtime", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		const old = codeWorkspacePages().get(workspaceRoot(dir));
		const oldEpoch = old?.runtime?.epoch;
		expect(old?.runtime).toBeDefined();
		await first.state.fire("session_shutdown", { reason: "reload" }, first.ctx);

		const second = await openedDoor(dir, "s2");
		expect(second.asks).toHaveLength(1);
		const refresh = second.asks[0];
		expect(refresh?.scope).toBe("workspace");
		expect(refresh?.root).toBe(workspaceRoot(dir));
		expect(refresh?.mount).toBeDefined();
		const entry = codeWorkspacePages().get(workspaceRoot(dir));
		expect(entry).toBeDefined();
		expect(entry?.generation).toBe(old?.generation);
		expect(entry?.runtime?.epoch).not.toBe(oldEpoch);
		await second.state.run("stop", second.ctx);
		expect(first.closes()).toBe(1);
		expect(second.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
	});

	test("a quit closes the tree page and removes its shared entry", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		await first.state.fire("session_shutdown", { reason: "quit" }, first.ctx);
		expect(first.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
	});
});
