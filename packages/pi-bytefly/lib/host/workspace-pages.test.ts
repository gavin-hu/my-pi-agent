import { describe, expect, test } from "bun:test";
import {
	createWorkspacePages,
	type WorkspacePageRuntime,
} from "./workspace-pages.ts";

interface Descriptor {
	label: string;
}

interface Runtime extends WorkspacePageRuntime {
	label: string;
	closed?: string;
}

let nextSlot = 0;

function registry() {
	nextSlot += 1;
	return createWorkspacePages<Descriptor, Runtime>(`test-workspace-pages-${nextSlot}`);
}

describe("the workspace page registry", () => {
	test("a descriptor outlives handoff while its runtime reference is cleared synchronously", async () => {
		const pages = registry();
		const entry = pages.open("/w", { label: "one" });
		expect(entry).toBeDefined();
		if (entry === undefined) return;
		expect(pages.open("/w", { label: "duplicate" })).toBeUndefined();

		let release: (() => void) | undefined;
		let reason: string | undefined;
		let closes = 0;
		const runtime: Runtime = {
			label: "first",
			close: async (why) => {
				closes += 1;
				reason = why;
				await new Promise<void>((resolve) => {
					release = resolve;
				});
			},
		};
		expect(await pages.install(entry, "epoch-1", runtime)).toBe(true);
		expect(pages.get("/w")?.runtime?.value).toBe(runtime);

		const handoff = pages.handoff(entry, "epoch-1");
		await expect(handoff).resolves.toBe(true);
		expect(pages.get("/w")?.runtime).toBeUndefined();
		expect(pages.get("/w")?.descriptor).toEqual({ label: "one" });
		expect(closes).toBe(1);
		expect(reason).toBe("handoff");

		const settled = pages.settled(entry);
		let installed = false;
		const fresh: Runtime = { label: "second", close: () => undefined };
		const installing = pages.install(entry, "epoch-2", fresh).then((ok) => {
			installed = ok;
		});
		await Promise.resolve();
		expect(installed).toBe(false);
		release?.();
		await settled;
		await installing;
		expect(installed).toBe(true);
		expect(pages.get("/w")?.runtime?.value).toBe(fresh);
		expect(pages.get("/w")?.descriptor).toEqual({ label: "one" });
	});

	test("handoff refuses another epoch and keeps the active runtime", async () => {
		const pages = registry();
		const entry = pages.open("/w", { label: "one" });
		if (entry === undefined) return;
		const runtime: Runtime = { label: "first", close: () => undefined };
		await pages.install(entry, "epoch-1", runtime);
		await expect(pages.handoff(entry, "epoch-2")).resolves.toBe(false);
		expect(pages.get("/w")?.runtime?.value).toBe(runtime);
	});

	test("clients are revocable and notices only reach attached sessions", async () => {
		const pages = registry();
		const entry = pages.open("/w", { label: "one" });
		if (entry === undefined) return;
		const runtime: Runtime = { label: "first", close: () => undefined };
		await pages.install(entry, "epoch-1", runtime);
		const seen: string[] = [];
		const off = pages.subscribe(entry, {
			session: "s1",
			notify: (line) => seen.push(line),
		});
		pages.subscribe(entry, { session: "s2", notify: (line) => seen.push(`two:${line}`) });
		pages.notify(entry, "hello", "info");
		expect(seen).toEqual(["hello", "two:hello"]);
		off();
		seen.length = 0;
		pages.notify(entry, "again");
		expect(seen).toEqual(["two:again"]);
		pages.dropSession("s2");
		seen.length = 0;
		pages.notify(entry, "none");
		expect(seen).toEqual([]);
	});

	test("finishing runs clients once, closes the runtime once, and leaves a stale entry inert", async () => {
		const pages = registry();
		const ended: string[] = [];
		let closes = 0;
		const entry = pages.open("/w", { label: "one" });
		if (entry === undefined) return;
		const runtime: Runtime = {
			label: "first",
			close: () => {
				closes += 1;
			},
		};
		await pages.install(entry, "epoch-1", runtime);
		pages.subscribe(entry, {
			session: "s1",
			onEnd: (reason) => {
				ended.push(reason);
			},
		});
		expect(await pages.finish(entry, "stop")).toBe(true);
		expect(await pages.finish(entry, "stop")).toBe(false);
		expect(ended).toEqual(["stop"]);
		expect(closes).toBe(1);
		expect(pages.get("/w")).toBeUndefined();
		expect(await pages.install(entry, "epoch-1", runtime)).toBe(false);
	});

	test("a stale entry cannot remove or finish a newer generation", async () => {
		const pages = registry();
		let firstClosed = 0;
		let secondClosed = 0;
		const first = pages.open("/w", { label: "first" });
		if (first === undefined) return;
		await pages.install(first, "epoch-1", {
			label: "first",
			close: () => {
				firstClosed += 1;
			},
		});
		await pages.finish(first, "stop");
		const second = pages.open("/w", { label: "second" });
		if (second === undefined) return;
		await pages.install(second, "epoch-2", {
			label: "second",
			close: () => {
				secondClosed += 1;
			},
		});
		expect(pages.remove(first)).toBe(false);
		expect(await pages.finish(first)).toBe(false);
		expect(firstClosed).toBe(1);
		expect(secondClosed).toBe(0);
		expect(await pages.finish(second)).toBe(true);
		expect(secondClosed).toBe(1);
	});

	test("handoffEpoch detaches every runtime of that module and leaves other epochs alone", async () => {
		const pages = registry();
		const a = pages.open("/a", { label: "a" });
		const b = pages.open("/b", { label: "b" });
		const c = pages.open("/c", { label: "c" });
		if (a === undefined || b === undefined || c === undefined) return;
		const closed: string[] = [];
		const runtime = (label: string): Runtime => ({
			label,
			close: (reason) => {
				closed.push(`${label}:${reason}`);
			},
		});
		await pages.install(a, "epoch-1", runtime("a"));
		await pages.install(b, "epoch-1", runtime("b"));
		await pages.install(c, "epoch-2", runtime("c"));
		await pages.handoffEpoch("epoch-1");
		expect(closed.sort()).toEqual(["a:handoff", "b:handoff"]);
		expect(pages.get("/a")?.runtime).toBeUndefined();
		expect(pages.get("/b")?.runtime).toBeUndefined();
		expect(pages.get("/c")?.runtime?.epoch).toBe("epoch-2");
	});
});
