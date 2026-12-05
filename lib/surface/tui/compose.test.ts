/**
 * The footer's one-line field: what Enter, Escape and an empty body do, and that a letter typed
 * into an open field can never reach the list under it.
 *
 * The class is the subject; a screen that opens one is covered by its own suite.
 */

import { describe, expect, test } from "bun:test";
import { ComposeState } from "./compose.ts";

/** One open field, with what it submitted recorded. */
function field(prompt = "reply to backend:"): { state: ComposeState; bodies: string[] } {
	const bodies: string[] = [];
	const state = new ComposeState();
	state.ask({ prompt, submit: (text) => bodies.push(text) });
	return { state, bodies };
}

describe("the footer's field", () => {
	test("hands back the typed body, trimmed, and closes", () => {
		const { state, bodies } = field();
		expect(state.resolve("h")).toBe("edit");
		expect(state.resolve("i")).toBe("edit");
		expect(state.resolve(" ")).toBe("edit");
		expect(state.resolve("\r")).toBe("submit");
		expect(bodies).toEqual(["hi"]);
		expect(state.pending).toBeUndefined();
	});

	test("drops the field on escape without submitting", () => {
		const { state, bodies } = field();
		state.resolve("x");
		expect(state.resolve("\x1b")).toBe("dismiss");
		expect(bodies).toEqual([]);
		expect(state.pending).toBeUndefined();
	});

	test("treats an empty body as a dismissal, not a question a verb must guard", () => {
		const { state, bodies } = field();
		expect(state.resolve("\r")).toBe("dismiss");
		expect(bodies).toEqual([]);
		expect(state.pending).toBeUndefined();
	});

	test("claims every key while it is open, so nothing typed reaches the screen", () => {
		const { state } = field();
		// The keys a list would read as acts: a verb must not see one of them while the field is up.
		for (const key of ["x", "c", "m", "\t", "j", "k", "q"]) expect(state.resolve(key)).toBe("edit");
		expect(state.pending).toBeDefined();
	});

	test("renders the prompt with the body on its one line", () => {
		const { state } = field();
		expect(state.render(80)).toContain("reply to backend:");
		state.resolve("y");
		expect(state.render(80)).toContain("y");
	});

	test("a resolve with no request open dismisses rather than throwing", () => {
		const state = new ComposeState();
		expect(state.resolve("a")).toBe("dismiss");
		expect(state.render(20)).toBe("");
	});
});
