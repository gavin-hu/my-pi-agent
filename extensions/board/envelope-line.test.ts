/**
 * The one line a narrowed session reads: the cause, and the write that widens the set.
 *
 * The sentences are the card (#1157). What these cases hold is that each state names a move the
 * gates accept, that none of them names the missing verb — the set is the policy's, and a verb
 * list here would drift from it — and that the longest of them is the ceiling `context.ts` fits
 * to, so a longer clause moves the number in the same commit.
 */

import { describe, expect, test } from "bun:test";
import { type EnvelopeNotice, envelopeLine, MAX_ENVELOPE_CHARS } from "./envelope-line.ts";

/** The longest notice the words can make: a five-digit ref, and a roster name at its 20-character cap. */
const LONGEST: EnvelopeNotice = { kind: "release", id: "12345", owner: "w".repeat(20) };

describe("the line a narrowed session reads", () => {
	test("names the card this session should move", () => {
		expect(envelopeLine({ kind: "move", id: "1157" })).toBe(
			"narrowed: no `execute` card of yours — `card move 1157 lane: execute` widens it.",
		);
	});

	test("names the peer's card to free, and its owner twice", () => {
		const line = envelopeLine({ kind: "release", id: "1152", owner: "sam" });
		expect(line).toContain("#1152 is in `execute` but held by sam");
		expect(line).toContain("`card release 1152 from: sam`, then take it");
	});

	test("names both verbs when nothing is held", () => {
		const line = envelopeLine({ kind: "take" });
		expect(line).toContain("`card take <id>`");
		expect(line).toContain("`card move <id> lane: execute`");
	});

	test("says the move, never the tool the harness could not find", () => {
		const notices: EnvelopeNotice[] = [
			{ kind: "move", id: "1157" },
			{ kind: "release", id: "1152", owner: "sam" },
			{ kind: "take" },
		];
		for (const notice of notices) {
			const line = envelopeLine(notice);
			expect(line.startsWith("narrowed: ")).toBe(true);
			expect(line).not.toContain("Tool");
			expect(line).not.toContain("bash");
		}
	});

	test("names the host's door for a set that came back short with the card held", () => {
		// Not a narrow (#1156): the session already holds the `execute` card, so no card write lifts it —
		// the host's `defaultTools` is the one door that adds a tool no extension remembers hiding.
		const line = envelopeLine({ kind: "tools" });
		expect(line).toContain("`bash` is not active");
		expect(line).toContain("`defaultTools`");
		expect(line).not.toContain("/tools");
		expect(line.startsWith("narrowed: ")).toBe(false);
		expect(line.length).toBeLessThanOrEqual(MAX_ENVELOPE_CHARS);
	});

	test("the longest notice is the ceiling, so a longer clause moves the number", () => {
		expect(envelopeLine(LONGEST).length).toBe(MAX_ENVELOPE_CHARS);
	});
});
