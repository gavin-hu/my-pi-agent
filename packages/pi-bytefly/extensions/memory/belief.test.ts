import { describe, expect, test } from "bun:test";
import { createBeliefWatch } from "./belief.ts";
import type { MemoryNote } from "./types.ts";

function note(text: string, over: Partial<MemoryNote> = {}): MemoryNote {
	return { text, key: "k", ...over };
}

describe("memory belief watch", () => {
	test("reports a peer's changed value once and does not report an unchanged value", () => {
		const watch = createBeliefWatch();
		const start = [note("old", { at: "2026-12-04T10:00:00.000Z" })];
		watch.reset(start);
		expect(watch.take(start, undefined)).toEqual([]);

		const changed = [note("new", { at: "2026-12-04T11:00:00.000Z" })];
		expect(watch.take(changed, undefined)).toEqual([{ key: "k", at: "2026-12-04T11:00:00.000Z" }]);
		expect(watch.take(changed, undefined)).toEqual([]);
	});

	test("reports an unattributed peer even when this session is unattributed", () => {
		const watch = createBeliefWatch();
		watch.reset([note("old", { at: "2026-12-04T10:00:00.000Z" })]);
		const changed = [note("new", { at: "2026-12-04T11:00:00.000Z" })];
		expect(watch.take(changed, undefined)).toHaveLength(1);
	});

	test("skips the session's own attributed and marked writes", () => {
		const watch = createBeliefWatch();
		watch.reset([note("old", { by: "jack", at: "2026-12-04T10:00:00.000Z" })]);
		const own = [note("new", { by: "jack", at: "2026-12-04T11:00:00.000Z" })];
		expect(watch.take(own, "jack")).toEqual([]);

		const marked = [note("later", { by: "jack", at: "2026-12-04T12:00:00.000Z" })];
		watch.markWritten(marked, "project", marked[0]);
		expect(watch.take(marked, "jack")).toEqual([]);
	});

	test("reports a keyed peer note by another author, but not a newly appearing key", () => {
		const watch = createBeliefWatch();
		watch.reset([note("old", { key: "a", by: "jack", at: "2026-12-04T10:00:00.000Z" })]);
		const changed = [
			note("new", { key: "a", by: "jane", at: "2026-12-04T11:00:00.000Z" }),
			note("fresh", { key: "b", by: "jane", at: "2026-12-04T11:00:00.000Z" }),
		];
		expect(watch.take(changed, "jack")).toEqual([
			{ key: "a", by: "jane", at: "2026-12-04T11:00:00.000Z" },
		]);
	});

	test("ignores writes outside the project store and loose notes", () => {
		const watch = createBeliefWatch();
		watch.reset([note("old", { at: "2026-12-04T10:00:00.000Z" })]);
		const changed = [note("new", { at: "2026-12-04T11:00:00.000Z" })];
		watch.markWritten(changed, "global", changed[0]);
		expect(watch.take(changed, undefined)).toEqual([{ key: "k", at: "2026-12-04T11:00:00.000Z" }]);

		watch.reset([{ text: "old", at: "2026-12-04T10:00:00.000Z" }]);
		const loose = [{ text: "loose", at: "2026-12-04T11:00:00.000Z" }];
		watch.markWritten(loose, "project", loose[0]);
		expect(watch.take(loose, undefined)).toEqual([]);
	});

	test("clear drops both the seen state and pending changes", () => {
		const watch = createBeliefWatch();
		watch.reset([note("old", { at: "2026-12-04T10:00:00.000Z" })]);
		const changed = [note("new", { at: "2026-12-04T11:00:00.000Z" })];
		watch.take(changed, undefined);
		watch.clear();
		expect(watch.take(changed, undefined)).toEqual([]);
	});
});
