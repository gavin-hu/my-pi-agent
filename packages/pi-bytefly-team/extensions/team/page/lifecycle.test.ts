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
		now: () => Date.now(),
		busDir: async () => dir,
		host: async () => undefined,
		planDir: async () => join(dir, "plans"),
	} as unknown as BoardSession;
	const deps: BoardPageDeps = {
		defer: deferred,
		mount: async (spec) => {
			mounts.push(spec);
			const port = 4800 + mounts.length;
			return {
				kind: "mounted",
				mount: {
					base: spec.prefix,
					origin: `http://127.0.0.1:${port}`,
					port,
					replaceHandler: () => true,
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

	test("survives /new and is opened and stopped by the replacement session", async () => {
		const first = harness(dir, "s1");
		const pageFirst = createBoardPage(first.runtime, first.deps);
		const started = await pageFirst.start(first.ctx);
		expect(started.kind).toBe("served");
		expect(first.mounts).toHaveLength(1);
		expect(first.mounts[0]?.scope).toBe("workspace");
		expect(first.mounts[0]?.workspace).toBe(dir);
		expect(existsSync(join(dir, "page.json"))).toBe(true);
		const url = started.kind === "failed" ? "" : started.url;

		await pageFirst.closeAll(first.ctx, "new");
		expect(first.released()).toBe(0);
		expect(existsSync(join(dir, "page.json"))).toBe(true);
		expect(boardWorkspacePages().get(dir)).toBeDefined();

		const second = harness(dir, "s2");
		const pageSecond = createBoardPage(second.runtime, second.deps);
		const attached = await pageSecond.start(second.ctx);
		expect(attached.kind).toBe("attached");
		if (attached.kind === "attached") expect(attached.url).toBe(url);
		expect(second.mounts).toHaveLength(0);
		const status = await pageSecond.status(second.ctx);
		expect(status.running).toBe(true);
		expect(status.url).toBe(url);

		await expect(pageSecond.stop(second.ctx)).resolves.toBe(true);
		expect(first.released()).toBe(1);
		expect(existsSync(join(dir, "page.json"))).toBe(false);
		expect(boardWorkspacePages().get(dir)).toBeUndefined();
	});

	test("a quit closes the page and clears its note", async () => {
		const host = harness(dir, "s1");
		const page = createBoardPage(host.runtime, host.deps);
		const started = await page.start(host.ctx);
		expect(started.kind).toBe("served");
		await page.closeAll(host.ctx, "quit");
		expect(host.released()).toBe(1);
		expect(existsSync(join(dir, "page.json"))).toBe(false);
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

	test("a replacement session refreshes the shared runtime without rebinding", async () => {
		const first = harness(dir, "s1");
		const pageFirst = createBoardPage(first.runtime, first.deps);
		const started = await pageFirst.start(first.ctx);
		expect(started.kind).toBe("served");
		const url = started.kind === "failed" ? "" : started.url;
		await pageFirst.closeAll(first.ctx, "new");

		const second = harness(dir, "s2");
		const pageSecond = createBoardPage(second.runtime, second.deps);
		await pageSecond.refresh(second.ctx);
		expect(second.mounts).toHaveLength(0);
		expect(first.released()).toBe(0);
		const entry = boardWorkspacePages().get(dir);
		expect(entry).toBeDefined();
		expect(entry?.value.url).toBe(url);
		entry?.value.notify?.("after refresh", "info");
		expect(second.notices.some((notice) => notice.line === "after refresh")).toBe(true);
		expect(first.notices.some((notice) => notice.line === "after refresh")).toBe(false);
		const status = await pageSecond.status(second.ctx);
		expect(status.running).toBe(true);
		expect(status.url).toBe(url);

		await expect(pageSecond.stop(second.ctx)).resolves.toBe(true);
		expect(first.released()).toBe(1);
		expect(boardWorkspacePages().get(dir)).toBeUndefined();
	});
});
