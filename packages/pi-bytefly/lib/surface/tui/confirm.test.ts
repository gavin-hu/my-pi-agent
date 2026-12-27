/**
 * The y/N confirmation layer: `y`/`Y` accepts, `n`/`N`/Escape/`q` dismisses, and
 * every other key — `Enter` included — leaves the question pending.
 */

import { describe, expect, test } from "bun:test";
import { ConfirmState } from "./confirm.ts";

function asked(): { state: ConfirmState; accepted: string[] } {
	const state = new ConfirmState();
	const accepted: string[] = [];
	state.ask("Stop j1? y/N", () => accepted.push("yes"));
	return { state, accepted };
}

describe("ConfirmState", () => {
	test("accepts on y and Y and runs the request once", () => {
		for (const key of ["y", "Y"]) {
			const { state, accepted } = asked();
			expect(state.resolve(key)).toBe("accept");
			expect(accepted).toEqual(["yes"]);
			expect(state.pending).toBeUndefined();
		}
	});

	test("dismisses on n, N, Escape and q without accepting", () => {
		for (const key of ["n", "N", "\u001b", "q"]) {
			const { state, accepted } = asked();
			expect(state.resolve(key)).toBe("dismiss");
			expect(accepted).toEqual([]);
			expect(state.pending).toBeUndefined();
		}
	});

	test("leaves Enter and stray keys pending so neither answers the question", () => {
		const { state, accepted } = asked();
		for (const key of ["\r", "\n", "j", "k", " ", "c"]) {
			expect(state.resolve(key)).toBeUndefined();
			expect(accepted).toEqual([]);
			expect(state.pending).toBeDefined();
		}
		expect(state.resolve("y")).toBe("accept");
		expect(accepted).toEqual(["yes"]);
	});

	test("resolves nothing when no request is open, and clear drops the question", () => {
		const idle = new ConfirmState();
		expect(idle.resolve("y")).toBeUndefined();

		const { state, accepted } = asked();
		state.clear();
		expect(state.pending).toBeUndefined();
		expect(state.resolve("y")).toBeUndefined();
		expect(accepted).toEqual([]);
	});
});
