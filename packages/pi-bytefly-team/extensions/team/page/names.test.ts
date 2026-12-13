/**
 * The class-name table's two guards: a name a stylesheet can select, and a statement a bundle can
 * start with.
 *
 * The cases lived in the web kit's suite while this module did; they moved here with it (#1696),
 * because the module they judge is this package's now and a page's vocabulary is what they hold.
 */

import { expect, test } from "bun:test";
import { KEBAB, namesScript } from "./names.ts";

const table = { card: "board-card", laneHead: "board-lane__head" } as const;

test("serializes a table as a script statement a bundle can start with", () => {
	expect(namesScript(table)).toBe('var N = {"card":"board-card","laneHead":"board-lane__head"};');
	expect(namesScript(table, "CLASSES")).toBe('var CLASSES = {"card":"board-card","laneHead":"board-lane__head"};');
});

test("refuses a name that is not a class name, naming it", () => {
	for (const bad of ["board card", "card`", "${x}", "Board-Card", "", "-lead"]) {
		expect(() => namesScript({ card: bad }), bad).toThrow(/is not a kebab-case name/);
		expect(KEBAB.test(bad), bad).toBe(false);
	}
	expect(() => namesScript(table, "not ok")).toThrow(/is not a name a script can declare/);
});

test("accepts the shapes a stylesheet can select", () => {
	for (const good of ["card", "board-card", "board-card__head", "board-card--done", "x1"]) {
		expect(KEBAB.test(good), good).toBe(true);
	}
});
