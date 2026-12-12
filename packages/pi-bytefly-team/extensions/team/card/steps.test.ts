/**
 * The landing op's two shapes: the record that survives a crash, and the close that ends the card.
 *
 * The door drives both through a store, but the rules are this module's: a close names the tree it
 * merged, a repeat writes nothing, and a card already done refuses with its lane. Pinned here so the
 * door's suite can stay about the door.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { recordLanding } from "./steps.ts";

const SHA = "a".repeat(40);
const MERGE = "b".repeat(40);
const BRANCH = "worktree-one";

/** A reviewed card in `execute`: the only shape a landing runs on. */
function executed(overrides: Partial<Card> = {}): Card {
	return boardCard("1", {
		lane: "execute",
		owner: { label: "jack" },
		review: {
			by: "gavin",
			at: 10,
			verified: { cmd: "true", exit: 0, at: 10, root: "/tree", branch: BRANCH, sha: SHA },
			evidence: promiseEvidence({}),
		},
		...overrides,
	} as Partial<Card>);
}

/** The card with the record's fields applied, the way the store writes them. */
function recorded(card: Card): Card {
	const prepared = recordLanding(card, { kind: "landing", sha: SHA, branch: BRANCH }, 20);
	if (!("fields" in prepared) || prepared.fields === null) throw new Error("expected a record");
	return { ...card, ...prepared.fields } as Card;
}

describe("the landing op", () => {
	test("records the reviewed tree before the merge, and does not move the lane", () => {
		const prepared = recordLanding(executed(), { kind: "landing", sha: SHA, branch: BRANCH }, 20);
		expect(prepared).toMatchObject({ changed: true, fields: { landing: { sha: SHA, branch: BRANCH, at: 20 } } });
		expect(prepared).not.toMatchObject({ fields: { lane: expect.anything() } });
	});

	test("a repeat of the same record writes nothing", () => {
		// A refused merge is retried: the second attempt must not append a second record.
		expect(recordLanding(recorded(executed()), { kind: "landing", sha: SHA, branch: BRANCH }, 21)).toEqual({
			changed: false,
			fields: null,
		});
	});

	test("the close records the merge and moves the lane to done", () => {
		const prepared = recordLanding(
			recorded(executed()),
			{ kind: "landing", sha: SHA, branch: BRANCH, merge: MERGE },
			30,
		);
		expect(prepared).toMatchObject({ changed: true, fields: { landed: { sha: MERGE, at: 30 }, lane: "done" } });
		// The park a card arrived with does not outlive its close.
		expect(prepared).toMatchObject({ fields: { waiting: undefined } });
	});

	test("a repeat of the same close writes nothing", () => {
		const closed = { ...recorded(executed()), landed: { sha: MERGE, at: 30 } } as Card;
		expect(recordLanding(closed, { kind: "landing", sha: SHA, branch: BRANCH, merge: MERGE }, 31)).toEqual({
			changed: false,
			fields: null,
		});
	});

	test("a close whose tree is not the one recorded is refused", () => {
		const said = recordLanding(
			recorded(executed()),
			{ kind: "landing", sha: "c".repeat(40), branch: BRANCH, merge: MERGE },
			30,
		);
		expect(said).toMatchObject({ error: expect.stringContaining("no record of the tree") });
	});

	test("a close on a card that is already done refuses with its lane", () => {
		const said = recordLanding(
			executed({ lane: "done" }),
			{ kind: "landing", sha: SHA, branch: BRANCH, merge: MERGE },
			30,
		);
		expect(said).toMatchObject({ error: expect.stringContaining("is in done") });
	});
});
