/**
 * The ledger's codec: what a schema-2 plan's machine block says, and what it refuses to say.
 *
 * The round trip is the load-bearing case — `renderLedger` writes only what `readLedger` reads —
 * and each refusal is pinned to its line and field, because the one person who reads this text is
 * the one repairing it. Two cases exist for a reason worth keeping: a `did` holding prose that
 * contains `-->` and `}`, because the closer is found last, and a truncated file, because a plan
 * cut off mid-write must refuse rather than read as a plan nobody approved.
 */

import { describe, expect, test } from "bun:test";
import {
	hasLedger,
	LEDGER_MARKER,
	LEDGER_SCHEMA,
	type PlanComment,
	type PlanLedger,
	readLedger,
	renderLedger,
} from "./ledger.ts";

const SECTIONS = { "0\u0000Approach": "9e3b7d1", "0\u0000Outcome": "3f9a1c2" };

const LEDGER: PlanLedger = {
	schema: LEDGER_SCHEMA,
	id: 231,
	card: "gavin#1183",
	revision: 2,
	sections: SECTIONS,
	approved: { at: "2026-12-03T02:59:50.816Z", by: "gavin", sections: SECTIONS },
	closed: { at: "2026-12-03T18:20:00.000Z", by: "gavin", unproven: [3] },
	deviations: [
		{
			section: "0\u0000Approach",
			step: 3,
			did: "left the capture to the reviewer",
			because: "the 429 line prints a timestamp that would always differ",
		},
	],
};

const BODY = "# Add rate limiting\n\n## Outcome\nThe API answers 429.\n";

/** A whole schema-2 plan file. */
function plan(ledger: PlanLedger = LEDGER): string {
	return `${BODY}\n${renderLedger(ledger)}`;
}

/** The refusal a text carries, or a failure saying it read cleanly. */
function refusalOf(text: string): { line: number; field?: string; message: string } {
	const read = readLedger(text);
	if (read.ok) throw new Error("expected a refusal, read cleanly");
	return read.error;
}

describe("the ledger's round trip", () => {
	test("a plan reads back as the ledger it was written with", () => {
		const read = readLedger(plan());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger).toEqual(LEDGER);
	});

	test("the marker's line is where the body ends", () => {
		const text = plan();
		const read = readLedger(text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(text.split("\n")[read.marker]).toBe(LEDGER_MARKER);
		expect(text.split("\n").slice(0, read.marker).join("\n").trimEnd()).toBe(BODY.trimEnd());
	});

	test("section keys are sorted, so the same ledger is the same bytes", () => {
		const text = renderLedger({ ...LEDGER, sections: { "0\u0000Outcome": "3f9a1c2", "0\u0000Approach": "9e3b7d1" } });
		expect(text.indexOf("Approach")).toBeLessThan(text.indexOf("Outcome"));
	});

	test("an absent `by` is absent, not null", () => {
		const text = renderLedger({
			...LEDGER,
			approved: { at: LEDGER.approved?.at ?? "", sections: SECTIONS },
			closed: { at: "2026-12-03T18:20:00.000Z", unproven: [3] },
		});
		expect(text).not.toContain('"by"');
		const read = readLedger(text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.approved?.by).toBeUndefined();
		expect(read.ledger.closed?.by).toBeUndefined();
	});

	test("a deviation's prose may hold `-->` and `}`", () => {
		const text = renderLedger({
			...LEDGER,
			deviations: [{ did: "wrote --> and } into a note", because: "the plan says so" }],
		});
		const read = readLedger(text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.deviations[0]?.did).toBe("wrote --> and } into a note");
	});

	test("a plan with no deviations and no approval round trips", () => {
		const bare: PlanLedger = { schema: LEDGER_SCHEMA, revision: 1, sections: SECTIONS, deviations: [] };
		const read = readLedger(plan(bare));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger).toEqual(bare);
	});
});

/** A field note as the review page writes one. */
const NOTE: PlanComment = { field: "outcome", author: "lily", text: "say what the 429 answers" };

