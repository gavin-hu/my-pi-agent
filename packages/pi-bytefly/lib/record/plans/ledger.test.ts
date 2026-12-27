/**
 * The ledger's codec: what a plan's machine block says, and what it refuses to say.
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
	MAX_QUOTE_LENGTH,
	type PlanLedger,
	type PlanNote,
	readLedger,
	renderLedger,
} from "./ledger.ts";

const SECTIONS = { steps: "9e3b7d1", outcome: "3f9a1c2" };

const LEDGER: PlanLedger = {
	schema: LEDGER_SCHEMA,
	id: 231,
	revision: 2,
	sections: SECTIONS,
	approved: { at: "2026-12-03T02:59:50.816Z", by: "gavin", sections: SECTIONS },
	closed: { at: "2026-12-03T18:20:00.000Z", by: "gavin", unproven: ["a1b2c3d"] },
	deviations: [
		{
			section: "steps",
			step: 3,
			did: "left the capture to the reviewer",
			because: "the 429 line prints a timestamp that would always differ",
		},
	],
};

const BODY = "# Add rate limiting\n\n## Goal\nThe API answers 429.\n";

/** A whole ledger plan file. */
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
		const text = renderLedger({ ...LEDGER, sections: { outcome: "3f9a1c2", steps: "9e3b7d1" } });
		expect(text.indexOf('"outcome"')).toBeLessThan(text.indexOf('"steps"'));
	});

	test("an absent `by` is absent, not null", () => {
		const text = renderLedger({
			...LEDGER,
			approved: { at: LEDGER.approved?.at ?? "", sections: SECTIONS },
			closed: { at: "2026-12-03T18:20:00.000Z", unproven: ["a1b2c3d"] },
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

/** One note as the review page files one: a section, the words it quotes, and what it says. */
const NOTE: PlanNote = { at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say what the 429 answers" };

describe("the notes a review files", () => {
	test("a note round trips with its instant, section, quote, text and settlement", () => {
		const written = renderLedger({
			...LEDGER,
			notes: [
				NOTE,
				{
					at: "2026-12-09T10:01:00.000Z",
					section: "risks",
					quote: "the burst",
					text: "name the ceiling",
					resolved: true,
				},
			],
		});
		const read = readLedger(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.notes).toEqual([
			NOTE,
			{
				at: "2026-12-09T10:01:00.000Z",
				section: "risks",
				quote: "the burst",
				text: "name the ceiling",
				resolved: true,
			},
		]);
	});

	test("a draft round trips, and a sent note writes no key at all", () => {
		const written = renderLedger({ ...LEDGER, notes: [{ ...NOTE, draft: true }] });
		expect(written).toContain('"draft": true');
		const read = readLedger(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.notes).toEqual([{ ...NOTE, draft: true }]);
		// The compatibility bar: a sent note's bytes are the bytes they always were.
		expect(renderLedger({ ...LEDGER, notes: [NOTE] })).not.toContain('"draft"');
	});

	test("a plan with no notes writes no key, so a build without the key still opens it", () => {
		expect(renderLedger(LEDGER)).not.toContain('"notes"');
		expect(renderLedger({ ...LEDGER, notes: [] })).not.toContain('"notes"');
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
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "outcome" }],\n  "deviations": [',
			),
		);
		expect(error.message).toContain("`notes[0].text`");
	});

	test("a note naming something that is not a section is refused by the ids it may name", () => {
		const error = refusalOf(
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "design", "text": "x" }],\n  "deviations": [',
			),
		);
		expect(error.message).toContain("`notes[0].section` is not a section");
		expect(error.message).toContain("outcome");
	});

	test("an instant the ledger cannot read is refused, because a note is ordered by it", () => {
		const error = refusalOf(
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "yesterday", "section": "outcome", "text": "x" }],\n  "deviations": [',
			),
		);
		expect(error.message).toBe("`notes[0].at` is not an instant: yesterday");
	});

	test("a quote past the cap is refused, and one word inside it is not", () => {
		const long = "x".repeat(MAX_QUOTE_LENGTH + 1);
		const refused = refusalOf(
			plan().replace(
				'"deviations": [',
				`"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "outcome", "quote": "${long}", "text": "x" }],\n  "deviations": [`,
			),
		);
		expect(refused.message).toBe(`\`notes[0].quote\` is past ${MAX_QUOTE_LENGTH} characters`);
		const kept = readLedger(
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "outcome", "quote": "the burst", "text": "x" }],\n  "deviations": [',
			),
		);
		expect(kept.ok).toBe(true);
	});

	test("intent, scope and outcome round trip, and an older note still writes its five fields", () => {
		const written = renderLedger({
			...LEDGER,
			notes: [
				{
					at: "2026-12-09T10:02:00.000Z",
					section: "risks",
					text: "cut it to a sentence",
					intent: "refine",
					scope: "section",
				},
				{
					at: "2026-12-09T10:03:00.000Z",
					section: "outcome",
					text: "is the 429 a burst",
					intent: "ask",
					outcome: { state: "answered", rev: "rev-3" },
				},
				{
					at: "2026-12-09T10:04:00.000Z",
					section: "context",
					text: "name the ceiling",
					intent: "refine",
					scope: "plan",
					outcome: { state: "declined", rev: "rev-3", reason: "would drop the fallback path" },
				},
			],
		});
		const read = readLedger(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.notes).toEqual([
			{
				at: "2026-12-09T10:02:00.000Z",
				section: "risks",
				text: "cut it to a sentence",
				intent: "refine",
				scope: "section",
			},
			{
				at: "2026-12-09T10:03:00.000Z",
				section: "outcome",
				text: "is the 429 a burst",
				intent: "ask",
				outcome: { state: "answered", rev: "rev-3" },
			},
			{
				at: "2026-12-09T10:04:00.000Z",
				section: "context",
				text: "name the ceiling",
				intent: "refine",
				scope: "plan",
				outcome: { state: "declined", rev: "rev-3", reason: "would drop the fallback path" },
			},
		]);
		// A note from a build that wrote neither: the file it produces is the one this build wrote before.
		expect(renderLedger({ ...LEDGER, notes: [NOTE] })).toContain('"text": "say what the 429 answers"');
	});

	test("an intent this build does not know is refused by the three a note may carry", () => {
		const error = refusalOf(
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "outcome", "text": "x", "intent": "demand" }],\n  "deviations": [',
			),
		);
		expect(error.message).toBe("`notes[0].intent` must be one of: note, refine, ask");
	});

	test("an outcome that names no state is refused by the four a revision may leave", () => {
		const error = refusalOf(
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "outcome", "text": "x", "outcome": { "reason": "no" } }],\n  "deviations": [',
			),
		);
		expect(error.message).toBe("`notes[0].outcome` must name a state: applied, declined, answered, open");
	});

	test("an outcome naming something that is not a revision is refused, because a card prints it", () => {
		const error = refusalOf(
			plan().replace(
				'"deviations": [',
				'"notes": [{ "at": "2026-12-09T10:00:00.000Z", "section": "outcome", "text": "x", "outcome": { "state": "applied", "rev": "rev 3" } }],\n  "deviations": [',
			),
		);
		expect(error.message).toBe("`notes[0].outcome` must name the revision it came back in");
	});

	test("a ledger of another schema is refused, and the refusal names the command that re-writes it", () => {
		const error = refusalOf(plan().replace('"schema": 5', '"schema": 4'));
		expect(error.field).toBe("schema");
		expect(error.message).toContain("schema 4");
		expect(error.message).toContain("schema 5");
		expect(error.message).toContain("`plan write`");
	});
});

