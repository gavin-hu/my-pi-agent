/**
 * The field layer: an open editor owns every key, and Esc gives the keyboard back even
 * when the screen's cancel callback only cleans up its own state.
 */

import { describe, expect, test } from "bun:test";
import { Field, type FieldEditor } from "./field.ts";

function editor(): FieldEditor & { keys: string[] } {
	const keys: string[] = [];
	return {
		focused: false,
		keys,
		render: () => [],
		handleInput(data: string) {
			keys.push(data);
		},
	};
}

describe("Field editor", () => {
	test("claims every key while open and drops focus and ownership on Esc itself", () => {
		let renders = 0;
		const field = new Field(() => {
			renders += 1;
		});
		const open = editor();
		let cancelled = 0;
		field.edit(open, () => {
			cancelled += 1;
		});
		expect(open.focused).toBe(true);
		expect(field.editing).toBe(true);
		expect(field.pending).toBe(true);

		expect(field.handle("j")).toBe("consumed");
		expect(open.keys).toEqual(["j"]);
		expect(field.editing).toBe(true);

		expect(field.handle("\u001b")).toBe("consumed");
		expect(cancelled).toBe(1);
		expect(field.editing).toBe(false);
		expect(field.pending).toBe(false);
		expect(open.focused).toBe(false);

		// Keys reach the list again, not the closed editor.
		expect(field.handle("j")).toBe("none");
		expect(open.keys).toEqual(["j"]);
		expect(renders).toBeGreaterThan(0);
	});
});
