/**
 * The four card writes one `board` call lands, and the row each one prints.
 *
 * The four card-write exports (`mutate`, `dropCard`, `reclaimOp`, `holderFact`) are here because
 * they are the ends of the dispatch rather than a second job: `write.ts` held them with one
 * importer, and a dispatch that chose an action but not the write it lands in would be a seam with
 * nothing on one side.
 */

import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardArg, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import type { AnyVerb } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { type BoardDetails, refusal } from "./answer.ts";
import type { BoardStore, MutateResult } from "./door.ts";
import { formatCard, formatDropped } from "./row.ts";
import { droppedLine } from "./signs.ts";
import type { CardOp } from "./answer.ts";
import type { BoardSession } from "./session.ts";
import type { HolderFact } from "./answer.ts";

/**
 * The `reclaim` op, with the one fact its gate reads: what the bus says about the card's holder.
 *
 * The card is read here to learn whose record to ask about. The board's own read under the lock is
 * still the authority — `reclaim` keeps the fact only while it names the owner that read finds —
 * and a card that is not there, or a bus that cannot say, leaves the op with no fact at all: the
 * lead goes through and a peer is refused, which is the rule's answer when nothing is known.
 */
export async function reclaimOp(
	session: BoardSession,
	store: BoardStore,
	raw: string | undefined,
	cwd: string,
): Promise<CardOp> {
	return { kind: "reclaim", ...(await holderFact(session, store, raw, cwd)) };
}

/**
 * What the bus says about the session holding the card the caller named, when it can say.
 *
 * `undefined` is every ordinary answer — an id that cannot be read, a card with no owner, a bus that
 * could not answer — and the rule it feeds treats it as "cannot tell". One read, because both doors
 * that ask it (`reclaim`, and the lead's close of a card whose holder left) ask the same question
 * about the same card.
 */
export async function holderFact(
	session: BoardSession,
	store: BoardStore,
	raw: string | undefined,
	cwd: string,
): Promise<{ holder?: HolderFact }> {
	const id = raw === undefined ? undefined : normalizeCardId(raw);
	const card = id === undefined ? undefined : await store.read(id).catch(() => undefined);
	const holder = card === undefined ? undefined : await session.holder(cwd, card);
	return holder === undefined ? {} : { holder };
}

/**
 * What a call says besides the card: the lines a write may owe, and whose name a row prints.
 *
 * `next` after any successful write, `told` when the result says a sign owes the owner its message, `ready`
 * when it says a completed contract owes the lead one. `told` is not gated on the write: a repeat sign that
 * stamped nothing still owes one while the card says the sign was never told. The lane crossing is not
 * here: every write crosses through `mutate`'s required `cross`, so no verb can opt out or forget.
 *
 * A write owes at most one of the two messages, because the operations that ask are disjoint — a sign
 * cannot complete a contract and a contract cannot carry one — so the result's `told` is whichever line
 * exists, and the body prints it once.
 */
export interface WriteReport {
	/**
	 * The line that follows the row: a sentence the door already knows, or one read from the card
	 * the write left so a verb whose outcome depends on the resulting lane (a claim into `plan` or
	 * `execute`) can name the step that lane owes.
	 *
	 * The one line a write itself decides — an `edit` retiring a sign from the card it read under its lock —
	 * is `mutate`'s, because only the write holds both the card it read and the card it left.
	 */
	next?: string | ((card: Card) => string);
	/**
	 * The clause a write that owes a notice carries: who was told, or why nobody.
	 *
	 * Called only when the operation returned a `notice`, so a door never asks the bus about a write that
	 * owes nothing. The result comes with it because a reclaim's sentence describes the card as it was,
	 * which only `previous` holds.
	 */
	notice?: (card: Card, result: MutateResult) => Promise<{ card?: Card; line?: string } | undefined>;
	/**
	 * The name the bus shows for the holder's session id, when the caller could read it.
	 *
	 * A row is a reading, so it prints the live name and leaves the record's label alone: a record that
	 * rewrote itself on every rename would race whoever else writes and still never reach a finished card.
	 */
	ownerLabel?: string;
}