describe("the notes a review page writes", () => {
	test("a note round trips with its field, author and text, and its index and settlement", () => {
		const written = renderLedger({
			...LEDGER,
			comments: [NOTE, { field: "checks", index: 2, author: "lily", text: "too vague", resolved: true }],
		});
		const read = readLedger(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.comments).toEqual([
			NOTE,
			{ field: "checks", index: 2, author: "lily", text: "too vague", resolved: true },
		]);
	});

	test("a plan with no notes writes no key, so a build without the key still opens it", () => {
		// The compat guarantee the card states: only a note-carrying file is refused elsewhere.
		expect(renderLedger(LEDGER)).not.toContain('"comments"');
		expect(renderLedger({ ...LEDGER, comments: [] })).not.toContain('"comments"');
	});

	test("a key this build does not list is refused by its name, and nothing is rewritten", () => {
		// What an older build answers a note-carrying plan with: it names the key and reads nothing.
		const text = plan().replace('"revision": 2,', '"revision": 2,\n  "unread": [],');
		const error = refusalOf(text);
		expect(error.field).toBe("unread");
		expect(error.message).toBe("the ledger has no `unread`");
	});

	test("a note with no text is refused at its own index", () => {
		const error = refusalOf(
			plan().replace('"deviations": [', '"comments": [{ "field": "outcome", "author": "lily" }],\n  "deviations": ['),
		);
		expect(error.message).toContain("`comments[0].text`");
	});
});

describe("what the ledger refuses", () => {
	test("a plan with no marker is no schema-2 plan at all", () => {
		expect(hasLedger(BODY)).toBe(false);
		expect(refusalOf(BODY).message).toContain("has no ledger");
	});

	test("a ledger the write cut off is refused, not read", () => {
		// The marker's own line ends in `-->`, so the closer to cut is the one on its own line.
		const text = plan().replace(/\n-->[\s\S]*$/, "");
		expect(text).toContain(LEDGER_MARKER);
		expect(refusalOf(text).message).toContain("not closed");
	});

	test("an unreadable JSON body is refused at the line the block opens on", () => {
		const text = plan().replace('"revision": 2,', '"revision": 2,,');
		const error = refusalOf(text);
		expect(error.message).toContain("not readable JSON");
		expect(text.split("\n")[error.line - 1]).toBe("{");
	});

	test("an unknown key is named against the list, on its own line", () => {
		const text = plan().replace('"revision": 2,', '"revision": 2,\n  "promise": "abc",');
		const error = refusalOf(text);
		expect(error.field).toBe("promise");
		expect(error.message).toBe("the ledger has no `promise`");
		expect(text.split("\n")[error.line - 1]).toBe('  "promise": "abc",');
	});

	test("a schema this build does not write is refused rather than guessed", () => {
		const error = refusalOf(plan().replace(`"schema": ${LEDGER_SCHEMA}`, '"schema": 3'));
		expect(error.field).toBe("schema");
		expect(error.message).toContain("this build writes and reads schema 2");
	});

	test("a value that is not a 7-hex digest is named by its section", () => {
		const error = refusalOf(plan().replace('"0\\u0000Approach": "9e3b7d1"', '"0\\u0000Approach": "not-a-digest"'));
		expect(error.message).toContain("`sections.0\u0000Approach` is not a 7-hex digest");
	});

	test("an approval with no instant is refused at its own field", () => {
		const error = refusalOf(plan().replace('"at": "2026-12-03T02:59:50.816Z",', ""));
		expect(error.message).toContain("`approved.at`");
		expect(error.field).toBe("approved");
	});

	test("a revision that is not a positive integer is refused", () => {
		const error = refusalOf(plan().replace('"revision": 2', '"revision": 0'));
		expect(error.field).toBe("revision");
		expect(error.message).toContain("positive integer");
	});

	test("an unproven check is a claim digest now, and a count written before them still reads", () => {
		// A legacy close named positions; the format reads one so a stored plan stays readable, and
		// refuses a count nobody could have meant.
		const legacy = refusalOf(plan().replace('"unproven": [\n      3\n    ]', '"unproven": [0]'));
		expect(legacy.message).toContain("`closed.unproven[0]` must be a positive integer");
		// A digest is what every close writes from here: seven hex characters of the claim's words.
		const written = renderLedger({ ...LEDGER, closed: { at: "2026-12-03T18:20:00.000Z", unproven: ["a1b2c3d"] } });
		const read = readLedger(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.closed?.unproven).toEqual(["a1b2c3d"]);
		// A word that is neither is refused by the field it sits in, not by the list.
		const wrong = refusalOf(plan().replace('"unproven": [\n      3\n    ]', '"unproven": ["the-first-one"]'));
		expect(wrong.message).toContain("`closed.unproven[0]` is not a 7-hex digest");
	});
});
