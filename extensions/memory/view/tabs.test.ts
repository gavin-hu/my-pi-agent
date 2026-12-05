/**
 * The picker's scopes: how many notes each lists, which one a switch lands on, where a write goes,
 * and the strip that says all three.
 *
 * The screen's own suite (`memory-picker.test.ts`) draws the strip and presses `Tab`; this one holds
 * the functions underneath it — the count that is not a row count (`All` is two stores summed), the
 * ring that skips a store this session may not read, and the one rule that makes a union tab safe
 * to write from.
 *
 * Value-only: one store in, cells or counts out.
 */

import { describe, expect, test } from "bun:test";
import { makeRecordingTheme } from "../../../test/helpers/fakes.ts";
import { notesOf } from "../../../test/helpers/fixtures/memory.ts";
import type { MemoryEntries } from "../format.ts";
import { MEMORY_TABS, nextTab, tabCells, tabCount, tabEmpty, tabLabel, tabsFor, writeScope } from "./tabs.ts";

/** A store read: the texts a case writes, unattributed. */
function store(project: string[], global: string[]): MemoryEntries {
	return { project: notesOf(project), global: notesOf(global) };
}

describe("the picker's scopes", () => {
	test("offers three tabs, and two when the project store may not be read", () => {
		expect(tabsFor(true)).toEqual(["all", "project", "global"]);
		// Not disabled, absent: a tab that lands on a list it cannot fill is one more way to say nothing.
		expect(tabsFor(false)).toEqual(["all", "global"]);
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
		expect(nextTab("all", 1, true)).toBe("project");
		expect(nextTab("project", 1, true)).toBe("global");
		expect(nextTab("global", 1, true)).toBe("all");
		expect(nextTab("all", -1, true)).toBe("global");
		expect(nextTab("global", -1, true)).toBe("project");
		// Untrusted, the ring is two long: Project is never a stop on the way.
		expect(nextTab("all", 1, false)).toBe("global");
		expect(nextTab("global", 1, false)).toBe("all");
		expect(nextTab("all", -1, false)).toBe("global");
		// A tab the strip no longer holds lands on its first rather than throwing.
		expect(nextTab("project", 1, false)).toBe("all");
	});

	test("names each scope, and says what an empty one holds", () => {
		expect(MEMORY_TABS.map(tabLabel)).toEqual(["All", "Project", "Global"]);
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

	test("counts every scope, and accents only the one on screen", () => {
		// A theme that records the token each cell asked for, so a palette change cannot pass by a literal.
		const theme = makeRecordingTheme();
		const cells = tabCells(theme, store(["a", "b", "c"], ["d", "e"]), "project", true);
		expect(cells).toHaveLength(3);
		expect(cells[0]).toContain("All 5");
		expect(cells[1]).toContain("Project 3");
		expect(cells[2]).toContain("Global 2");
		// One accent, two dim: which scope is showing is a position on the row, not a hunch.
		const names = theme.calls.filter(([, text]) => ["All", "Project", "Global"].includes(text)).map(([token]) => token);
		expect(names[0]).toBe(names[2]);
		expect(names[0]).not.toBe(names[1]);
	});

	test("carries the reason a store is missing after the tabs", () => {
		const theme = makeRecordingTheme();
		// Nothing is wrong on a trusted project: the strip is the three tabs and nothing else.
		expect(tabCells(theme, store(["a"], ["b"]), "all", true)).toHaveLength(3);
		// Untrusted, the Project tab is gone and one cell says why — last, so a narrow row drops a count first.
		expect(tabCells(theme, store([], ["b"]), "global", false)).toEqual(["All 1", "Global 1", "project untrusted"]);
		const words = theme.calls.filter(([, text]) => text === "project untrusted").map(([token]) => token);
		expect(words).toHaveLength(1);
		expect(words[0]).not.toBe(theme.calls.find(([, text]) => text === "Global")?.[0]);
	});
});
