/**
 * The one reason rule: one sentence per card, for the page's faces, the lead's queue, and
 * the transcript.
 *
 * The body is spliced into the browser bundle as source, so these cases also hold it to
 * that: self-contained, no imports, and answering from the card alone plus a formatter for
 * relative times.
 */

import { describe, expect, test } from "bun:test";
import { boardCard as cardFixture } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence, type SignRecord, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { REASON_FOR_JS, REASON_KINDS, reasonFor } from "./reason.ts";
import { heldSentence } from "../round/round-text.ts";

const NOW = 1_000_000;
/** The clock a caller supplies: the page passes its own, the transcript the snapshot's. */
const ago = (at: number): string => `${Math.round((NOW - at) / 60_000)}m`;

/** A sign a case states carries the evidence it was shown, as `readCard` stamps one: the digest covers
 * the four lines and the plan path, so a record written without it reads stale against its own card. */
function stamped(base: Card): Card {
	const promise = promiseEvidence(base);
	const sign = (record: SignRecord | undefined): SignRecord | undefined =>
		record === undefined || record.evidence !== undefined ? record : { ...record, evidence: promise };
	const contract = base.contract;
	const signed = contract?.approved === undefined ? contract : { ...contract, approved: sign(contract.approved) };
	return {
		...base,
		...(signed === undefined ? {} : { contract: signed }),
		...(base.review === undefined ? {} : { review: sign(base.review) }),
	};
}

function card(overrides: Partial<Card> = {}): Card {
	return stamped(cardFixture("4", { title: "feature", createdAt: NOW, updatedAt: NOW, ...overrides }));
}

const COMPLETE = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
const owner = { label: "billing-core" };

