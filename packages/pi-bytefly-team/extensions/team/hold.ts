/**
 * `/board hold <id> --why <sentence>` — the person's brake on one card, and the only park the pen may not lift.
 *
 * The lead's stop is a park recorded with the session's name, and the pen lifts it because the pen made
 * it (#1133). A person's word is not the pen's: an unattended board may decide everything except that a
 * human said "not this one, not yet", so the record carries `byPerson` and both `mayMove` and `decide`
 * refuse it. That is the whole reason this word exists rather than a flag on `card advance` — the brake has
 * to outlive the session that typed it, and it has to be unliftable by the model reading the transcript.
 *
 * The write is the store's own `mutate` with the move the tool would make, so the transition, the
 * sentence and the refusal are the state machine's; this door adds the one thing a keyboard has, which
 * is a person behind it.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { cardRef, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { MAX_WAITING } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { BoardStore, MutateResult } from "./card/door.ts";
import { type Door, HOLD_FLAG, type Line, type WordParse } from "./commands.ts";

/** What the word says when it took a card off the board's work.
 *
 * One clause, because the card says the rest: the reason is on the record, the round names it, and the
 * holder sees it the moment it reaches for the card.
 */
export function heldLine(card: string): string {
	return `board: ${card} is held — a person parked it, and only a person lifts that.`;
}

/** Take a card out of the round until a person says otherwise. */
export async function holdLine(door: Door, ctx: ExtensionCommandContext, parsed: WordParse): Promise<Line> {
	const raw = parsed.flags.get(HOLD_FLAG.name);
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined)
		return { text: 'board: hold needs a card id — e.g. /board hold 4 --why "waiting on legal"', tone: "info" };
	// The reason is the brake's whole content: a hold nobody explained is a card that stops moving for
	// no stated cause, and the line a peer reads months later has nothing to act on.
	const why = typeof raw === "string" ? sanitizeLine(raw).trim() : "";
	if (why === "") {
		return {
			text: `board: hold needs ${HOLD_FLAG.name} ${HOLD_FLAG.slot} — ${HOLD_FLAG.needs}`,
			tone: "warning",
		};
	}
	if (why.length > MAX_WAITING) {
		return {
			text: `board: a hold is one line of at most ${MAX_WAITING} characters; this one is ${why.length}`,
			tone: "warning",
		};
	}
	let result: MutateResult;
	let store: BoardStore;
	try {
		store = await door.session.store(ctx.cwd);
		if ((await store.read(id)) === undefined)
			return { text: `board: ${cardRef(id)} is not on this board`, tone: "info" };
		// The person, and nobody else: a `/` word is a keystroke, which is the one fact this system can
		// read as attendance. The park's own record is what carries it (`blockFields`' `byPerson`).
		result = await store.mutate(id, { kind: "move", lane: "blocked", why }, personActor(), door.session.now());
	} catch (error) {
		return { text: `board: hold ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
	if (!result.ok) return { text: `board: ${result.error}`, tone: "info" };
	return { text: heldLine(cardRef(id)), tone: "info" };
}
