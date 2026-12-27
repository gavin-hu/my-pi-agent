/**
 * The card state machine through `applyOp` and `mayOp`: creation, the field steps, and the archive
 * pile's read-only rule. Lane gates live beside this in `steps.test.ts`; the pure functions here need
 * no store and no clock beyond the one handed in.
 */

import { describe, expect, test } from "bun:test";
import { type Card } from "../board/card.ts";
import type { Actor } from "../board/contract.ts";
import { indexOf } from "../board/links.ts";
import { personActor } from "../board/sign.ts";
import { boardConfig, type BoardConfig } from "./config.ts";
import { applyOp, closedArchive, createCard, mayOp } from "./rules.ts";

const NOW = 10_000;
const LEAD: Actor = { id: "s-lead", label: "gavin" };
const CORE: Actor = { id: "s-core", label: "api-core" };
const OTHER: Actor = { id: "s-other", label: "api-other" };
const PERSON = personActor();
const CONFIG = boardConfig();
const LINES = {
	goal: "an order is stored once",
	acceptance: "a retry leaves one order",
	scopeOut: "no refunds",
	verify: "bun run check",
};

function cardOf(id: string, overrides: Partial<Card> = {}): Card {
	return { ...createCard(id, { title: `Card ${id}`, paths: [] }, LEAD, NOW), ...overrides };
}

function boardOf(...cards: Card[]) {
	return indexOf(cards);
}

function accepted(result: ReturnType<typeof applyOp>): Card {
	if (!result.ok) throw new Error(result.error);
	return result.card;
}

function refusal(result: ReturnType<typeof applyOp>): string {
	if (result.ok) throw new Error("expected a refusal");
	return result.error;
}

function claimed(actor: Actor = CORE, config: BoardConfig = CONFIG): Card {
	const card = cardOf("1");
	return accepted(applyOp(card, { kind: "claim" }, actor, NOW + 1, boardOf(card), config));
}

describe("createCard", () => {
	test("writes the first state: backlog, unowned, ordinary priority, one transition and note", () => {
		const card = createCard("4", { title: "Rate limits", paths: ["src/api"], note: "from the page" }, LEAD, NOW);
		expect(card).toMatchObject({
			id: "4",
			title: "Rate limits",
			lane: "backlog",
			priority: "normal",
			paths: ["src/api"],
			rev: 1,
			createdAt: NOW,
			updatedAt: NOW,
			by: "gavin",
		});
		expect(card.owner).toBeUndefined();
		expect(card.notes).toEqual([{ by: "gavin", at: NOW, text: "from the page" }]);
		expect(card.log).toEqual([{ lane: "backlog", at: NOW, by: "gavin" }]);
		expect("type" in card).toBe(false);
		expect("breaking" in card).toBe(false);
	});

	test("records the optional classification when stated", () => {
		const card = createCard("5", { title: "Fix", paths: [], type: "bug", breaking: true, priority: "high" }, LEAD, NOW);
		expect(card).toMatchObject({ type: "bug", breaking: true, priority: "high" });
	});
});

describe("edit", () => {
	test("the holder edits fields, and a repeated value is a no-op", () => {
		const card = claimed();
		const edited = accepted(
			applyOp(
				card,
				{ kind: "edit", title: "New title", paths: ["src/api"], priority: "high", type: "feature", breaking: true },
				CORE,
				NOW + 2,
				boardOf(card),
				CONFIG,
			),
		);
		expect(edited).toMatchObject({
			title: "New title",
			paths: ["src/api"],
			priority: "high",
			type: "feature",
			breaking: true,
			rev: card.rev + 1,
		});
		const repeat = applyOp(edited, { kind: "edit", title: "New title" }, CORE, NOW + 3, boardOf(edited), CONFIG);
		expect(repeat).toMatchObject({ ok: true, changed: false });
	});

	test("a non-holder is refused, and a pool card is editable by anyone", () => {
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "edit", title: "X" }, OTHER, NOW + 2, boardOf(held), CONFIG))).toContain(
			"Only its owner can edit it",
		);
		const pool = cardOf("2");
		expect(
			accepted(applyOp(pool, { kind: "edit", title: "Pool edit" }, OTHER, NOW + 2, boardOf(pool), CONFIG)).title,
		).toBe("Pool edit");
	});

	test("normalizes title and validates classification and dependency links", () => {
		const card = cardOf("1");
		expect(refusal(applyOp(card, { kind: "edit", title: " " }, LEAD, NOW + 1, boardOf(card), CONFIG))).toContain(
			"title",
		);
		expect(
			refusal(applyOp(card, { kind: "edit", priority: "urgent" }, LEAD, NOW + 1, boardOf(card), CONFIG)),
		).toContain("priority");
		expect(refusal(applyOp(card, { kind: "edit", dependsOn: ["99"] }, LEAD, NOW + 1, boardOf(card), CONFIG))).toContain(
			"#99 does not exist",
		);
		expect(refusal(applyOp(card, { kind: "edit", dependsOn: ["1"] }, LEAD, NOW + 1, boardOf(card), CONFIG))).toContain(
			"cannot wait on itself",
		);
	});

	test("refuses a dependency loop and accepts a flat link", () => {
		const a = cardOf("1");
		const b = cardOf("2", { dependsOn: ["1"] });
		expect(refusal(applyOp(a, { kind: "edit", dependsOn: ["2"] }, LEAD, NOW + 1, boardOf(a, b), CONFIG))).toContain(
			"would make a loop",
		);
		const c = cardOf("3");
		expect(
			accepted(applyOp(c, { kind: "edit", dependsOn: ["1"] }, LEAD, NOW + 1, boardOf(c, a), CONFIG)).dependsOn,
		).toEqual(["1"]);
	});
});