describe("reasonFor", () => {
	test("a pool card says its offer's age, or its last note, or nothing", () => {
		// The age rides as a stamp too: `at` is the moment, and `wording` is the same sentence
		// with the age left as a hole, which is what the page's ticker refills.
		expect(reasonFor(card({ offeredAt: NOW - 120_000 }), ago)).toEqual({
			kind: "offered",
			at: NOW - 120_000,
			wording: "offered {age} — nobody took it",
			text: "offered 2m ago — nobody took it",
		});
		// A card offered this second says "just now", never "now ago".
		expect(reasonFor(card({ offeredAt: NOW }), () => "now")).toEqual({
			kind: "offered",
			at: NOW,
			wording: "offered {age} — nobody took it",
			text: "offered just now — nobody took it",
		});
		expect(reasonFor(card({ notes: [{ by: "x", at: NOW, text: "start here" }] }), ago)).toEqual({
			kind: "note",
			text: "start here",
		});
		expect(reasonFor(card(), ago)).toBeUndefined();
	});

	test("a parked pool card says the reason it was set aside", () => {
		// The one line under a card is the whole of the park on the page, and it is why the reason is a
		// field rather than a note: a reader tells it apart from a card nobody has picked up yet.
		expect(reasonFor(card({ waiting: { why: "waiting on the release", by: "billing-lead", at: NOW } }), ago)).toEqual({
			kind: "shelved",
			text: "shelved — waiting on the release",
		});
	});

	test("a blocked card names the holder of the block, and whether a person's hand is on it", () => {
		expect(
			reasonFor(card({ lane: "blocked", owner, waiting: { why: "legal signs", by: "billing-core", at: NOW } }), ago),
		).toEqual({
			kind: "blocked",
			text: "held by billing-core (a session): legal signs",
		});
		// The brake reads in the sentence: a person's hold is the one park a session may not lift, and
		// a reader who cannot tell the two apart reaches for a verb that will refuse them.
		expect(
			reasonFor(
				card({ lane: "blocked", owner, waiting: { why: "legal signs", by: "gavin", at: NOW, person: true } }),
				ago,
			),
		).toEqual({ kind: "blocked", text: "held by gavin (a person): legal signs" });
		expect(reasonFor(card({ lane: "blocked", owner }), ago)?.text).toBe("blocked, with nothing recorded");
	});

	test("a blocked card with no block record prints no note", () => {
		// The sentence is the card's block, not its history (#1327): a note is any length at all, and
		// this line is one row on a page. A card whose record lost its block says exactly that.
		expect(
			reasonFor(card({ lane: "blocked", owner, notes: [{ by: "x", at: 1, text: "updated the fixture" }] }), ago),
		).toEqual({ kind: "blocked", text: "blocked, with nothing recorded" });
	});

	test("a plan card names the missing contract line, then the approval it needs", () => {
		expect(
			reasonFor(card({ lane: "plan", owner, contract: { goal: "g", acceptance: "", scopeOut: "" } }), ago),
		).toEqual({
			kind: "contract",
			text: "no contract yet — missing acceptance, scopeOut, verify",
		});
		expect(reasonFor(card({ lane: "plan", owner, contract: COMPLETE }), ago)).toEqual({
			kind: "approval",
			text: "contract ready — needs approval",
		});
		expect(
			reasonFor(
				card({ lane: "plan", owner, planPath: "p.md", contract: { ...COMPLETE, approved: { by: "lead", at: NOW } } }),
				ago,
			),
		).toEqual({
			kind: "approval",
			text: "contract approved by lead",
		});
		// A card planned before the artifact was required: `execute` refuses it, so the line
		// names the missing plan instead of the signature.
		expect(
			reasonFor(card({ lane: "plan", owner, contract: { ...COMPLETE, approved: { by: "lead", at: NOW } } }), ago),
		).toEqual({
			kind: "contract",
			text: "contract approved — no plan recorded",
		});
	});

	test("a plan card whose contract was re-worded asks for the pen again", () => {
		// The record survives a re-record (`mergedContract`) and the sign stops, so the sentence named a
		// signature the gate would refuse — the line #1532 was filed against (#1531 read it live).
		const signed = card({
			lane: "plan",
			owner,
			planPath: "p.md",
			contract: { ...COMPLETE, approved: { by: "lead", at: NOW } },
		});
		const reworded: Card = { ...signed, contract: { ...signed.contract, goal: "another promise" } as Card["contract"] };
		expect(reasonFor(reworded, ago)).toEqual({
			kind: "approval",
			text: "approved by lead — the wording changed, approve it again",
		});
	});

	test("an executing card says whether anybody has spot-checked it", () => {
		expect(reasonFor(card({ lane: "execute", owner }), ago)).toEqual({
			kind: "contract",
			text: "no plan recorded",
		});
		expect(reasonFor(card({ lane: "execute", owner, planPath: "p.md" }), ago)?.text).toBe(
			"executing — no spot-check yet",
		);
		const review = { by: "lead", at: NOW, evidence: promiseEvidence({ planPath: "p.md" }) };
		expect(reasonFor(card({ lane: "execute", owner, planPath: "p.md", review }), ago)).toEqual({
			kind: "review",
			text: "spot-checked by lead",
		});
	});

	test("an executing card whose promise changed reads as a spot-check to make again", () => {
		// A sign is a judgement about one promise: while the promise holds it speaks, and a changed line
		// or plan stops it. Nothing here compares a clock, so a note or a title never unstamps one.
		const signed = card({
			lane: "execute",
			owner,
			planPath: "p.md",
			contract: COMPLETE,
			review: { by: "gavin", at: NOW - 300_000, evidence: promiseEvidence({ contract: COMPLETE, planPath: "p.md" }) },
			log: [{ lane: "execute", at: NOW - 600_000, by: "billing-core" }],
		});
		expect(reasonFor({ ...signed, updatedAt: NOW - 240_000 }, ago)).toEqual({
			kind: "review",
			text: "spot-checked by gavin",
		});
		const changed = { ...signed, contract: { ...COMPLETE, goal: "a different promise" } };
		expect(reasonFor(changed, ago)).toEqual({
			kind: "review",
			text: "spot-checked by gavin — review again",
		});
	});

	test("an executing card a spot-check opened says the landing is what is left", () => {
		// The sign is a judgement about a run, and the landing is the push that records it — the one hand a
		// holder never has (#1746, #1747). So a sign that names its commit, branch and subject, on a card
		// nothing has landed, reads as the seat's move; the same card landed, or a sign with no run,
		// keeps the plain sentence, because `landOwed` is what the door would refuse on.
		const run = {
			cmd: "true",
			exit: 0,
			at: NOW - 300_000,
			root: "/tree",
			branch: "worktree-one",
			sha: "1".repeat(40),
			subject: "merge(team): the row says what is left (#856)",
		};
		const signed = card({
			lane: "execute",
			owner,
			planPath: "p.md",
			contract: COMPLETE,
			review: {
				by: "gavin",
				at: NOW - 300_000,
				verified: run,
				evidence: promiseEvidence({ contract: COMPLETE, planPath: "p.md" }),
			},
		});
		expect(reasonFor(signed, ago)).toEqual({ kind: "review", text: "spot-checked by gavin — ready to land" });
		expect(reasonFor({ ...signed, landed: { sha: "2".repeat(40), at: NOW } }, ago)).toEqual({
			kind: "review",
			text: "spot-checked by gavin",
		});
	});

	test("an executing card says who waived its spot-check, and that it is not a spot-check", () => {
		// A waiver is a close somebody decided rather than a look somebody took, so the line names the
		// reason and wears the muted `waived` kind: nothing is waiting on the lead.
		const waived = card({
			lane: "execute",
			owner,
			planPath: "p.md",
			contract: COMPLETE,
			review: {
				by: "billing-lead",
				at: NOW - 300_000,
				byInstruction: "the merge is the proof",
				evidence: promiseEvidence({ contract: COMPLETE, planPath: "p.md" }),
			},
		});
		expect(reasonFor(waived, ago)).toEqual({ kind: "waived", text: "waived by billing-lead — the merge is the proof" });
		// And a waiver the card outgrew asks the pen again, which is a gate and reads as one.
		const changed = { ...waived, contract: { ...COMPLETE, goal: "a different promise" } };
		expect(reasonFor(changed, ago)).toEqual({
			kind: "review",
			text: "waived by billing-lead — waive it again, or spot-check it",
		});
	});

	test("a finished card says whether the gate was asked, and leaves its holder to the meta line", () => {
		// The holder is on the face's last line and in the listing's own column, so the sentence does not
		// name it again: a closed card read the same name twice, two lines apart.
		expect(reasonFor(card({ lane: "done", owner, review: { by: "lead", at: NOW } }), ago)).toEqual({
			kind: "done",
			text: "✓ done",
		});
		// And it says the same for a card closed with nobody to name, which is the shape a release before a
		// landing leaves: the sentence has no holder clause to lose.
		expect(reasonFor(card({ lane: "done", review: { by: "lead", at: NOW } }), ago)).toEqual({
			kind: "done",
			text: "✓ done",
		});
		// A close the gate was not asked for says so: pinned to the sign rather than to the lane,
		// because every finished card is in the lane and only this one was closed by instruction.
		expect(
			reasonFor(
				card({ lane: "done", owner, review: { by: "you", at: NOW, byInstruction: "closed on my instruction" } }),
				ago,
			),
		).toEqual({ kind: "done", text: "✓ done · closed by instruction" });
	});
});

