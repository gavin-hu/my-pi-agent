import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { MountSpec } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import { createStore } from "../card/door.ts";
import { createPointer, readPointer } from "../card/page-pointer.ts";
import type { BoardSession } from "../card/session.ts";
import type { BoardDeferred } from "../deferred.ts";
import { createBoardPage } from "./lifecycle.ts";
import type { BoardPageDeps } from "./types.ts";
import { boardWorkspacePages } from "./workspace.ts";

interface Harness {
	ctx: ExtensionContext;
	runtime: BoardSession;
	deps: BoardPageDeps;
	notices: Array<{ line: string; tone?: string }>;
	urls: string[];
	mounts: MountSpec[];
	released: () => number;
}

function harness(dir: string, sessionId: string): Harness {
	const store = createStore(dir, { root: dir, key: "test-repo" });
	const notices: Array<{ line: string; tone?: string }> = [];
	const urls: string[] = [];
	const mounts: MountSpec[] = [];
	let releases = 0;
	const deferred = {
		seatLease: {
			get: async () => ({
				readSeat: async () => undefined,
				seatPlaceOf: () => "none" as const,
			}),
		},
		teammate: {
			get: async () => ({ namedRows: (rows: readonly unknown[]) => rows }),
		},
	} as unknown as BoardDeferred;
	const ctx = {
		cwd: dir,
		sessionManager: { getSessionId: () => sessionId },
		ui: {
			notify: (line: string, tone?: string) => {
				notices.push({ line, ...(tone === undefined ? {} : { tone }) });
			},
		},
	} as unknown as ExtensionContext;
	const runtime = {
		store: async () => store,
		who: async () => ({ id: "member-1", name: "member" }),
		now: () => 10,
		busDir: async () => dir,
		host: async () => undefined,
		planDir: async () => join(dir, "plans"),
	} as unknown as BoardSession;
	const deps: BoardPageDeps = {
		defer: deferred,
		mount: async (spec) => {
			mounts.push(spec);
			const port = 4801;
			return {
				kind: "mounted",
				mount: {
					base: spec.prefix,
					origin: `http://127.0.0.1:${port}`,
					port,
					attach: () => () => {},
					release: async () => {
						releases += 1;
					},
				},
			};
		},
		session: () => sessionId,
		open: (url) => urls.push(url),
		probe: async () => ({ ok: false }),
	};
	return { ctx, runtime, deps, notices, urls, mounts, released: () => releases };
}

