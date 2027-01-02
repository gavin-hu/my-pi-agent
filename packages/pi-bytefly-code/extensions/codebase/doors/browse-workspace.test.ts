import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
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

function fakeMount(): HttpMount {
	return {
		base: "/code",
		origin: "http://127.0.0.1:4781",
		port: 4781,
		replaceHandler: () => true,
		release: async () => undefined,
	};
}

function fakePage(root: string, onClose: () => void, mount?: HttpMount): Page {
	return {
		base: "/code",
		port: 4781,
		origin: "http://127.0.0.1:4781",
		...(mount === undefined ? {} : { mount }),
		get root() {
			return root;
		},
		url: "http://127.0.0.1:4781/code",
		reroot() {},
		async close() {
			onClose();
		},
	};
}

async function openedDoor(dir: string, id: string) {
	const dirs = { root: dir };
	const state = host();
	const opened: string[] = [];
	const asks: PageOptions[] = [];
	const mount = fakeMount();
	let created = 0;
	let closes = 0;
	browseDoor(state.pi, {
		readers: async () => ({}),
		open: (url) => opened.push(url),
		createServer: async (options): Promise<PageOutcome> => {
			created += 1;
			asks.push(options);
			return { kind: "served", page: fakePage(dirs.root, () => (closes += 1), options.mountHandle ?? mount) };
		},
	});
	const { ctx } = ctxOf(dir, id);
	await state.fire("session_start", undefined, ctx);
	return { state, ctx, opened, asks, mount, created: () => created, closes: () => closes };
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

	test("a tree page survives /new and a replacement session opens and stops it", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		expect(first.created()).toBe(1);
		expect(first.opened).toHaveLength(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeDefined();

		await first.state.fire("session_shutdown", { reason: "new" }, first.ctx);
		expect(first.closes()).toBe(0);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeDefined();

		const second = await openedDoor(dir, "s2");
		await second.state.run("", second.ctx);
		// The replacement rebuilt the handler over the existing mount, then adopted it.
		expect(second.created()).toBe(1);
		expect(second.asks[0]?.mountHandle).toBe(first.mount);
		expect(second.opened).toEqual(first.opened);
		await second.state.run("status", second.ctx);
		await second.state.run("stop", second.ctx);
		expect(first.closes()).toBe(0);
		expect(second.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
	});

	test("a replacement session removes its old door listener and still reaches the page", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		await first.state.fire("session_shutdown", { reason: "new" }, first.ctx);
		expect(first.closes()).toBe(0);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeDefined();

		const second = await openedDoor(dir, "s2");
		await second.state.run("stop", second.ctx);
		expect(first.closes()).toBe(0);
		expect(second.closes()).toBe(1);
		expect(codeWorkspacePages().get(workspaceRoot(dir))).toBeUndefined();
	});

	test("a replacement session rebuilds the shared tree over its existing mount", async () => {
		const first = await openedDoor(dir, "s1");
		await first.state.run("", first.ctx);
		const oldGeneration = codeWorkspacePages().get(workspaceRoot(dir))?.generation;
		await first.state.fire("session_shutdown", { reason: "reload" }, first.ctx);

		const second = await openedDoor(dir, "s2");
		expect(second.asks).toHaveLength(1);
		const refresh = second.asks[0];
		expect(refresh?.scope).toBe("workspace");
		expect(refresh?.mountHandle).toBe(first.mount);
		expect(refresh?.mount).toBeUndefined();
		const entry = codeWorkspacePages().get(workspaceRoot(dir));
		expect(entry).toBeDefined();
		expect(entry?.generation).not.toBe(oldGeneration);
		await second.state.run("stop", second.ctx);
		expect(first.closes()).toBe(0);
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
