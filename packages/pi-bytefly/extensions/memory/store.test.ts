import { describe, expect, test } from "bun:test";
import { parseNoteLines } from "./record.ts";
import { applyAdd, applyUpdate } from "./store.ts";
import type { MemoryNote } from "./types.ts";

const STAMP = { by: "jack", at: "2026-12-04T12:00:00.000Z" };
const LATER = { by: "gavin", at: "2026-12-05T12:00:00.000Z" };

function firstNote(content: string): MemoryNote | undefined {
	return parseNoteLines(content)[0]?.note;
}

describe("status expiry", () => {
	test("a new status uses its ttl, else the configured default", () => {
		const configured = applyAdd("", { text: "live", kind: "status", statusTtlDays: 30 }, STAMP).content;
		expect(firstNote(configured)?.expires).toBe("2027-01-03T12:00:00.000Z");

		const explicit = applyAdd("", { text: "live", kind: "status", ttlDays: 7, statusTtlDays: 30 }, STAMP).content;
		expect(firstNote(explicit)?.expires).toBe("2026-12-11T12:00:00.000Z");
	});

	test("a non-status note never carries an expiry", () => {
		const content = applyAdd("", { text: "fact", kind: "fact", ttlDays: 7 }, STAMP).content;
		expect(firstNote(content)?.expires).toBeUndefined();
	});

	test("updating a status's text keeps its existing expiry unless a ttl renews it", () => {
		const status = applyAdd("", { text: "s", kind: "status", ttlDays: 90, statusTtlDays: 30 }, STAMP).content;
		const expiry = firstNote(status)?.expires;
		expect(expiry).toBe("2027-03-04T12:00:00.000Z");

		const kept = applyUpdate(status, "s", { to: "s moved" }, LATER).content;
		expect(firstNote(kept)?.expires).toBe(expiry);

		const renewed = applyUpdate(status, "s", { to: "s moved", ttlDays: 5 }, LATER).content;
		expect(firstNote(renewed)?.expires).toBe("2026-12-10T12:00:00.000Z");
	});

	test("a status that becomes a fact drops its expiry and a fact that becomes status gets one", () => {
		const status = applyAdd("", { text: "s", kind: "status", statusTtlDays: 30 }, STAMP).content;
		expect(firstNote(applyUpdate(status, "s", { to: "s", kind: "fact" }, LATER).content)?.expires).toBeUndefined();

		const fact = applyAdd("", { text: "f", kind: "fact" }, STAMP).content;
		const promoted = firstNote(applyUpdate(fact, "f", { to: "f", kind: "status", statusTtlDays: 30 }, LATER).content);
		expect(promoted?.expires).toBe("2027-01-04T12:00:00.000Z");
	});

	test("a keyed supersede of a status keeps its expiry unless a ttl renews it", () => {
		const status = applyAdd("", { text: "s", key: "k", kind: "status", ttlDays: 90, statusTtlDays: 30 }, STAMP).content;
		const expiry = firstNote(status)?.expires;
		expect(firstNote(applyAdd(status, { text: "s moved", key: "k" }, LATER).content)?.expires).toBe(expiry);
		expect(firstNote(applyAdd(status, { text: "s moved", key: "k", ttlDays: 5 }, LATER).content)?.expires).toBe(
			"2026-12-10T12:00:00.000Z",
		);
	});
});
