/**
 * The note composer: where the note goes, what kind it is, and how the reader left it.
 *
 * Driven directly, like the review screen: no terminal, no clock. The cases are about the three
 * fields the header offers and the three exits the footer names — `Enter` adds, `Esc` puts the pen
 * down and keeps the words, `Ctrl+C` hands the review's own interrupt back — because those are the
 * rules a reader meets and the ones a later change is most likely to break.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { REVIEW_TUI } from "../../../../../test/helpers/plan-view.ts";
import { NoteComposer, type NoteComposerOptions, type NoteComposerResult } from "./note-composer.ts";

/** The sections the screen would hand it, in document order. */
const PLACES = [
	{ id: "outcome", title: "Goal" },
	{ id: "steps", title: "Steps" },
	{ id: "risks", title: "Risks" },
];

const TAB = "\t";
const LEFT = "\x1b[D";
const RIGHT = "\x1b[C";
const ENTER = "\r";
const ESCAPE = "\x1b";
const CTRL_C = "\x03";

/** One composer over `options`, recording what it closed with. */
function composer(options: Partial<NoteComposerOptions> = {}) {
	const closed: NoteComposerResult[] = [];
	let renders = 0;
	const component = new NoteComposer({
		theme: fakeTheme,
		places: PLACES,
		place: "steps",
		requestRender: () => {
			renders += 1;
		},
		onClose: (result) => closed.push(result),
		...options,
	});
	return { component, closed, renders: () => renders };
}

/** Feed the composer a run of keys, as the terminal delivers them. */
function press(component: NoteComposer, ...keys: string[]): void {
	for (const key of keys) component.handleInput(key);
}

describe("the note composer", () => {
	test("opens at the place it was handed, on the kind the web's composer also starts on", () => {
		const { component, closed } = composer();
		const head = component.render(80)[0] ?? "";

		expect(head).toContain("Note");
		expect(head).toContain("Steps");
		expect(head).toContain("note");

		press(component, ENTER);
		expect(closed[0]?.note).toEqual({ place: "steps", kind: "note", body: "" });
	});

	test("Tab walks the fields and the arrows change the one with the focus", () => {
		const { component, closed, renders } = composer();
		press(component, TAB, RIGHT, TAB, RIGHT, ENTER);

		expect(closed.at(-1)?.note).toMatchObject({ place: "risks", kind: "refine" });
		// Every field change repaints: a header that moved without a frame would be invisible.
		expect(renders()).toBeGreaterThan(0);
	});

	test("a place steps both ways and wraps, so one key reaches every section", () => {
		const { component, closed } = composer({ place: "outcome" });
		// Backwards from the first section lands on the last, which is the only way `←` can tell a
		// reader the ring is a ring.
		press(component, TAB, LEFT, ENTER);
		expect(closed.at(-1)?.note.place).toBe("risks");
	});

	test("a typed body is what the note carries, with no terminal handle to draw through", () => {
		const { component, closed } = composer();
		for (const key of "name the ceiling") {
			component.handleInput(key === " " ? " " : key);
		}
		press(component, ENTER);

		expect(closed.at(-1)).toEqual({
			action: "add",
			note: { place: "steps", kind: "note", body: "name the ceiling" },
		});
	});

	test("an empty body on Enter is an empty note, which the screen reads as a delete", () => {
		const { component, closed } = composer();
		press(component, ENTER);

		expect(closed.at(-1)?.action).toBe("add");
		expect(closed.at(-1)?.note.body).toBe("");
	});

	test("Esc in a header field returns to the words, and Esc in the words puts the pen down", () => {
		const { component, closed } = composer({ text: "half written" });
		press(component, TAB, ESCAPE);
		expect(closed).toEqual([]);

		component.handleInput(ESCAPE);
		expect(closed.at(-1)).toEqual({
			action: "hold",
			note: { place: "steps", kind: "note", body: "half written" },
		});
	});

	test("Ctrl+C hands back the review's interrupt, whatever field has the focus", () => {
		const { component, closed } = composer();
		press(component, TAB, CTRL_C);

		expect(closed.at(-1)?.action).toBe("interrupt");
	});

	test("draws inside the width it is given, header and body alike", () => {
		const { component } = composer({ text: "a note long enough to wrap at any of these widths" });
		for (const width of [80, 40, 20, 8, 4, 1]) {
			for (const line of component.render(width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("draws through the terminal's editor when it has one", () => {
		const { component, closed } = composer({ tui: REVIEW_TUI });
		press(component, "h", "i", ENTER);

		expect(closed.at(-1)?.note.body).toBe("hi");
	});
});