describe("REASON_FOR_JS", () => {
	test("is the same body, safe to splice into the page's bundle", () => {
		expect(REASON_FOR_JS).toBe(String(reasonFor));
	});

	test("answers what the module answers, with no imports to reach for", () => {
		// The helpers the body asks are passed in as the page holds them: a var in the fragment's own
		// scope, spliced from the same module bodies `client.ts` hands it.
		const browser = new Function("speaks", "heldSentence", `return (${REASON_FOR_JS});`)(speaks, heldSentence) as (
			card: Card,
			ago: (at: number) => string,
		) => { kind: string; text: string } | undefined;
		const blocked = card({ lane: "blocked", owner, waiting: { why: "legal signs", by: "billing-core", at: NOW } });
		expect(browser(blocked, ago)).toEqual(reasonFor(blocked, ago));
		for (const kind of REASON_KINDS) expect(typeof kind).toBe("string");
	});
});

describe("a plan that is gone", () => {
	test("outranks the spot-check in execute: a card that cannot land is not a card to sign", () => {
		const executing = card({ lane: "execute", owner, planPath: "/plans/x.md" });
		expect(reasonFor({ ...executing, planGone: true }, ago)).toEqual({
			kind: "contract",
			text: "its plan is gone — move it back to plan, then record it again",
		});
		// The same card with its plan in the store keeps the sentence it had, signed or not.
		expect(reasonFor(executing, ago)).toEqual({ kind: "executing", text: "executing — no spot-check yet" });
		const spotted = { ...executing, review: { by: "lead", at: NOW, evidence: promiseEvidence(executing) } };
		expect(reasonFor(spotted, ago)).toEqual({ kind: "review", text: "spot-checked by lead" });
		expect(reasonFor({ ...spotted, planGone: true }, ago)?.kind).toBe("contract");
	});

	test("is read in plan after the approval, because the next move is the one that refuses", () => {
		const approved = card({
			lane: "plan",
			owner,
			planPath: "/plans/x.md",
			contract: { ...COMPLETE, approved: { by: "lead", at: NOW } },
		});
		expect(reasonFor(approved, ago)).toEqual({ kind: "approval", text: "contract approved by lead" });
		expect(reasonFor({ ...approved, planGone: true }, ago)).toEqual({
			kind: "contract",
			text: "contract approved — its plan is gone",
		});
		// A card with no contract yet still asks for the contract: that is its next question, and the
		// plan is not asked about until there is a signature saying it was read.
		const empty = card({ lane: "plan", owner, planPath: "/plans/x.md" });
		expect(reasonFor({ ...empty, planGone: true }, ago)?.text).toContain("no contract yet");
	});
});
