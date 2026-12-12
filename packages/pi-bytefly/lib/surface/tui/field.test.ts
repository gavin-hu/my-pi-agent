/**
 * The field: one question at a time, and the footer row it owns.
 *
 * The two questions a docked screen asks — a y/N confirmation before something irreversible, and a
 * one-line value — are one seam, so the cases here are the seam's promises rather than either
 * control's: nothing reaches the list while a question is open, an unanswered question survives a
 * stray key, and the screen is told when an answer was accepted so it can re-anchor its cursor.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { Field } from "./field.ts";

/** A field whose repaints are counted, so "asked" and "answered" are visible without a screen. */
function field(): { field: Field; renders: () => number } {
	let renders = 0;
	const field = new Field(() => {
		renders += 1;
	});
	return { field, renders: () => renders };
}

describe("a y/N question", () => {
	test("accepts on y, and says so, so the screen can re-anchor its cursor", () => {
		let accepted = 0;
		const { field: f } = field();
		f.ask("Delete this? y/N", () => {
			accepted += 1;
		});
		expect(f.pending).toBe(true);
		expect(f.handle("y")).toBe("accepted");
		expect(accepted).toBe(1);
		expect(f.pending).toBe(false);
	});

	test("dismisses on n, which is consumed but is not an acceptance", () => {
		let accepted = 0;
		const { field: f } = field();
		f.ask("Delete this? y/N", () => {
			accepted += 1;
		});
		expect(f.handle("n")).toBe("consumed");
		expect(accepted).toBe(0);
		expect(f.pending).toBe(false);
	});

	test("holds the question through a key that is neither answer", () => {
		const { field: f } = field();
		f.ask("Delete this? y/N", () => {});
		// An arrow must not cancel a question by being pressed: it is consumed and changes nothing.
		expect(f.handle("\x1b[A")).toBe("consumed");
		expect(f.pending).toBe(true);
	});

	test("answers nothing when no question is open", () => {
		const { field: f } = field();
		expect(f.handle("y")).toBe("none");
	});
});

describe("a one-line field", () => {
	test("takes every key, then hands the trimmed text to its closure and closes", () => {
		const seen: string[] = [];
		const { field: f } = field();
		f.askLine("Name it", (text) => seen.push(text));
		for (const key of ["h", "i", " "]) f.handle(key);
		expect(f.handle("\r")).toBe("consumed");
		expect(seen).toEqual(["hi"]);
		expect(f.pending).toBe(false);
	});

	test("an empty body is a dismissal, and Esc closes without submitting", () => {
		const seen: string[] = [];
		const { field: f } = field();
		f.askLine("Name it", (text) => seen.push(text));
		f.handle("\x1b");
		expect(seen).toEqual([]);
		expect(f.pending).toBe(false);
	});
});

describe("the footer row", () => {
	test("is the field being typed into, then the question, then nothing", () => {
		const { field: f } = field();
		expect(f.line(fakeTheme, 40)).toBeUndefined();
		f.askLine("Name it", () => {});
		expect(f.line(fakeTheme, 40) ?? "").toContain("Name it");
		f.handle("\x1b");
		f.ask("Delete this? y/N", () => {});
		expect(f.line(fakeTheme, 40) ?? "").toContain("Delete this? y/N");
		f.handle("n");
		expect(f.line(fakeTheme, 40)).toBeUndefined();
	});

	test("never draws wider than the row it was given", () => {
		const { field: f } = field();
		f.askLine("Name it", () => {});
		// Columns, not characters: the theme paints between the words and the caret is a private
		// sequence, so a string length here would measure the escape codes instead of the row.
		for (const width of [1, 8, 40]) {
			expect(visibleWidth(f.line(fakeTheme, width) ?? "")).toBeLessThanOrEqual(width);
		}
	});
});

describe("asking", () => {
	test("repaints when a question opens and when one settles", () => {
		const { field: f, renders } = field();
		f.ask("Delete this? y/N", () => {});
		const afterAsk = renders();
		f.handle("y");
		expect(afterAsk).toBeGreaterThan(0);
		expect(renders()).toBeGreaterThan(afterAsk);
	});
});

/** A minimal editor: what the field needs to see, and what a screen hands in. */
function editor(): {
	component: { focused: boolean; render(width: number): string[]; handleInput(data: string): void };
	keys: () => string;
} {
	let keys = "";
	const component = {
		focused: false,
		render: (width: number): string[] => [`buffer ${keys}`.slice(0, width)],
		handleInput: (data: string): void => {
			keys += data;
		},
	};
	return { component, keys: () => keys };
}

describe("a multi-line editor", () => {
	test("takes every key but Esc, which leaves the edit rather than the screen", () => {
		const { field: f } = field();
		const e = editor();
		f.edit(e.component, () => {});
		expect(f.editing).toBe(true);
		expect(f.pending).toBe(true);
		expect(e.component.focused).toBe(true);
		f.handle("a");
		f.handle("b");
		expect(e.keys()).toBe("ab");
		// Esc is the field's, not the list's: the innermost thing open is the edit.
		expect(f.handle("\x1b")).toBe("consumed");
	});

	test("hands the body back to the screen when it closes, and drops the focus flag", () => {
		const { field: f } = field();
		const e = editor();
		f.edit(e.component, () => {});
		expect(f.openEditor).toBe(e.component);
		f.closeEdit();
		expect(f.editing).toBe(false);
		expect(f.openEditor).toBeUndefined();
		expect(e.component.focused).toBe(false);
	});

	test("is the mode the keys reach, so a key cannot fall past it to the list", () => {
		const { field: f } = field();
		const e = editor();
		f.edit(e.component, () => {});
		f.handle("y");
		expect(e.keys()).toBe("y");
		expect(f.editing).toBe(true);
	});
});