describe("note", () => {
	test("the holder appends; a peer is refused and the cap keeps the newest and counts the rest", () => {
		const card = claimed();
		const noted = accepted(applyOp(card, { kind: "note", text: "first" }, CORE, NOW + 2, boardOf(card), CONFIG));
		expect(noted.notes.at(-1)?.text).toBe("first");
		expect(refusal(applyOp(noted, { kind: "note", text: "peer" }, OTHER, NOW + 3, boardOf(noted), CONFIG))).toContain(
			"Only its owner can add a note",
		);
		let many = cardOf("2");
		for (let i = 0; i < 9; i++) {
			many = accepted(applyOp(many, { kind: "note", text: `n${i}` }, LEAD, NOW + i, boardOf(many), CONFIG));
		}
		expect(many.notes).toHaveLength(8);
		expect(many.notesDropped).toBe(1);
		expect(many.notes[0]?.text).toBe("n1");
	});
});

describe("drop, archive and the archive pile", () => {
	test("an ownerless backlog card and the holder drop; a peer cannot drop a held card", () => {
		const pool = cardOf("1");
		expect(applyOp(pool, { kind: "drop" }, OTHER, NOW + 1, boardOf(pool), CONFIG)).toMatchObject({ ok: true });
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "drop" }, OTHER, NOW + 2, boardOf(held), CONFIG))).toContain(
			"It cannot be dropped while someone holds it",
		);
		expect(applyOp(held, { kind: "drop" }, CORE, NOW + 2, boardOf(held), CONFIG)).toMatchObject({ ok: true });
	});

	test("drop refuses while another card waits on the id", () => {
		const blocker = cardOf("1");
		const waiting = cardOf("2", { dependsOn: ["1"] });
		expect(refusal(applyOp(blocker, { kind: "drop" }, LEAD, NOW + 1, boardOf(blocker, waiting), CONFIG))).toContain(
			"is waited on by #2",
		);
	});

	test("a finished card archives, a live one refuses, and a link keeps a finished one on the board", () => {
		const done = cardOf("1", { lane: "done" });
		const open = cardOf("2");
		const waiting = cardOf("3", { dependsOn: ["1"] });
		expect(refusal(applyOp(open, { kind: "archive" }, LEAD, NOW + 1, boardOf(open), CONFIG))).toContain(
			"only a finished card can be archived",
		);
		expect(refusal(applyOp(done, { kind: "archive" }, LEAD, NOW + 1, boardOf(done, waiting), CONFIG))).toContain(
			"still waits on it",
		);
		const result = applyOp(done, { kind: "archive" }, LEAD, NOW + 1, boardOf(done), CONFIG);
		expect(result).toMatchObject({ ok: true, changed: true });
		expect(result.ok && result.card).toBe(done);
	});

	test("an archived card refuses writes except drop and archive, and an unknown op is refused", () => {
		const done = cardOf("1", { lane: "done" });
		const archivePlace = "archive" as const;
		expect(
			refusal(applyOp(done, { kind: "note", text: "x" }, LEAD, NOW + 1, boardOf(done), CONFIG, archivePlace)),
		).toBe(closedArchive(done));
		expect(applyOp(done, { kind: "archive" }, LEAD, NOW + 2, boardOf(done), CONFIG, archivePlace)).toMatchObject({
			ok: true,
			changed: true,
		});
		expect(applyOp(done, { kind: "drop" }, LEAD, NOW + 3, boardOf(done), CONFIG, archivePlace)).toMatchObject({
			ok: true,
		});
		expect(refusal(applyOp(done, { kind: "bogus" } as never, LEAD, NOW + 1, boardOf(done), CONFIG))).toBe(
			"unknown board operation.",
		);
	});
});

describe("mayOp", () => {
	test("answers the write's refusal without building a card", () => {
		const held = claimed();
		expect(mayOp(held, { kind: "release" }, OTHER, boardOf(held), CONFIG)).toContain("Release is the owner's decision");
		expect(mayOp(held, { kind: "release" }, CORE, boardOf(held), CONFIG)).toBeUndefined();
		expect(mayOp(cardOf("2"), { kind: "note", text: "x" }, PERSON, boardOf(cardOf("2")), CONFIG)).toBeUndefined();
	});

	test("release by the holder returns the card to the pool and clears the owner", () => {
		const held = claimed();
		const released = accepted(applyOp(held, { kind: "release" }, CORE, NOW + 2, boardOf(held), CONFIG));
		expect(released.lane).toBe("backlog");
		expect("owner" in released).toBe(false);
	});
});

test("contract refusal names the missing artifact before any plan exists", () => {
	const held = claimed();
	expect(
		refusal(
			applyOp(
				held,
				{
					kind: "contract",
					goal: LINES.goal,
					acceptance: LINES.acceptance,
					scopeOut: LINES.scopeOut,
					verify: LINES.verify,
				},
				CORE,
				NOW + 2,
				boardOf(held),
				CONFIG,
			),
		),
	).toContain("contract needs the approved plan file");
});
