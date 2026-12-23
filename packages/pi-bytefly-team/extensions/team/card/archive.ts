/**
 * Folding finished cards away: the one sweep behind `card` action `sweep`.
 *
 * Archiving is one way — nothing un-archives — so the sweep is defined by what it refuses to
 * take: a finished card an open card still waits on stays on the board, because the link
 * survives the archive while the record loses the card it names. The set is `round.archivable`,
 * so the count the rollup prints and the cards a sweep moves are the same rule, not two.
 *
 * It can also be given a bound — `--older-than 30d` — so a card that finished this morning stays
 * where a reader looks for what just shipped. The bound is a choice rather than a default: an
 * archive that quietly stopped taking work would be a surprise, and a sweep that never says what
 * it left behind reads as "that was all of it" in the one sentence a person reads.
 */

import { textResult, toolError } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { type Card, laneSince } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardArg, cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { archivableOf } from "../board/round.ts";
import { parseAge, plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { BoardStore } from "./door.ts";
import type { SweepBound } from "./bound.ts";
import { formatArchived } from "./row.ts";
import { refusal } from "./answer.ts";
import type { ArchiveOutcome, BoardDetails } from "./answer.ts";

/** What a caller's `olderThan` said: the bound, no bound at all, or the sentence refusing it. */
export type BoundRead = { ok: true; bound?: SweepBound } | { ok: false; error: string };

/**
 * The bound a spec names, or the sentence saying it names none.
 *
 * Both doors start from words a person typed, and both must refuse the same things in the same
 * sentence — most of all a bound that lost its flag (`olderThan: "30"`), whose shape is a card
 * id. Nothing is swept when this refuses, which the sentence says rather than leaves to be hoped.
 */
export function boundOf(spec: string | undefined): BoundRead {
	if (spec === undefined) return { ok: true };
	const ms = parseAge(spec);
	if (ms === undefined) {
		return { ok: false, error: `"${spec}" is not an age — write one like 30d, 12h, or 90m. Nothing was swept.` };
	}
	return { ok: true, bound: { spec, ms } };
}

/**
 * When a card finished, as far as its own file says.
 *
 * `laneSince` is the fact — the stamp of the transition into the lane the card is in — and a file
 * whose log was elided has only `updatedAt`. The fallback keeps a card longer than its lane age
 * rather than shorter, which is the direction a bound has to err in: a note on a finished card
 * means somebody is still reading it.
 */
export function cardClosedAt(card: Card): number {
	return laneSince(card) ?? card.updatedAt;
}

/**
 * Archive every finished card that nothing open still waits on, and that clears the bound.
 *
 * Best-effort over the board: a card that changed underneath the sweep is reported, because
 * "every finished card" must not read as fewer without a reason. `cards` is what the caller
 * already read, so a caller that just printed the rollup does not read the board twice. `within`
 * is the bound, absent for a sweep of everything.
 */
export async function sweepFinished(
	store: BoardStore,
	actor: Actor,
	now: number,
	cards?: readonly Card[],
	within?: SweepBound,
): Promise<ArchiveOutcome> {
	const board = cards ?? (await store.list());
	const done = board.filter((card) => card.lane === "done");
	const archivable = new Set(archivableOf(board, done).map((card) => card.id));
	const result: ArchiveOutcome = {
		moved: [],
		failed: [],
		kept: [],
		held: [],
		...(within ? { bound: within.spec } : {}),
	};
	for (const card of done) {
		if (!archivable.has(card.id)) {
			result.kept.push(card.id);
			continue;
		}
		if (within !== undefined && now - cardClosedAt(card) < within.ms) {
			result.held.push(card.id);
			continue;
		}
		const outcome = await store.mutate(card.id, { kind: "archive" }, actor, now);
		if (!outcome.ok) result.failed.push({ card: card.id, error: outcome.error });
		else if (outcome.changed) result.moved.push(card.id);
	}
	return result;
}

/** Which form of the verb was asked: one card, or a sweep with an optional bound. */
export interface ArchiveNames {
	/** The one card `card archive` names. */
	card?: string;
	/** The age bound `board archive` sweeps with. */
	olderThan?: string;
}

/**
 * `sweep`: a finished card leaves the board without being destroyed.
 *
 * One card named by `id`, or — with none — every finished card, because clearing a board is the errand
 * and a lead should not run sixty calls. Each move is its own locked read-check-write, so a sweep is
 * best-effort (a rival's move can still be refused) and reports what it set aside. It was two verbs
 * (`archive` for one, the bound for many) until the surface review folded them: one act, two arities,
 * and a call that names both asks for two errands.
 */
export async function archiveCards(
	store: BoardStore,
	me: BoardDetails["me"],
	args: ArchiveNames,
	now: number,
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	if (args.card !== undefined && args.olderThan !== undefined) {
		const message = "A sweep names one card or a bound, not both.";
		const failure: BoardDetails & { error: string } = {
			action: "sweep",
			me,
			error: message,
			archive: { moved: [], kept: [], held: [], failed: [] },
		};
		return toolError(message, failure);
	}
	if (args.card !== undefined) {
		const arg = cardArg(args.card);
		if ("error" in arg) return refusal("sweep", me, arg.error);
		const id = arg.id;
		const result = await store.mutate(id, { kind: "archive" }, me, now);
		if (!result.ok) return refusal("sweep", me, result.error, result.card);
		// Asked twice is one state, not an error: the card is where the caller wanted it.
		if (!result.changed)
			return textResult(`${cardRef(id)} is already archived.`, {
				action: "sweep",
				me,
				archive: { moved: [], kept: [], held: [], failed: [], already: id },
			});
		return textResult(formatArchived([id]), {
			action: "sweep",
			me,
			archive: { moved: [id], kept: [], held: [], failed: [] },
		});
	}
	// One sweep for both callers: the numbers the rollup prints and the cards it
	// moves are one rule, and a finished card an open one still waits on is never taken.
	// Read before the board is even listed, so a spec a person mistyped cannot reach a sweep.
	const read = boundOf(args.olderThan);
	if (!read.ok) return refusal("sweep", me, read.error);
	const swept = await sweepFinished(store, me, now, await store.list(), read.bound);
	if (swept.moved.length === 0 && swept.failed.length === 0 && swept.kept.length === 0 && swept.held.length === 0) {
		return textResult("No finished cards to archive.", {
			action: "sweep",
			me,
			archive: { moved: [], kept: [], held: [], failed: [] },
		});
	}
	return textResult(sweepText(swept), { action: "sweep", me, archive: swept });
}

/**
 * What a sweep says it did, as one line.
 *
 * Four answers, because four things can happen to the same call: cards folded away, cards held
 * back by a live link, cards the bound left where they are, and cards the store refused. A sweep
 * that only reported the first would read as a board with less history than it has — and a bounded
 * one that stayed silent about the bound would read as "that was all of it".
 */
export function sweepText(result: ArchiveOutcome): string {
	const parts: string[] = [];
	if (result.moved.length > 0) parts.push(formatArchived(result.moved));
	if (result.kept.length > 0) {
		const them = result.kept.map(cardRef).join(", ");
		parts.push(`${plural(result.kept.length, "card")} kept: an open card still waits on ${them}.`);
	}
	if (result.held.length > 0 && result.bound !== undefined) {
		parts.push(`${plural(result.held.length, "card")} stayed: finished within ${result.bound}.`);
	}
	for (const entry of result.failed) {
		parts.push(`${cardRef(entry.card)} was not archived (${entry.error}).`);
	}
	return parts.length === 0 ? "No finished cards to archive." : parts.join(" ");
}
