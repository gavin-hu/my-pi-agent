import { describe, expect, test } from "bun:test";
import { createWorkspacePages, type WorkspacePageValue } from "./workspace-pages.ts";

interface Value extends WorkspacePageValue {
	label: string;
}

let nextSlot = 0;

function registry() {
	nextSlot += 1;
	return createWorkspacePages<Value>(`test-workspace-pages-${nextSlot}`);
}

describe("the workspace page registry", () => {
	test("register refuses a duplicate key and replace keeps the entry subscribed", async () => {
		const pages = registry();
		const first = pages.register("/w", { label: "one", close: () => undefined });
		expect(first).toBeDefined();
		if (first === undefined) return;
		expect(pages.register("/w", { label: "duplicate", close: () => undefined })).toBeUndefined();

		const cleaned: string[] = [];
		const off = pages.subscribe(first, "s1", (reason) => {
			cleaned.push(reason);
		});
		const second = pages.replace(first, { label: "two", close: () => undefined });
		expect(second).toBeDefined();
		if (second === undefined) return;
		expect(second.generation).not.toBe(first.generation);
		expect(pages.get("/w")).toBe(second);
		expect(pages.remove(first)).toBe(false);

		await pages.finish(second, "stop");
		expect(cleaned).toEqual(["stop"]);
		off();
	});

	test("unsubscribing removes one session cleanup without ending the page", async () => {
		const pages = registry();
		const cleaned: string[] = [];
		let closes = 0;
		const entry = pages.register("/w", {
			label: "one",
			close: () => {
				closes += 1;
			},
		});
		expect(entry).toBeDefined();
		if (entry === undefined) return;
		pages.subscribe(entry, "s1", () => {
			cleaned.push("s1");
		});
		const off = pages.subscribe(entry, "s2", () => {
			cleaned.push("s2");
		});
		off();
		await pages.finish(entry, "quit");
		expect(cleaned).toEqual(["s1"]);
		expect(closes).toBe(1);
		await pages.finish(entry, "quit");
		expect(closes).toBe(1);
	});

	test("a stale entry cannot close or replace the current generation", async () => {
		const pages = registry();
		let firstClosed = 0;
		let replacementClosed = 0;
		const first = pages.register("/w", {
			label: "first",
			close: () => {
				firstClosed += 1;
			},
		});
		expect(first).toBeDefined();
		if (first === undefined) return;
		const second = pages.replace(first, {
			label: "second",
			close: () => {
				replacementClosed += 1;
			},
		});
		expect(second).toBeDefined();
		if (second === undefined) return;
		expect(await pages.finish(first)).toBe(false);
		expect(firstClosed).toBe(0);
		expect(await pages.finish(second)).toBe(true);
		expect(replacementClosed).toBe(1);
	});

	test("a close in flight lets a second finish wait without closing twice", async () => {
		const pages = registry();
		let release: (() => void) | undefined;
		let closes = 0;
		const entry = pages.register("/w", {
			label: "one",
			close: async () => {
				closes += 1;
				await new Promise<void>((resolve) => {
					release = resolve;
				});
			},
		});
		expect(entry).toBeDefined();
		if (entry === undefined) return;
		const first = pages.finish(entry, "stop");
		const second = pages.finish(entry, "stop");
		await Promise.resolve();
		release?.();
		expect(await first).toBe(true);
		expect(await second).toBe(false);
		expect(closes).toBe(1);
	});
});
