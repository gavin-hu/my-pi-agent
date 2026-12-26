/**
 * The pending list one screen invocation keeps: the replace/cancel rules of a
 * recorded write, the dirty flag, and the subscribers a scope flip notifies.
 */

import { describe, expect, test } from "bun:test";
import { createPendingStore } from "./pending-store.ts";
import type { PendingWrite } from "./pending.ts";

function write(overrides: Partial<PendingWrite> = {}): PendingWrite {
	return {
		key: "auto:/agent/extensions/plan/index.ts",
		section: "extensions",
		label: "plan",
		scope: "global",
		file: "settings.json",
		from: "on",
		to: "off",
		...overrides,
	};
}

describe("createPendingStore", () => {
	test("starts empty and records a landed write as dirty", () => {
		const store = createPendingStore();
		expect(store.pending()).toEqual([]);
		expect(store.isDirty()).toBe(false);
		store.record(write());
		expect(store.pending()).toEqual([write()]);
		expect(store.isDirty()).toBe(true);
	});

	test("a second write for the same row replaces it, and a write back to the start cancels it", () => {
		const store = createPendingStore();
		store.record(write());
		store.record(write({ from: "off", to: "x" }));
		expect(store.pending()).toEqual([write({ from: "off", to: "x" })]);
		store.record(write({ from: "x", to: "on" }));
		expect(store.pending()).toEqual([write({ from: "x", to: "on" })]);

		const undo = createPendingStore();
		undo.record(write());
		undo.record(write({ from: "off", to: "on" }));
		expect(undo.pending()).toEqual([]);
		expect(undo.isDirty()).toBe(false);
	});

	test("a write in another section with the same key is its own entry", () => {
		const store = createPendingStore();
		store.record(write());
		store.record(write({ section: "settings", key: "theme" }));
		expect(store.pending()).toHaveLength(2);
	});

	test("notifies subscribers on record, markApplied and notify, and stops after unsubscribe", () => {
		const store = createPendingStore();
		let calls = 0;
		const stop = store.onChange(() => {
			calls += 1;
		});
		store.record(write());
		expect(calls).toBe(1);
		store.notify();
		expect(calls).toBe(2);
		store.markApplied();
		expect(calls).toBe(3);
		expect(store.pending()).toEqual([]);
		expect(store.isDirty()).toBe(false);

		stop();
		store.record(write());
		expect(calls).toBe(3);
	});
});