describe("what the ledger refuses", () => {
	test("a plan with no marker is no ledger plan at all", () => {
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

	test("a legacy card key is accepted for the compatibility window and dropped on the next write", () => {
		const legacy = plan().replace('"revision": 2,', '"revision": 2,\n  "card": "gavin#1183",');
		const read = readLedger(legacy);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger).toEqual(LEDGER);
		expect("card" in read.ledger).toBe(false);
		const migrated = renderLedger(read.ledger);
		expect(migrated).not.toContain('"card"');
		const reread = readLedger(migrated);
		expect(reread.ok).toBe(true);
		if (!reread.ok) return;
		expect(reread.ledger).toEqual(LEDGER);
	});

	test("a schema this build does not write is refused rather than guessed", () => {
		const error = refusalOf(plan().replace(`"schema": ${LEDGER_SCHEMA}`, '"schema": 2'));
		expect(error.field).toBe("schema");
		expect(error.message).toContain(`this build writes and reads schema ${LEDGER_SCHEMA}`);
	});

	test("a value that is not a 7-hex digest is named by its section", () => {
		const error = refusalOf(plan().replace('"steps": "9e3b7d1"', '"steps": "not-a-digest"'));
		expect(error.message).toContain("`sections.steps` is not a 7-hex digest");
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

	test("an unproven check is a claim digest, and a count is no longer read", () => {
		// A close named a position once; a position is re-pointed by any reorder, so schema 5 keeps
		// digests only and the refusal names the entry it could not read.
		const legacy = refusalOf(plan().replace('"unproven": [\n      "a1b2c3d"\n    ]', '"unproven": [\n      3\n    ]'));
		expect(legacy.message).toContain("`closed.unproven[0]` is not a 7-hex digest");
		// A digest is what every close writes: seven hex characters of the claim's words.
		const written = renderLedger({ ...LEDGER, closed: { at: "2026-12-03T18:20:00.000Z", unproven: ["a1b2c3d"] } });
		const read = readLedger(written);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.closed?.unproven).toEqual(["a1b2c3d"]);
		// A word that is not a digest is refused by the entry it sits in, not by the list.
		const wrong = refusalOf(plan().replace('"unproven": [\n      "a1b2c3d"\n    ]', '"unproven": ["the-first-one"]'));
		expect(wrong.message).toContain("`closed.unproven[0]` is not a 7-hex digest");
	});
});
