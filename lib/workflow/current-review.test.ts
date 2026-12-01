/**
 * Which spot-check still speaks for a card: the lane it was made in, and whether the card has been
 * written since.
 *
 * The board's three readers — the lead's queue (`gateOf`), the card's reason line (`reasonFor`) and
 * the `done` gate (`spotCheckRefusal`) — ask this one rule, and the sign that re-makes a stamp asks
 * it too, so these are the rule's own cases: when a sign counts, and when a write has outgrown it.
 * A suite of its own because that question is what the readers used to disagree about, and
 * `lead.test.ts` is at its height in `test/suite-sizes.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import {
	LEAD as BOARD_LEAD,
	CORE,
	claimed,
	NOW,
	PERSON,
	presentedReview,
	stepOf,
	verifying,
} from "../../test/helpers/fixtures/board-rules.ts";
import { numberedCard } from "../../test/helpers/fixtures/board.ts";
import { type Card } from "../board/card.ts";
import { currentReview, signStale } from "../board/sign.ts";

/** A card this suite signs, so a case names only the fields the sign reads. */
const card = (overrides: Partial<Card> = {}) => numberedCard("4", overrides);

describe("currentReview", () => {
	/** An executing card that entered its lane at `since`, with a sign made at `at`. */
	const signed = (since: number, at: number) =>
		card({
			lane: "execute",
			owner: { label: "billing-core" },
			review: { by: "billing-lead", at },
			log: [
				{ lane: "backlog", at: since - 2_000, by: "billing-lead" },
				{ lane: "execute", at: since, by: "billing-core" },
			],
		});

	test("answers with the sign made since the card entered the lane", () => {
		expect(currentReview(signed(2_000, 3_000))).toMatchObject({ by: "billing-lead", at: 3_000 });
		expect(currentReview(signed(2_000, 2_000))).toMatchObject({ at: 2_000 });
	});

	test("answers nothing for a sign a previous execution left on the card", () => {
		// A reclaim keeps the lead's spot-check, and a kept sign is evidence about the work that was
		// taken back rather than about the execution the card is in now.
		expect(currentReview(signed(2_000, 1_500))).toBeUndefined();
	});

	test("answers nothing for a sign the card has been written after", () => {
		// The card changing under the evidence is the same fact the `done` gate refuses with, so a
		// queue that read the sign as current kept the card away from the lead who owes it a look.
		expect(currentReview({ ...signed(2_000, 3_000), updatedAt: 3_500 })).toBeUndefined();
	});

	test("keeps a sign the announcement followed, which is the sign's own second write", () => {
		// #398: the record that the owner heard lands after the stamp and moves the card's clock, so the
		// comparison is against the later of the two writes and not the stamp alone.
		const told = {
			...signed(2_000, 3_000),
			updatedAt: 4_000,
			review: { by: "billing-lead", at: 3_000, told: { at: 4_000 } },
		};
		expect(currentReview(told)).toMatchObject({ at: 3_000 });
	});

	test("keeps a sign a finished card carries, whatever the lane entry says", () => {
		// `done` is the lane the sign is evidence for, so the entry it followed is not a cut-off.
		const done = card({
			lane: "done",
			owner: { label: "billing-core" },
			review: { by: "lead", at: 1_000 },
			log: [{ lane: "done", at: 2_000, by: "billing-core" }],
		});
		expect(currentReview(done)).toMatchObject({ at: 1_000 });
	});

	test("keeps a sign whose lane entry the log no longer has", () => {
		// An elided log is not a reason to demand a second signature: the sign is the only evidence
		// left, and asking again for one already made is the worse answer.
		const silent = card({ lane: "execute", owner: { label: "billing-core" }, review: { by: "lead", at: 1_000 } });
		expect(currentReview(silent)).toMatchObject({ at: 1_000 });
	});
});

