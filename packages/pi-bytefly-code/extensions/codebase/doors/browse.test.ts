import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { Page, PageOutcome, PageReaders } from "../page/types.ts";
import { codeWorkspacePages, workspaceRoot } from "../page/workspace.ts";
import { browseDoor } from "./browse.ts";

type SessionStart = (event: unknown, ctx: ExtensionContext) => unknown;

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

function hostFor() {
	let command: ((args: string, ctx: ExtensionContext) => unknown) | undefined;
	let sessionStart: SessionStart | undefined;
	const worktree: Array<(event: unknown) => void> = [];
	const pi = {
		registerCommand: (_name: string, spec: { handler: (args: string, ctx: ExtensionContext) => unknown }) => {
			command = spec.handler;
		},
		on: (event: string, handler: unknown) => {
			if (event === "session_start") sessionStart = handler as SessionStart;
		},
		events: {
			on: (_channel: string, handler: (event: unknown) => void) => {
				worktree.push(handler);
				return () => undefined;
			},
			emit: () => undefined,
		},
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
	} as unknown as ExtensionAPI;
	return { pi, worktree, run: () => command, start: () => sessionStart };
}

function ctxOf(cwd: string, id: string, notify: string[] = []) {
	const ctx = {
		cwd,
		sessionManager: { getSessionId: () => id },
		ui: { notify: (line: string) => notify.push(line) },
	} as unknown as ExtensionContext;
	return { ctx, notices: notify };
}

function pageFactory() {
	const roots = new Map<string, string>();
	let port = 1;
	const closes: string[] = [];
	return {
		roots,
		closes,
		createServer: async (options: { root: string }): Promise<PageOutcome> => {
			const id = (port += 1);
			const page: Page = {
				base: "/code",
				port: id,
				origin: `http://127.0.0.1:${id}`,
				attach: () => () => {},
				get root() {
					return options.root;
				},
				url: `http://127.0.0.1:${id}/code/browse`,
				close: async () => {
					closes.push(options.root);
				},
			};
			roots.set(options.root, page.root);
			return { kind: "served", page };
		},
	};
}

async function waitFor(until: () => boolean): Promise<void> {
	for (let turn = 0; turn < 100 && !until(); turn += 1) await flush();
}

describe("the browse door following a worktree", () => {
	let dirs: string[] = [];
	let savedRoot: string | undefined;

	beforeEach(() => {
		savedRoot = process.env[ENV_ROOT];
		delete process.env[ENV_ROOT];
		dirs = [0, 1, 2, 3].map(() => realpathSync.native(mkdtempSync(join(tmpdir(), "pi-browse-follow-"))));
		codeWorkspacePages().clear();
	});

	afterEach(() => {
		if (savedRoot === undefined) delete process.env[ENV_ROOT];
		else process.env[ENV_ROOT] = savedRoot;
		codeWorkspacePages().clear();
		for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
	});

	test("a worktree follow opens the next root without touching the old root page", async () => {
		const host = hostFor();
		const { ctx, notices } = ctxOf(dirs[0] ?? "", "s1");
		const opened: string[] = [];
		const factory = pageFactory();
		browseDoor(host.pi, {
			readers: async () => ({}) as PageReaders,
			open: (url) => opened.push(url),
			createServer: factory.createServer,
		});
		await host.start()?.(undefined, ctx);
		const command = host.run();
		if (command === undefined) throw new Error("browse registered no command");
		await command("", ctx);
		expect(opened).toHaveLength(1);
		const oldKey = workspaceRoot(dirs[0] ?? "");
		expect(codeWorkspacePages().get(oldKey)?.runtime?.value.root).toBe(oldKey);

		ctx.cwd = dirs[1] ?? "";
		host.worktree[0]?.({ active: true, path: dirs[1] });
		ctx.cwd = dirs[2] ?? "";
		host.worktree[0]?.({ active: true, path: dirs[2] });
		const nextKey = workspaceRoot(dirs[2] ?? "");
		await waitFor(() => codeWorkspacePages().get(nextKey)?.runtime !== undefined);
		const staleKey = workspaceRoot(dirs[1] ?? "");
		expect(codeWorkspacePages().get(staleKey)).toBeUndefined();
		expect(codeWorkspacePages().get(oldKey)?.runtime?.value.root).toBe(oldKey);
		expect(codeWorkspacePages().get(nextKey)?.runtime?.value.root).toBe(nextKey);
		expect(notices.some((line) => line.includes(`followed to ${nextKey}`))).toBe(true);
		expect(notices.some((line) => line.includes(`followed to ${staleKey}`))).toBe(false);
		expect(opened).toHaveLength(1);
	});

	test("a later session context drives follow and notifications", async () => {
		const host = hostFor();
		const oldNotify: string[] = [];
		const newNotify: string[] = [];
		const first = ctxOf(dirs[0] ?? "", "s1", oldNotify);
		const second = ctxOf(dirs[1] ?? "", "s2", newNotify);
		const opened: string[] = [];
		const factory = pageFactory();
		browseDoor(host.pi, {
			readers: async () => ({}),
			open: (url) => opened.push(url),
			createServer: factory.createServer,
		});
		await host.start()?.(undefined, first.ctx);
		const command = host.run();
		if (command === undefined) throw new Error("browse registered no command");
		await command("", first.ctx);
		expect(opened).toHaveLength(1);
		await host.start()?.(undefined, second.ctx);
		second.ctx.cwd = dirs[2] ?? "";
		host.worktree.at(-1)?.({ active: true, path: dirs[2] });
		const nextKey = workspaceRoot(dirs[2] ?? "");
		await waitFor(() => codeWorkspacePages().get(nextKey)?.runtime !== undefined);
		expect(newNotify.some((line) => line.includes(`followed to ${nextKey}`))).toBe(true);
		expect(oldNotify.some((line) => line.includes("followed to"))).toBe(false);
	});

	test("session A following its worktree leaves session B's root page untouched", async () => {
		const hostA = hostFor();
		const hostB = hostFor();
		const a = ctxOf(dirs[0] ?? "", "sA");
		const b = ctxOf(dirs[1] ?? "", "sB");
		const factory = pageFactory();
		browseDoor(hostA.pi, {
			readers: async () => ({}),
			open: () => undefined,
			createServer: factory.createServer,
		});
		browseDoor(hostB.pi, {
			readers: async () => ({}),
			open: () => undefined,
			createServer: factory.createServer,
		});
		await hostA.start()?.(undefined, a.ctx);
		const commandA = hostA.run();
		if (commandA === undefined) throw new Error("browse registered no command");
		await commandA("", a.ctx);

		await hostB.start()?.(undefined, b.ctx);
		const commandB = hostB.run();
		if (commandB === undefined) throw new Error("browse registered no command");
		await commandB("", b.ctx);
		const keyB = workspaceRoot(dirs[1] ?? "");
		const pageB = codeWorkspacePages().get(keyB)?.runtime?.value.page;

		a.ctx.cwd = dirs[2] ?? "";
		hostA.worktree[0]?.({ active: true, path: dirs[2] });
		const keyA = workspaceRoot(dirs[2] ?? "");
		await waitFor(() => codeWorkspacePages().get(keyA)?.runtime !== undefined);
		expect(codeWorkspacePages().get(keyA)?.runtime?.value.root).toBe(keyA);
		expect(codeWorkspacePages().get(keyB)?.runtime?.value.page).toBe(pageB);
		expect(codeWorkspacePages().get(workspaceRoot(dirs[0] ?? ""))?.runtime?.value.root).toBe(
			workspaceRoot(dirs[0] ?? ""),
		);
	});
});
