/**
 * The card a queue case asks about: an execution nobody has written to for longer than the window.
 *
 * Here rather than in one suite because two of them ask the page about the holder of one: the
 * column's own cases about silence, and the owner-join cases about a holder the roster knows by
 * another word (#1081). What it stages is the sequence a card takes to reach `execute` with nothing
 * written since — a claim, a complete contract, the holder's presentation, and the person's
 * signature — at times in the past, so the age the page prints is the case's and not the wall clock's.
 */

import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { LEAD } from "./board-fixture.ts";
import type { BoardBrowser } from "./board-browser.ts";

/** The card as a case reads it back: the id it draws under, and when its last write landed. */
export interface UntouchedCard {
	id: string;
	at: number;
}

/** The record every case's card names as its plan: a path no store opens, only a card records. */
const RECORD = "~/.pi/agent/plans/8872d3adda0e/silent.md";

/**
 * One untouched execution, in the store a case owns, held by the session the case names.
 *
 * `at` is when the claim landed, so the writes step forward from it and the card's own `updatedAt`
 * ends a few seconds past the window the queue measures.
 */
export async function untouchedExecution(
	store: BoardBrowser["store"],
	owner: Actor,
	at: number,
	title = "Quiet execution",
): Promise<UntouchedCard> {
	const card: Card = await store.create({ title, paths: ["src/quiet"] }, LEAD, at);
	const steps: Array<Parameters<BoardBrowser["store"]["mutate"]>[1]> = [
		{ kind: "claim" },
		{
			kind: "contract",
			artifact: { record: RECORD },
			goal: "The feature does what the card says",
			acceptance: "A reader can tell it is done",
			scopeOut: "Everything the card does not name",
			verify: "bun run check",
		},
	];
	for (const [index, op] of steps.entries()) {
		const done = await store.mutate(card.id, op, owner, at + index * 1_000);
		if (!done.ok) throw new Error(done.error);
	}
	// The holder presents, the person signs: the two writes a gate takes now.
	const asked = await store.mutate(
		card.id,
		{ kind: "present", sign: "approve", artifact: { record: RECORD } },
		owner,
		at + 2_500,
	);
	if (!asked.ok) throw new Error(asked.error);
	const approved = await store.mutate(
		card.id,
		{ kind: "approve", artifact: { record: RECORD } },
		personActor(),
		at + 3_000,
	);
	if (!approved.ok) throw new Error(approved.error);
	const moved = await store.mutate(
		card.id,
		{ kind: "move", lane: "execute", artifact: { record: RECORD } },
		owner,
		at + 4_000,
	);
	if (!moved.ok) throw new Error(moved.error);
	return { id: card.id, at: at + 4_000 };
}
