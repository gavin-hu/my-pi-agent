/**
 * The seat's one sentence, held equal in its two homes.
 *
 * `lib/workflow/lead.ts` cannot import `lib/mode-entry.ts`: board's static graph is at its module
 * ceiling, so the gate ladder writes the sentence a second time and says so. That copy is only safe
 * while something proves it equal — which is this suite, and the reason the comment points here.
 */

import { describe, expect, test } from "bun:test";
import { modeRefusal } from "../../lib/mode-entry.ts";
import { seatCannot } from "../../lib/workflow/lead.ts";
import { LEAD_GUIDANCE } from "./runtime.ts";

describe("the seat's refusal", () => {
	test("reads the same in the gate ladder as in the mode table, for every action it names", () => {
		for (const action of [
			"taking a card",
			"opening `execute` on a card this session holds",
			"changing worktrees",
		]) {
			expect(seatCannot(action)).toBe(modeRefusal("lead", action));
		}
	});

	test("names the word that gives the seat back, never the one that takes it", () => {
		// A sentence naming `/lead` would name the way *in*: the door is two words, and the refusal has to
		// give the half that frees the session.
		expect(seatCannot("anything")).toContain("`/lead drop`");
		expect(LEAD_GUIDANCE).toContain("`/lead drop`");
	});
});
