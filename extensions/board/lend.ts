/**
 * `/board lend <id> [<term>]` — the one word that lends a session the pen.
 *
 * Its own module because `commands.ts` is the surface and this is one word's grammar: a card and a
 * bounded term, the refusal a person reads when the card owes no signature, and the line naming who may
 * sign and until when. The session is never named on the line — the person is looking at the ask it made,
 * so the ask names it.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { cardRef, normalizeCardId } from "../../lib/workflow/card.ts";
import { messageOf } from "../../lib/errors.ts";
import { personActor } from "../../lib/workflow/signs.ts";
import type { MutateResult } from "../../lib/workflow/store.ts";
import type { Door, Line, WordParse } from "./commands.ts";

/**
 * `/board lend <id> [<term>]`: lend the session that presented this card the pen, for a while.
 *
 * The word is the lane's and the term is the one argument — a pen that outlives the task is the role this
 * word exists to take away, so the number is bounded and the default is short. Everything the record
 * keeps is `lend`'s: the session's id, the sign the lane owed, and the deadline.
 */
export async function lendLine(door: Door, ctx: ExtensionCommandContext, parsed: WordParse): Promise<Line> {
	const id = parsed.card === undefined ? undefined : normalizeCardId(parsed.card);
	if (id === undefined) return { text: "board: lend needs a card id — e.g. /board lend 4 15m", tone: "info" };
	const minutes = parsed.tail === undefined ? undefined : minutesOf(parsed.tail);
	if (minutes !== undefined && "error" in minutes) return { text: `board: ${minutes.error}`, tone: "info" };
	let result: MutateResult;
	try {
		const store = await door.session.store(ctx.cwd);
		result = await store.mutate(
			id,
			{ kind: "lend", ...(minutes === undefined ? {} : { minutes: minutes.value }) },
			personActor(),
			door.session.now(),
		);
	} catch (error) {
		return { text: `board: lend ${cardRef(id)} failed — ${messageOf(error)}`, tone: "error" };
	}
	if (!result.ok) return { text: `board: ${result.error}`, tone: "info" };
	const grant = result.card.contract?.delegation;
	if (grant === undefined) {
		return { text: `board: ${cardRef(id)} kept no grant, which is a bug worth reporting.`, tone: "error" };
	}
	return {
		text: `board: ${cardRef(id)} — ${grant.label} may \`/board sign ${id}\` until ${clockOf(grant.until, door.session.now())}, once.`,
		tone: "info",
	};
}

/** `15m`, `15`, or the sentence saying the term is not one: the argument a person types. */
function minutesOf(raw: string): { value: number } | { error: string } {
	const match = /^(\d{1,3})m?$/.exec(raw.trim().toLowerCase());
	const value = match === null ? Number.NaN : Number(match[1]);
	if (!Number.isInteger(value)) return { error: `a term is minutes, like 15m — "${raw}" is not one.` };
	return { value };
}

/** A moment as the line a reader acts on: how long that is from now, and when it is. */
function clockOf(until: number, now: number): string {
	const minutes = Math.max(0, Math.round((until - now) / 60_000));
	const when = new Date(until).toISOString().slice(11, 16);
	return `${minutes === 1 ? "1 minute" : `${minutes} minutes`} (${when})`;
}