describe("the write that puts the stamp on an old card", () => {
	test("a note on a card written before the stamp heals it, rather than moving it", () => {
		// #644's field arrived after cards existed, so an old card has none. A current session writing a
		// note stores the stamp the card stood at *before* the note — the write that would otherwise read
		// as a change — so the note is a message on a card whose state is now on the record.
		const old = { ...claimed(CORE), stateAt: undefined, updatedAt: NOW - 5 };
		const noted = stepOf(old, { kind: "note", text: "one more" }, CORE);
		expect(noted.stateAt).toBe(NOW - 5);
		expect(noted.updatedAt).toBe(NOW);
		// A state write on the same old card is the other half: the stamp is that write's own moment. The
		// kind is one, because it chooses the CHANGELOG section `land` writes (#1078).
		const stamped = stepOf(old, { kind: "edit", type: "bug" }, CORE);
		expect(stamped.stateAt).toBe(NOW);
		// A card-shaped edit is the note's case, not the state write's: it heals the stamp to the moment
		// the card stood at, so the edit neither leaves the card unmarked nor outgrows a sign (#1078).
		const edited = stepOf(old, { kind: "edit", title: "A new title" }, CORE);
		expect(edited.stateAt).toBe(NOW - 5);
	});

	test("a card-shaped edit after the sign leaves the sign speaking", () => {
		// #1049's shape: presented green, then the holder cleared a dead `dependsOn` 48 seconds later and
		// the sign was refused. None of these four fields can change what the contract's command read, so
		// the write stores the stamp it found and the sign still speaks for the card (#1078).
		const signed = stepOf(
			presentedReview(verifying(), { cmd: "bun run check", exit: 0, at: NOW }),
			{ kind: "review" },
			PERSON,
		);
		const edited = stepOf(
			signed,
			{ kind: "edit", dependsOn: [], title: "a different outcome", paths: ["lib/workflow/"], priority: "high" },
			CORE,
		);
		expect(edited.stateAt).toBe(signed.stateAt);
		expect(signStale(edited, { by: PERSON.label, at: NOW })).toBe(false);
	});
});

describe("signStale", () => {
	test("a note written by an older session is not the write that outgrows the sign", () => {
		// #653: the lead's sign and a peer's landing note were both written by sessions loaded before
		// `stateAt`, so the card has none and `updatedAt` is the only clock. The note is the last write,
		// and it is a message: the mark is the moment before it, which is the sign's own.
		const legacy = card({
			updatedAt: 2_000,
			notes: [{ by: "billing-lead", at: 2_000, text: "the fix is in" }],
			log: [{ lane: "execute", at: 500, by: "billing-core" }],
		});
		expect(signStale(legacy, { by: BOARD_LEAD.label, at: 1_000 })).toBe(false);
		// A second note after the sign is still a note: the mark stays the last moment the record proves
		// was not one, so neither write is read as a change.
		const twice = card({
			updatedAt: 3_500,
			notes: [
				{ by: "billing-lead", at: 3_000, text: "one" },
				{ by: "billing-core", at: 3_500, text: "two" },
			],
			log: [{ lane: "execute", at: 500, by: "billing-core" }],
		});
		expect(signStale(twice, { by: BOARD_LEAD.label, at: 1_000 })).toBe(false);
		// With no log to read, the card's creation is the moment it certainly stood at.
		const bare = card({ updatedAt: 3_000, createdAt: 1_000, notes: [{ by: "billing-core", at: 3_000, text: "x" }] });
		expect(signStale(bare, { by: BOARD_LEAD.label, at: 2_000 })).toBe(false);
	});

	test("a write that is not a note still outgrows the sign on a card with no state stamp", () => {
		// **A state write between the sign and the newest note is invisible**: only a lane change logs a
		// transition, so a `contract` or `edit` write leaves no trace and the later note reads fresh. The
		// fallback therefore takes the last write at its word. It holds only because such a card was written
		// entirely by older code — whose next write stores the field — and because the landing gate still
		// proves the work. Here the write nothing accounts for is the card's own clock.
		const edited = card({ updatedAt: 3_000, notes: [{ by: "billing-lead", at: 2_000, text: "earlier" }] });
		expect(signStale(edited, { by: BOARD_LEAD.label, at: 2_000 })).toBe(true);
		const silent = card({ updatedAt: 3_000 });
		expect(signStale(silent, { by: BOARD_LEAD.label, at: 2_000 })).toBe(true);
	});

	test("a card that carries the stamp is read by it, whatever its last note says", () => {
		// The fallback is a rule for absence, and only for absence: a current card with a note on top of a
		// state write is stale exactly when its own `stateAt` says so.
		const noted = card({ stateAt: 2_000, updatedAt: 3_000, notes: [{ by: "billing-core", at: 3_000, text: "x" }] });
		expect(signStale(noted, { by: BOARD_LEAD.label, at: 2_000 })).toBe(false);
		const moved = card({ stateAt: 2_500, updatedAt: 3_000, notes: [{ by: "billing-core", at: 3_000, text: "x" }] });
		expect(signStale(moved, { by: BOARD_LEAD.label, at: 2_000 })).toBe(true);
	});

	test("the card's own clock, against the sign and the announcement that followed it", () => {
		const stamp = { by: BOARD_LEAD.label, at: 2_000 };
		expect(signStale(card({ updatedAt: 2_000 }), stamp)).toBe(false);
		expect(signStale(card({ updatedAt: 2_001 }), stamp)).toBe(true);
		// The announcement is the sign's own second write, so it buys the stamp the time it needs:
		// reading the card's clock against the stamp alone refused the golden path (#398).
		const told = { ...stamp, told: { at: 2_500 } };
		expect(signStale(card({ updatedAt: 2_500 }), told)).toBe(false);
		expect(signStale(card({ updatedAt: 2_501 }), told)).toBe(true);
	});
});
