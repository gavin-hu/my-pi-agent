/**
 * The notice text `lib/record/workflow/notice.ts` composes for a hand: an offer, and the peer a name reaches.
 *
 * No `notice.ts` lives beside this file — the module is `lib/record/workflow/`'s, shared by `board` and
 * `team` — and the ask's own sentence is `ask.test.ts`'s, because the verb that mints it owns it.
 * An offer names a peer and holds it to nothing, so the cases pin the two halves a reader must not
 * confuse: the card is nobody's, and claiming it is the next step whoever the message was sent to.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { boardCard as cardFixture } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { MAX_MESSAGE_TEXT } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { actorFor, noticeText, offerText } from "./notice.ts";

/** A card in the pool, which is what an offer describes. */
function card(overrides: Partial<Card> = {}): Card {
	return cardFixture("4", {
		lane: "execute",
		title: "Billing webhook accepts orders",
		owner: { id: "s-lead", label: "billing-lead" },
		paths: ["src/billing"],
		rev: 2,
		createdAt: 1_000,
		updatedAt: 1_000,
		...overrides,
	});
}

describe("offerText", () => {
	test("says the card is unclaimed, and that claiming it is the next step", () => {
		const text = offerText(card());
		expect(text).toContain('Offer: #4 "Billing webhook accepts orders" is unclaimed.');
		expect(text).toContain("Paths: src/billing");
		expect(text).toContain("`card` action `take`");
		// An offer names no owner: a peer that read "yours" would not claim at all.
		expect(text).not.toContain("is yours,");
	});

	test("names the same two gates, so a claimer is not walked into a refusal", () => {
		const text = offerText(card());
		expect(text).toContain("needs the contract approved");
		expect(text).toContain("`done` needs a spot-check — present each with `card` action `present`");
		expect(text).toContain("then sign it: the person at a keyboard, or the seat on a `lead` board");
	});

	test("says a named offer is advice, where a broadcast says the first claim wins", () => {
		// The two audiences differ in one thing and the sentence has to carry it: the session named
		// hears first, and nobody else is refused — an offer's writer holds no veto.
		expect(offerText(card(), undefined, "billing-core")).toContain(
			"It was offered to you first, and anyone may still claim it",
		);
		expect(offerText(card())).toContain("First to claim it takes it");
	});

	test("carries the plan and the note, and stays inside the send limit", () => {
		const text = offerText(card({ planPath: "~/.pi/agent/plans/k/one.md" }), "whoever is free");
		expect(text).toContain("Plan: ~/.pi/agent/plans/k/one.md");
		expect(text).toContain("Note: whoever is free");
		const long = card({ paths: Array.from({ length: 60 }, (_, index) => `${"x".repeat(190)}${index}`) });
		expect(offerText(long).length).toBeLessThanOrEqual(MAX_MESSAGE_TEXT);
	});

	test("composes through the row, which is what a door sends", () => {
		// The clip is composition's (`noticeText`), so the text a door sends is the one asserted here.
		const long = card({ paths: Array.from({ length: 60 }, (_, index) => `${"x".repeat(190)}${index}`) });
		const text = noticeText("offer", long, { to: "billing-core", note: "start with the webhook" });
		expect(text.length).toBeLessThanOrEqual(MAX_MESSAGE_TEXT);
		expect(text).toContain("then sign it: the person at a keyboard, or the seat on a `lead` board");
	});
});

describe("actorFor", () => {
	const peers = [
		{ id: "s-core", label: "billing-core", listening: true },
		{ id: "s-web", label: "billing-web" },
	];

	test("makes an id the peer that answers to it, which is what a holder's record is compared with", () => {
		expect(actorFor(peers, "s-core")).toEqual({ id: "s-core", label: "billing-core" });
		expect(actorFor(peers, "BILLING-WEB")).toEqual({ id: "s-web", label: "billing-web" });
	});

	test("keeps the label when the bus could not say, which is not a peer with no id", () => {
		expect(actorFor(undefined, " billing-core ")).toEqual({ label: "billing-core" });
		expect(actorFor(peers, "nobody")).toEqual({ label: "nobody" });
	});

	test("keeps a named id's meaning, so a stopped session is reported rather than replaced", () => {
		// The caller asked for that session; the send is what refuses it. Resolving to nothing here would
		// record a label the session had already stopped answering to.
		const stopped = [
			{ id: "s-dead", label: "billing-core", state: "gone" as const },
			{ id: "s-live", label: "billing-core", listening: true, state: "live" as const },
		];
		expect(actorFor(stopped, "s-dead")).toEqual({ id: "s-dead", label: "billing-core" });
		// The same pair by label names the live session: a label is a role, and one live session holds it.
		expect(actorFor(stopped, "billing-core")).toEqual({ id: "s-live", label: "billing-core" });
	});

	test("records the label alone when two live sessions share it", () => {
		// The send refuses an ambiguous label in its own sentence, so nothing is delivered under it — and
		// the offer must not credit the message to whichever record the bus listed first.
		const shared = [
			{ id: "s-1", label: "billing-core", state: "live" as const },
			{ id: "s-2", label: "Billing-Core", state: "live" as const },
		];
		expect(actorFor(shared, "billing-core")).toEqual({ label: "billing-core" });
	});
});
