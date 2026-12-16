/**
 * Getting off the team: what holds a session there, and the leave itself.
 *
 * `/team leave` and `/lead` ask the same three questions, and neither extension may import the
 * other, so the body lives here. The words stay with the doors: this module answers facts — the
 * blockers, the bus's result, the label that went and what it freed — plus the sentences every door
 * prints the same way, the blockers' head and the claims that went back.
 *
 * The seat is the one fact that differs by door (`LeaveDoor`): it holds a session on the team for
 * `/team leave`, whose door is `/lead`, and it is not a reason for `/lead` to refuse itself.
 *
 * The blockers are read before the bus is asked, which is the order a leaving session needs: a
 * refusal must leave the team and the standing exactly as they were, never half applied. Joining is
 * `join.ts`'s, next door, and nothing here is added to it: two names, two modules.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Unregister } from "../session/client.ts";
import { cardRef, type Card, holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { actorOf, type SessionName, wordOf } from "../roster/who.ts";
import type { TeamWindow } from "./window.ts";

/**
 * One fact that holds a session on the team, and the verb that frees it.
 *
 * A pair rather than a sentence because {@link formatStillOn} joins the reasons into one head and
 * prints the doors under it: a reader who leaves twice with the same card is owed the verb, not the
 * reasoning that led to it.
 */
/** One fact that holds a session on the team, and the verb that frees it. */
export interface LeaveBlocker {
	/** The fact, as the head sentence joins it: `#935 execute is yours`. */
	reason: string;
	/** The verb that frees it, with the one clause a reader needs beside it. */
	door: string;
}

/** The blockers as one refusal: the reasons in one head, then each door under it. */
export function formatStillOn(blockers: readonly LeaveBlocker[]): string {
	const head = `team: still on the team — ${blockers.map((blocker) => blocker.reason).join(" and ")}.`;
	return [head, ...blockers.map((blocker) => `  ${blocker.door}`)].join("\n");
}

/**
 * The claims a leave gave back, as every door prints them.
 *
 * One sentence in the module that knows the facts, because the two doors print it verbatim: a second
 * copy of this line is a second place a claim's path would reach a frame without
 * {@link sanitizeLine}, and a path is another session's text.
 */
export function formatReleased(released: readonly string[]): string | undefined {
	if (released.length === 0) return undefined;
	return `Released: ${released.map(sanitizeLine).join(", ")}.`;
}

/**
 * Whose door is asking, which decides whether the seat holds this session on the team.
 *
 * `/team leave` is refused by the seat — its door is `/lead` — while `/lead` is the door that gives
 * the seat back: the same fact holds a session for one caller and is the caller's own move for the
 * other. A leave that could not tell them apart would either strand a seated session or refuse the
 * toggle that was meant to free it.
 */
export type LeaveDoor = "team" | "lead";

/**
 * What holds this session on the team, each with the verb that frees it.
 *
 * The seat comes first for `/team leave`, then every open card the session holds. The seat leads
 * because a leave from that door would otherwise give back a session whose next sign put it on the
 * bus again; the cards follow in the store's order, and each door is the verb that frees it rather
 * than advice about it. The seat's own door passes `"lead"`: it is giving the seat back, so the seat
 * is its move rather than a reason to refuse.
 */
export async function leaveBlockers(input: {
	/** The cards' store, or the board session that reads the same store. */
	session: { store(cwd: string): Promise<{ list(): Promise<Card[]> }> };
	cwd: string;
	name: SessionName;
	door: LeaveDoor;
}): Promise<LeaveBlocker[]> {
	const me = actorOf(input.name);
	const blockers: LeaveBlocker[] = [];
	if (me.seat !== undefined && input.door === "team") {
		blockers.push({
			reason: "this session holds the board's seat",
			door: "/lead drop — gives the seat back, and the page is not touched.",
		});
	}
	const store = await input.session.store(input.cwd);
	for (const card of await store.list()) {
		if (card.lane === "done" || !holds(card, me)) continue;
		blockers.push({
			reason: `${cardRef(card.id)} ${card.lane} is yours`,
			door: `card release ${card.id} — with no record, only the lead can take it back.`,
		});
	}
	return blockers;
}

/** What a leave answered, as facts: the door that prints them decides the words. */
export type LeaveFacts =
	/** Something still holds this session: nothing was asked and nothing changed. */
	| { kind: "blocked"; blockers: LeaveBlocker[] }
	/** The bus refused the leave, in its own sentence. */
	| { kind: "failed"; error: string }
	/** The bus had no record of this session: the answer asked for, with no name to give up. */
	| { kind: "absent" }
	/** Off the team: the name that went with the row, and the claims it freed. */
	| { kind: "gone"; name: string; released: readonly string[] };

/**
 * Leave the team: the blockers, then the bus's record.
 *
 * One `who()` serves both questions — it reads this session's own row, so a leave that asked twice
 * would read the roster twice — and it is asked before the blockers so the seat is read from the same
 * record the leave ends under. The name goes with the row: a name lives on the record, so a session
 * that leaves returns the word to the pool and nothing has to be dropped afterwards.
 */
export async function leaveTeam(input: {
	session: TeamWindow;
	ctx: ExtensionContext;
	leave: Unregister;
	door: LeaveDoor;
}): Promise<LeaveFacts> {
	const name = await input.session.who(input.ctx, input.ctx.cwd);
	const blockers = await leaveBlockers({ session: input.session, cwd: input.ctx.cwd, name, door: input.door });
	if (blockers.length > 0) return { kind: "blocked", blockers };
	const left = await input.leave.unregister(input.ctx);
	if (!left.ok) return { kind: "failed", error: left.error };
	if (!left.removed) return { kind: "absent" };
	return { kind: "gone", name: wordOf(name), released: left.released };
}
