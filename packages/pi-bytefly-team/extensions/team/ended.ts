/**
 * The cards a session that stopped answering left behind.
 *
 * A crashed worker's card otherwise holds a WIP slot until a person notices and reclaims it, and
 * the fact is already trustworthy: `#396` made `gone` pid-checked, and the reclaim gate reads it.
 * So the sweep at a turn start does what that gate already allows a peer to do, through the same
 * operation — the store decides, and a card whose owner turns out to be running is refused and left
 * where it is.
 *
 * One roster read for the whole board: the fact is one directory of records, so it is read once and
 * asked per owner rather than a directory read per card. `quiet` is swept only past
 * {@link QUIET_GRACE_MS}, because a turn longer than one heartbeat looks exactly like a stopped
 * session and three is longer than any turn this board expects.
 *
 * One verb, because one fact is what a sweep has: the owner's record stopped answering. A name is not
 * an identity — two sessions wear one in a row — so nothing here reads a label to decide whose a card
 * is; the owner id `holds` compares is the whole question (#918).
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { laneFacts } from "./card/view.ts";
import { actorOf, type BoardSession } from "./card/session.ts";
import { listOf } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { SESSION_TTL_MS } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { presenceOf } from "./roster/who.ts";

/**
 * How quiet a record has to be before its cards are the board's: three heartbeats.
 *
 * One heartbeat is a turn, and a turn spent in a long tool call is not a stopped session — this
 * repository's own suite lock waits ten minutes, which is exactly one. Three is the first number
 * that is longer than any turn the board expects, and a person who wants a card back sooner has
 * `release from`, which reads the same roster.
 */
const QUIET_GRACE_MS = 3 * SESSION_TTL_MS;

/** What a sweep needs of the session, so a suite drives it without a bus. */
export type SweepSession = Pick<BoardSession, "store" | "who" | "ownRoster" | "now">;

/** `a and b`, never `a, and b`: a bullet in the first turn is one sentence, and two is the common case. */
function listed(items: readonly string[]): string {
	return items.length === 2 ? items.join(" and ") : listOf(items, "and");
}

/**
 * Hand a stopped session's cards back to the pool, and say which.
 *
 * The owner's record is the fact, and it is the bus's: a card whose owner stopped is one nobody is
 * holding, so it goes back to the pool — which is what the reclaim gate already lets a peer do.
 * A card this session holds is not its to release, and the id `holds` compares is the one that
 * answers that: a `/resume` keeps the id it carries, and a `/new` keeps the record (#915), so the
 * session that just came back already owns its own cards.
 *
 * Refusals are skipped rather than reported: a refusal is a race (another session swept the same
 * card) or a record that changed between the read and the write, and the store's locked
 * read-check-write has already decided. Only a write that changed something is counted, so the
 * clause names exactly what this session wrote.
 */
export async function releaseEnded(session: SweepSession, ctx: ExtensionContext): Promise<string | undefined> {
	try {
		const me = actorOf(await session.who(ctx, ctx.cwd));
		const store = await session.store(ctx.cwd);
		// Read with this machine named: `gone` is a verdict on a *process*, and a read that names none
		// marks every hosted record foreign, which skips its pid and leaves a crashed owner `live` for
		// its whole heartbeat TTL — the ten minutes this sweep exists to cut short.
		const roster = await session.ownRoster(ctx.cwd);
		// No bus is the single-session board: nobody else owns a card, so there is nothing to sweep.
		if (roster === undefined) return undefined;
		const { cards } = await store.scan();
		const now = session.now();
		const released: string[] = [];
		for (const card of cards) {
			if (card.owner === undefined || laneFacts(card.lane).terminal) continue;
			// A card this session holds is not its to release. A `/resume` that kept the id is already the
			// holder by it, and the record the crashed process left behind is gone by pid — so this sweep,
			// which runs right after the re-claim of those same paths, would take back what it just resumed.
			if (holds(card, me)) continue;
			const state = presenceOf(roster, card.owner, now, QUIET_GRACE_MS);
			if (state !== "gone" && state !== "quiet") continue;
			const holder = { owner: card.owner, state };
			const result = await store
				.mutate(card.id, { kind: "reclaim", holder, swept: true }, me, now)
				.catch(() => undefined);
			if (result?.ok !== true || !result.changed) continue;
			released.push(cardRef(card.id));
		}
		if (released.length === 0) return undefined;
		// `a and b`, never `a, and b`: a bullet in the first turn is one sentence, and two cards is
		// the common case. The clause is the same shape `stray-fields` uses for the same reason.
		const from = released.length === 1 ? "a session that stopped answering" : "sessions that stopped answering";
		return `released ${listed(released)} from ${from}`;
	} catch {
		// A board that cannot be read is not a reason to fail the turn it was read for.
		return undefined;
	}
}
