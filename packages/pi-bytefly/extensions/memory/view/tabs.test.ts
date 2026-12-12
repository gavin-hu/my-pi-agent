/**
 * The picker's scopes: how many notes each lists, which one a switch lands on, where a write goes,
 * and the strip that says all three.
 *
 * The screen's own suite (`memory-picker.test.ts`) draws the strip and presses `Tab`; this one holds
 * the functions underneath it — the count that is not a row count (`All` is two stores summed), the
 * ring that skips a store this session may not read, the places the strip is built from, and the one
 * rule that makes a union tab safe to write from.
 *
 * The cells' ink is the kit's, held in `lib/surface/tui/frame.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { notesOf } from "../../../../../test/helpers/fixtures/memory.ts";
import type { MemoryEntries } from "../format.ts";
import { placeLabel, stepPlace } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import { MEMORY_TABS, memoryPlaces, tabCount, tabEmpty, tabsFor, untrustedAttention, writeScope } from "./tabs.ts";

/** A store read: the texts a case writes, unattributed. */
function store(project: string[], global: string[]): MemoryEntries {
	return { project: notesOf(project), global: notesOf(global) };
}

describe("the picker's scopes", () => {
	test("offers three tabs, and two when the project store may not be read", () => {
		expect(tabsFor(true).keys).toEqual(["all", "project", "global"]);
		// Not disabled, absent: a tab that lands on a list it cannot fill is one more way to say nothing.
		expect(tabsFor(false).keys).toEqual(["all", "global"]);
	});

	test("counts what each tab lists, All being both stores", () => {
		const entries = store(["a", "b", "c"], ["d", "e"]);
		expect(tabCount(entries, "all", true)).toBe(5);
		expect(tabCount(entries, "project", true)).toBe(3);
		expect(tabCount(entries, "global", true)).toBe(2);
		expect(tabCount(store([], []), "all", true)).toBe(0);
		// A store this session may not read is not counted either: `All` cannot list what it never read.
		expect(tabCount(entries, "all", false)).toBe(2);
		expect(tabCount(entries, "project", false)).toBe(0);
	});

	test("walks the tabs as a ring, both ways, skipping a store that is not there", () => {
		expect(stepPlace(tabsFor(true), "all", 1)).toBe("project");
		expect(stepPlace(tabsFor(true), "project", 1)).toBe("global");
		expect(stepPlace(tabsFor(true), "global", 1)).toBe("all");
		expect(stepPlace(tabsFor(true), "all", -1)).toBe("global");
		expect(stepPlace(tabsFor(true), "global", -1)).toBe("project");
		// Untrusted, the ring is two long: Project is never a stop on the way.
		expect(stepPlace(tabsFor(false), "all", 1)).toBe("global");
		expect(stepPlace(tabsFor(false), "global", 1)).toBe("all");
		expect(stepPlace(tabsFor(false), "all", -1)).toBe("global");
		// A tab the strip no longer holds lands on its first rather than throwing.
		expect(stepPlace(tabsFor(false), "project", 1)).toBe("all");
	});

	test("names each scope, and says what an empty one holds", () => {
		expect(MEMORY_TABS.map((tab) => placeLabel(tabsFor(true), tab))).toEqual(["All", "Project", "Global"]);
		// The strip already counts zero, so each empty line names the store instead of the number.
		expect(tabEmpty("all").label).toBe("No notes stored yet.");
		expect(tabEmpty("project").label).toBe("No project notes yet.");
		expect(tabEmpty("global").label).toBe("No global notes yet.");
		for (const tab of MEMORY_TABS) expect(tabEmpty(tab).hint).toBe("Press a to add one.");
	});

	test("sends a write to the tab's store, and under All to the row under the cursor", () => {
		// A scope tab has one store, and the row cannot outvote it.
		expect(writeScope("project", undefined, true)).toBe("project");
		expect(writeScope("global", "project", true)).toBe("global");
		// All: the row is the only thing that names a store, so `a` and `x` follow it together.
		expect(writeScope("all", "global", true)).toBe("global");
		expect(writeScope("all", "project", true)).toBe("project");
		// Nothing to go on: the project store when it may be read, else the global one.
		expect(writeScope("all", undefined, true)).toBe("project");
		expect(writeScope("all", undefined, false)).toBe("global");
		// A store this session may not read is never a target, whichever tab asked.
		expect(writeScope("all", "project", false)).toBe("global");
		expect(writeScope("project", undefined, false)).toBe("global");
	});

	test("gives the strip one place per readable scope, with what each lists", () => {
		expect(memoryPlaces(store(["a", "b", "c"], ["d", "e"]), true)).toEqual([
			{ key: "all", label: "All", count: 5 },
			{ key: "project", label: "Project", count: 3 },
			{ key: "global", label: "Global", count: 2 },
		]);
	});

	test("says on the rule why a store is missing, and gives the strip the scopes it can read", () => {
		// Nothing is wrong on a trusted project: the strip is three places and the rule is bare.
		expect(memoryPlaces(store(["a"], ["b"]), true)).toHaveLength(3);
		expect(untrustedAttention(true)).toEqual([]);
		// Untrusted, `Project` is not a place at all — and the reason it is missing is not a place either,
		// so it rides the rule, where the fit drops a sentence whole instead of dropping it before a count.
		expect(memoryPlaces(store([], ["b"]), false)).toEqual([
			{ key: "all", label: "All", count: 1 },
			{ key: "global", label: "Global", count: 1 },
		]);
		expect(untrustedAttention(false)).toEqual([{ text: "project untrusted", color: "warn" }]);
	});
});
