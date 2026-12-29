import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { Page, PageOutcome, PageReaders } from "../page/types.ts";
import { browseDoor } from "./browse.ts";

type SessionStart = (event: unknown, ctx: ExtensionContext) => unknown;

/** The pending readers a case resolves by hand, one queue per root. */
function deferredReaders() {
	const waiting = new Map<string, Array<() => void>>();
	const readers = (root: string): Promise<PageReaders> => {
		if (!waiting.has(root)) return Promise.resolve({});
		return new Promise<PageReaders>((resolve) => {
			const list = waiting.get(root) ?? [];
			list.push(() => resolve({}));
			waiting.set(root, list);
		});
	};
	const hold = (root: string): void => {
		waiting.set(root, []);
	};
	const entries = (root: string): Array<() => void> => waiting.get(root) ?? [];
	return { readers, hold, entries };
}

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe("the browse door following a worktree", () => {
	let dirs: string[] = [];
	let savedRoot: string | undefined;

	beforeEach(() => {
		savedRoot = process.env[ENV_ROOT];
		delete process.env[ENV_ROOT];
		dirs = [0, 1, 2].map(() => realpathSync.native(mkdtempSync(join(tmpdir(), "pi-browse-follow-"))));
	});

	afterEach(() => {
		if (savedRoot === undefined) delete process.env[ENV_ROOT];
		else process.env[ENV_ROOT] = savedRoot;
		for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
	});

	test("a stale re-root cannot overwrite a newer root", async () => {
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
			},
			exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
		} as unknown as ExtensionAPI;
		const { readers, hold, entries } = deferredReaders();
		hold(dirs[1] ?? "");
		hold(dirs[2] ?? "");
		const readRoots: string[] = [];
		const reroots: string[] = [];
		const opened: string[] = [];
		const notify: string[] = [];
		const ctx = {
			cwd: dirs[0] ?? "",
			sessionManager: { getSessionId: () => "s1" },
			ui: { notify: (line: string) => notify.push(line) },
		};
		browseDoor(pi, {
			readers: (root) => {
				readRoots.push(root);
				return readers(root);
			},
			open: (url) => opened.push(url),
			createServer: async (options): Promise<PageOutcome> => {
				let root = options.root;
				const page: Page = {
					base: "/code",
					port: 1,
					origin: "http://127.0.0.1:1",
					get root() {
						return root;
					},
					url: "http://127.0.0.1:1/code/browse",
					reroot(next) {
						root = next;
						reroots.push(next);
					},
					close: async () => undefined,
				};
				return { kind: "served", page };
			},
		});

		await sessionStart?.(undefined, ctx as unknown as ExtensionContext);
		if (command === undefined) throw new Error("browse registered no command");
		await command("", ctx as unknown as ExtensionContext);
		expect(opened).toHaveLength(1);
		expect(worktree).toHaveLength(1);

		ctx.cwd = dirs[1] ?? "";
		for (const listener of worktree) listener({ active: true, path: dirs[1] });
		ctx.cwd = dirs[2] ?? "";
		for (const listener of worktree) listener({ active: true, path: dirs[2] });
		for (let turn = 0; turn < 100; turn += 1) {
			if (entries(dirs[1] ?? "").length > 0 && entries(dirs[2] ?? "").length > 0) break;
			await flush();
		}
		expect(readRoots).toEqual(dirs);
		expect(entries(dirs[1] ?? "")).toHaveLength(1);
		expect(entries(dirs[2] ?? "")).toHaveLength(1);

		// The newer follow lands first; the older one must then lose its turn.
		entries(dirs[2] ?? "")[0]?.();
		for (let turn = 0; turn < 100 && !reroots.includes(dirs[2] ?? ""); turn += 1) await flush();
		expect(reroots).toEqual([dirs[2]]);
		entries(dirs[1] ?? "")[0]?.();
		for (let turn = 0; turn < 10; turn += 1) await flush();
		expect(reroots).toEqual([dirs[2]]);
		expect(notify.some((line) => line.includes(`followed to ${dirs[2]}`))).toBe(true);
		expect(notify.some((line) => line.includes(`followed to ${dirs[1]}`))).toBe(false);
	});

	test("a later session context drives follow and notifications", async () => {
		let command: ((args: string, ctx: ExtensionContext) => unknown) | undefined;
		let sessionStart: SessionStart | undefined;
		let worktree: ((event: unknown) => void) | undefined;
		const pi = {
			registerCommand: (_name: string, spec: { handler: (args: string, ctx: ExtensionContext) => unknown }) => {
				command = spec.handler;
			},
			on: (event: string, handler: unknown) => {
				if (event === "session_start") sessionStart = handler as SessionStart;
			},
			events: {
				on: (_channel: string, handler: (event: unknown) => void) => {
					worktree = handler;
					return () => undefined;
				},
			},
			exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
		} as unknown as ExtensionAPI;
		const oldNotify: string[] = [];
		const newNotify: string[] = [];
		const ctx = (cwd: string, notify: string[]) =>
			({
				cwd,
				sessionManager: { getSessionId: () => "s1" },
				ui: { notify: (line: string) => notify.push(line) },
			}) as unknown as ExtensionContext;
		const first = ctx(dirs[0] ?? "", oldNotify);
		const second = ctx(dirs[1] ?? "", newNotify);
		let root = dirs[0] ?? "";
		const reroots: string[] = [];
		const opened: string[] = [];
		browseDoor(pi, {
			readers: async () => ({}),
			open: (url) => opened.push(url),
			createServer: async (): Promise<PageOutcome> => ({
				kind: "served",
				page: {
					base: "/code",
					port: 1,
					origin: "http://127.0.0.1:1",
					get root() {
						return root;
					},
					url: "http://127.0.0.1:1/code/browse",
					reroot(next) {
						root = next;
						reroots.push(next);
					},
					close: async () => undefined,
				},
			}),
		});

		await sessionStart?.(undefined, first);
		if (command === undefined) throw new Error("browse registered no command");
		await command("", first);
		expect(opened).toHaveLength(1);
		await sessionStart?.(undefined, second);
		worktree?.({ active: true, path: dirs[1] });
		for (let turn = 0; turn < 100 && !reroots.includes(dirs[1] ?? ""); turn += 1) await flush();

		expect(reroots).toEqual([dirs[1]]);
		expect(newNotify.some((line) => line.includes(`followed to ${dirs[1]}`))).toBe(true);
		expect(oldNotify.some((line) => line.includes("followed to"))).toBe(false);
	});
});
