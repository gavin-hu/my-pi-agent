/**
 * `/board hold <id> --why <sentence>` — the person's brake on one card, and `/board lift <id>` — its
 * only release. This is the only park the pen may not lift, and the only one a session's release or
 * reclaim cannot clear.
 *
 * The lead's stop is a park recorded with the session's name, and the pen lifts it because the pen made
 * it (#1133). A person's word is not the pen's: an unattended board may decide everything except that a
 * human said "not this one, not yet", so the record carries `byPerson` and both `mayMove` and `decide`
 * refuse it. That is the whole reason this word exists rather than a flag on `card resume` — the brake has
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
import type { ArtifactProof, CardOp } from "./card/answer.ts";
import type { BoardStore, MutateResult } from "./card/door.ts";
import { type Door, HOLD_FLAG, type Line, WHY_FLAG, type WordParse } from "./commands.ts";

/** What the word says when it took a card off the board's work.
 *
 * One clause, because the card says the rest: the reason is on the record, the round names it, and the
 * holder sees it the moment it reaches for the card.
 */
export function heldLine(card: string): string {
	return `board: ${card} is held — a person parked it, and only a person lifts that.`;
}

/** What the word says when it took the brake off: the lane the card's own facts put it back in. */
export function liftedLine(card: string, lane: string): string {
	return `board: ${card} is lifted — back in ${lane}.`;
}

/** The operation one `/board lift` line makes: the ruling, when given, and the plan a resume into execute proves. */
function liftOp(why: string | undefined, artifact: ArtifactProof | undefined): CardOp {
	return {
		kind: "decide",
		...(why === undefined ? {} : { why }),
		...(artifact === undefined ? {} : { artifact }),
	};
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
	// A hold takes the card out of `execute`, so the bus frees the paths it held; a lift re-claims
	// them through the same write path's rule.
	if (result.changed) await door.session.cross(ctx, result).catch(() => undefined);
	return { text: heldLine(cardRef(id)), tone: "info" };
}

/** Lift a person's own hold, at the keyboard that placed it. */
export async function liftLine(door: Door, ctx: ExtensionCommandContext, parsed: WordParse): Promise<Line> {
	const why = parsed.flags.get(WHY_FLAG.name);
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined)
		return { text: 'board: lift needs a card id — e.g. /board lift 4 --why "keep the old schema"', tone: "info" };
	let result: MutateResult;
	try {
		const store = await door.session.store(ctx.cwd);
		if ((await store.read(id)) === undefined)
			return { text: `board: ${cardRef(id)} is not on this board`, tone: "info" };
		// A lift may re-enter `execute`, which owes the plan proof every entry into that lane owes — the
		// same question `/board sign` asks, from the one module that reads it.
		const proof = await door.defer.proof.get();
		const artifact = await proof.provedPlan(door.session, ctx.cwd, store, id);
		// The person, and nobody else: a `/` word is a keystroke, the one fact this host reads as attendance.
		result = await store.mutate(id, liftOp(why, artifact), personActor(), door.session.now());
	} catch (error) {
		return { text: `board: lift ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
	if (!result.ok) return { text: `board: ${result.error}`, tone: "info" };
	// A lift re-enters the lane its facts derive, so the bus claims or frees the card's paths as the tool would.
	if (result.changed) await door.session.cross(ctx, result).catch(() => undefined);
	return { text: liftedLine(cardRef(id), result.card.lane), tone: "info" };
}