/**
 * Apply one op and report it: the card, the next step, the lane crossing's clause, and the sign's.
 *
 * The id the caller typed is normalized here, and a refusal carries the card the store left alone so
 * the next call starts from the truth. The crossing is required and runs after every successful write,
 * the same reason the sign's message does: `holdPaths` itself derives entering/leaving/editing from
 * `previous` versus `card`/`dropped`, so a verb cannot forget it, and a bus that cannot answer must
 * never cost the write it came after.
 */
export async function mutate(
	store: BoardStore,
	action: AnyVerb,
	me: BoardDetails["me"],
	now: number,
	rawCard: string | undefined,
	op: CardOp,
	cross: (result: MutateResult) => Promise<string | undefined>,
	report: WriteReport = {},
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	const arg = cardArg(rawCard);
	if ("error" in arg) return refusal(action, me, arg.error);
	const id = arg.id;
	const result = await store.mutate(id, op, me, now);
	if (!result.ok) return refusal(action, me, result.error, result.card);
	// One write owes at most one notice: the operation names which, and the door decides how.
	const notified =
		result.notice === undefined ? undefined : await report.notice?.(result.card, result).catch(() => undefined);
	// A notice the record settled is a card that moved: the announced write is the newer read.
	const card = notified?.card ?? result.card;
	// After the write, as the sign's message is: a bus that cannot answer costs a clause and
	// never the move it came after.
	const held = await cross(result).catch(() => undefined);
	// After the write: the card is taken either way, so a clause a bus cannot answer costs the
	// result a line rather than the move it came after.
	const toldLine = notified?.line;
	const row =
		report.ownerLabel === undefined || card.owner === undefined
			? card
			: { ...card, owner: { ...card.owner, label: report.ownerLabel } };
	// An edit's retirement sentence is the locked write's own: both cards are the ones it read and left, so a
	// concurrent sign or resign before the lock cannot make the reply claim a retirement it did not make.
	const retired =
		action === "edit" && result.changed && result.previous !== undefined
			? droppedLine(result.previous, result.card)
			: undefined;
	const next = (typeof report.next === "function" ? report.next(card) : report.next) ?? retired;
	const body = [
		formatCard(row),
		next,
		// The clause carries the continuation indent its neighbours do, the one `announce` writes
		// into its own sentence: a flush-left line under an indented card reads as a second card.
		held === undefined ? undefined : `  ${held}`,
		toldLine,
	].filter((line): line is string => line !== undefined);
	return textResult(body.join("\n"), {
		action,
		me,
		card,
		...(toldLine === undefined ? {} : { told: toldLine.trim() }),
		...(held === undefined ? {} : { held: held.trim() }),
	});
}

/** `drop`: the card and its notes leave together, so the report is the id. */
export async function dropCard(
	store: BoardStore,
	me: BoardDetails["me"],
	rawCard: string | undefined,
	now: number,
	cross: (result: MutateResult) => Promise<string | undefined>,
	ownerLabel?: string,
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	const arg = cardArg(rawCard);
	if ("error" in arg) return refusal("drop", me, arg.error);
	const id = arg.id;
	const op: CardOp = { kind: "drop", ...(ownerLabel === undefined ? {} : { ownerLabel }) };
	const result = await store.mutate(id, op, me, now);
	if (!result.ok) return refusal("drop", me, result.error, result.card);
	// A dropped card can carry the paths of work still in flight, and a claim nobody releases
	// would keep a peer off files that are no longer anybody's.
	const held = await cross(result).catch(() => undefined);
	return textResult([formatDropped(id), ...(held === undefined ? [] : [`  ${held}`])].join("\n"), {
		action: "drop",
		me,
		dropped: id,
		...(held === undefined ? {} : { held: held.trim() }),
	});
}
