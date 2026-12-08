/**
 * The carry: where a comment the reader has not saved belongs in the plan that replaced theirs.
 *
 * Both islands are in the page's hands — the one it renders and the one the server just sent — so
 * the rule is a lookup over two block lists, and this suite drives it with plain data: no browser,
 * no server, and no storage. The flags it answers are what the card reads to say "moved", which is
 * the difference between a comment carried and a comment silently slipped onto other text.
 */

import { describe, expect, test } from "bun:test";
import type { IslandBlock } from "./web-blocks.ts";
import { carryNotes } from "./web-draft.ts";

/** One block, as the island carries it: a start line, a kind, and its own source lines. */
function block(start: number, text: string, kind = "paragraph"): IslandBlock {
	return { start, kind, lines: text.split("\n") };
}

const PLAN = [block(0, "Hello."), block(2, "Rollout is staged."), block(4, "Limits are ten a minute.")];

const note = (anchor: number, comment = "a thought"): { anchor: number; comment: string; moved?: boolean } => ({
	anchor,
	comment,
});

describe("carrying a draft onto the plan that replaced it", () => {
	test("keeps every note on its own words when nothing above it changed", () => {
		// The words are the evidence, not the line: a note keeps its block because the block kept
		// its text, and nothing is marked.
		const carried = carryNotes(PLAN, PLAN, [note(2), note(4)]);
		expect(carried.map((entry) => entry.anchor)).toEqual([2, 4]);
		expect(carried.every((entry) => entry.moved !== true)).toBe(true);
	});

	test("follows a block that only moved down the page", () => {
		// A paragraph inserted above pushes the lines down without changing a word, so the note
		// follows its text to the new line and is not marked: it still sits on what it was about.
		const next = [block(0, "A new opening."), block(2, "Hello."), block(4, "Rollout is staged.")];
		const carried = carryNotes(PLAN, next, [note(2)]);
		expect(carried[0]?.anchor).toBe(4);
		expect(carried[0]?.moved).toBeUndefined();
	});

	test("marks a note whose block was reworded, and leaves it on the nearest block", () => {
		// The words it was written on are gone, so where it sits is this page's guess and the card
		// says so — a note that slid to different text without a word is worse than one that says it
		// moved.
		const next = [block(0, "Hello."), block(2, "Rollout is staged in three phases now.")];
		const carried = carryNotes(PLAN, next, [note(2)]);
		expect(carried[0]?.anchor).toBe(2);
		expect(carried[0]?.moved).toBe(true);
	});

	test("puts a note on a deleted section's nearest surviving block above it", () => {
		// A section the model removed cannot keep its comment: the note goes to the last block that
		// was above it, which is where the reader was reading, and is marked.
		const next = [block(0, "Hello."), block(2, "Rollout is staged.")];
		const carried = carryNotes(PLAN, next, [note(4)]);
		expect(carried[0]?.anchor).toBe(2);
		expect(carried[0]?.moved).toBe(true);
	});

	test("matches two identical blocks in document order", () => {
		// A plan with one step repeated is two places to comment, and the second note belongs to the
		// second copy: a map from text to a single line would stack both on one step.
		const twice = [block(0, "- [ ] run it"), block(2, "- [ ] run it")];
		const carried = carryNotes(twice, twice, [note(0), note(2)]);
		expect(carried.map((entry) => entry.anchor)).toEqual([0, 2]);
	});

	test("keeps the anchor when the plan has no content block left", () => {
		// Nothing to place it on and nothing to say it moved to: the note keeps the line it had, and
		// is marked so the card does not read as if the plan still holds what it named.
		const carried = carryNotes(PLAN, [block(0, "", "blank")], [note(4)]);
		expect(carried[0]?.anchor).toBe(4);
		expect(carried[0]?.moved).toBe(true);
	});

	test("keeps every other field of a note, and a moved flag it already had", () => {
		// The page posts back the annotation it was handed, flags included: a carry that dropped
		// `resolved` or an author would rewrite the note on the way past.
		const carried = carryNotes(PLAN, PLAN, [
			{ anchor: 0, comment: "why?", quote: "Hello.", resolved: true, moved: true, author: "alice" },
		]);
		expect(carried[0]).toEqual({
			anchor: 0,
			comment: "why?",
			quote: "Hello.",
			resolved: true,
			moved: true,
			author: "alice",
		});
		// A note that had to be placed keeps the mark even when its words turn up again.
		expect(carryNotes(PLAN, PLAN, [{ anchor: 2, moved: true }])[0]?.moved).toBe(true);
	});

	test("carries a field with no words of its own, which is how a composer's place travels", () => {
		// The composer is not a comment yet: the page carries its anchor as a note with no comment,
		// so the field reopens where its block went rather than where it was.
		const next = [block(0, "A new opening."), block(2, "Hello.")];
		const carried = carryNotes(PLAN, next, [note(0, "")]);
		expect(carried[0]?.anchor).toBe(2);
	});
});