describe("the board page's workspace lifetime", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-board-workspace-"));
		boardWorkspacePages().clear();
	});

	afterEach(() => {
		boardWorkspacePages().clear();
		rmSync(dir, { recursive: true, force: true });
	});

	test("a replacement session resumes the descriptor on the same port and token", async () => {
		const first = harness(dir, "s1");
		const pageFirst = createBoardPage(first.runtime, first.deps);
		const started = await pageFirst.start(first.ctx);
		expect(started.kind).toBe("served");
		expect(first.mounts).toHaveLength(1);
		expect(first.mounts[0]?.scope).toBe("workspace");
		expect(first.mounts[0]?.workspace).toBe(dir);
		expect(existsSync(join(dir, "page.json"))).toBe(true);
		const pointer = await readPointer(dir);
		const url = started.kind === "failed" ? "" : started.url;
		expect(url).toContain("viewer=member-1");

		await pageFirst.closeAll(first.ctx, "new");
		expect(first.released()).toBe(1);
		expect(existsSync(join(dir, "page.json"))).toBe(true);
		const suspended = boardWorkspacePages().get(dir);
		expect(suspended?.runtime).toBeUndefined();
		expect(suspended?.descriptor.token).toBe(pointer?.token);

		const second = harness(dir, "s2");
		const pageSecond = createBoardPage(second.runtime, second.deps);
		await pageSecond.resume(second.ctx);
		expect(second.mounts).toHaveLength(1);
		const entry = boardWorkspacePages().get(dir);
		expect(entry?.runtime?.value.port).toBe(4801);
		expect(entry?.runtime?.value.token).toBe(pointer?.token);
		const attached = await pageSecond.start(second.ctx);
		expect(attached.kind).toBe("attached");
		expect(second.mounts).toHaveLength(1);
		const status = await pageSecond.status(second.ctx);
		expect(status).toMatchObject({ running: true, port: 4801 });
		expect(await readPointer(dir)).toMatchObject({ port: 4801, token: pointer?.token });

		if (entry !== undefined) boardWorkspacePages().notify(entry, "after resume", "info");
		expect(second.notices.some((notice) => notice.line === "after resume")).toBe(true);
		expect(first.notices.some((notice) => notice.line === "after resume")).toBe(false);

		await expect(pageSecond.stop(second.ctx)).resolves.toBe(true);
		expect(second.released()).toBe(1);
		expect(existsSync(join(dir, "page.json"))).toBe(false);
		expect(boardWorkspacePages().get(dir)).toBeUndefined();
	});

	test("a disabled serve refuses before the page registry or pointer is touched", async () => {
		const saved = process.env.PI_DISABLED_EXTENSIONS;
		process.env.PI_DISABLED_EXTENSIONS = "serve";
		try {
			const host = harness(dir, "s1");
			const page = createBoardPage(host.runtime, host.deps);
			const started = await page.start(host.ctx);
			expect(started.kind).toBe("failed");
			if (started.kind === "failed") expect(started.reason).toContain("serve extension is not loaded");
			expect(host.notices.some((notice) => notice.line.includes("serve extension is not loaded"))).toBe(true);
			expect(host.mounts).toHaveLength(0);
			expect(boardWorkspacePages().get(dir)).toBeUndefined();
			expect(existsSync(join(dir, "page.json"))).toBe(false);
		} finally {
			if (saved === undefined) delete process.env.PI_DISABLED_EXTENSIONS;
			else process.env.PI_DISABLED_EXTENSIONS = saved;
		}
	});

	test("a quit closes the page and clears its note", async () => {
		const host = harness(dir, "s1");
		const page = createBoardPage(host.runtime, host.deps);
		const started = await page.start(host.ctx);
		expect(started.kind).toBe("served");
		await page.closeAll(host.ctx, "quit");
		expect(host.released()).toBe(1);
		expect(existsSync(join(dir, "page.json"))).toBe(false);
		expect(boardWorkspacePages().get(dir)).toBeUndefined();
	});

	test("a replacement session reports a pointer page another process wrote", async () => {
		const host = harness(dir, "s1");
		host.deps.probe = async () => ({ ok: true });
		await createPointer(dir, { port: 4567, token: "tok-1", startedAt: 1 });
		const page = createBoardPage(host.runtime, host.deps);
		const status = await page.status(host.ctx);
		expect(status).toMatchObject({ running: false, attached: true, port: 4567 });
		expect(status.url).toContain("token=tok-1");
	});

	test("a fresh session drops a stale pointer without attaching first", async () => {
		const host = harness(dir, "s1");
		host.deps.probe = async () => ({ ok: false });
		await createPointer(dir, { port: 4567, token: "tok-1", startedAt: 1 });
		const page = createBoardPage(host.runtime, host.deps);
		const status = await page.status(host.ctx);
		expect(status).toMatchObject({ running: false, attached: true, stale: true, port: 4567 });
		await expect(page.dropStale(host.ctx)).resolves.toBe("dropped");
		expect(await readPointer(dir)).toBeUndefined();
	});

	test("a withdrawal through another session closes the repository's shared page", async () => {
		const first = harness(dir, "s1");
		const pageFirst = createBoardPage(first.runtime, first.deps);
		const started = await pageFirst.start(first.ctx);
		expect(started.kind).toBe("served");

		const second = harness(dir, "s2");
		const pageSecond = createBoardPage(second.runtime, second.deps);
		await pageSecond.closeAll(second.ctx, "withdraw");
		expect(first.released()).toBe(1);
		expect(boardWorkspacePages().get(dir)).toBeUndefined();
	});

	test("a new module epoch hands off the old runtime and serves with its own", async () => {
		const first = harness(dir, "s1");
		const pageFirst = createBoardPage(first.runtime, first.deps);
		await pageFirst.start(first.ctx);
		const oldRuntime = boardWorkspacePages().get(dir)?.runtime;
		expect(oldRuntime).toBeDefined();

		const second = harness(dir, "s2");
		second.deps.mount = async (spec) => {
			second.mounts.push(spec);
			return {
				kind: "mounted",
				mount: {
					base: spec.prefix,
					origin: "http://127.0.0.1:4802",
					port: 4802,
					attach: () => () => {},
					release: async () => undefined,
				},
			};
		};
		const pageSecond = createBoardPage(second.runtime, second.deps);
		await pageSecond.resume(second.ctx);
		expect(first.released()).toBe(1);
		expect(second.mounts).toHaveLength(1);
		const entry = boardWorkspacePages().get(dir);
		expect(entry?.runtime?.epoch).not.toBe(oldRuntime?.epoch);
		expect(entry?.runtime?.value.port).toBe(4802);
		expect((await pageSecond.status(second.ctx)).running).toBe(true);
	});
});
