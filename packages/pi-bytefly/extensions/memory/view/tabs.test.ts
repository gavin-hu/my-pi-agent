import { describe, expect, test } from "bun:test";
import type { MemoryEntries } from "../types.ts";
import { memoryPlaces, tabCount, tabEmpty, tabsFor, untrustedAttention, writeScope } from "./tabs.ts";

function entriesOf(project: number, global: number): MemoryEntries {
	return {
		project: Array.from({ length: project }, (_, index) => ({ text: `p${index}` })),
		global: Array.from({ length: global }, (_, index) => ({ text: `g${index}` })),
	};
}

describe("memory tabs", () => {
	test("an untrusted project offers only All and Global", () => {
		expect(tabsFor(true).keys).toEqual(["all", "project", "global"]);
		expect(tabsFor(false).keys).toEqual(["all", "global"]);
	});

	test("counts sum readable stores and ignore the project when untrusted", () => {
		const entries = entriesOf(2, 3);
		expect(tabCount(entries, "all", true)).toBe(5);
		expect(tabCount(entries, "project", true)).toBe(2);
		expect(tabCount(entries, "global", true)).toBe(3);
		expect(tabCount(entries, "all", false)).toBe(3);
		expect(tabCount(entries, "project", false)).toBe(0);
	});

	test("a write goes to the scope the row lives in, or the default readable store", () => {
		expect(writeScope("all", "global", true)).toBe("global");
		expect(writeScope("all", undefined, true)).toBe("project");
		expect(writeScope("project", undefined, true)).toBe("project");
		expect(writeScope("global", undefined, true)).toBe("global");
		expect(writeScope("all", undefined, false)).toBe("global");
		expect(writeScope("all", "project", false)).toBe("global");
	});

	test("places and the untrusted attention line follow the readable tabs", () => {
		expect(memoryPlaces(entriesOf(1, 2), true).map((place) => place.count)).toEqual([3, 1, 2]);
		expect(memoryPlaces(entriesOf(1, 2), false).map((place) => place.count)).toEqual([2, 2]);
		expect(tabEmpty("all").label).toBe("No notes stored yet.");
		expect(untrustedAttention(true)).toEqual([]);
		expect(untrustedAttention(false)).toEqual([{ text: "project untrusted", color: "warn" }]);
	});
});
