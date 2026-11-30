/**
 * The lead's name, through the slot that holds it (#1059).
 *
 * A session is called by the slot it holds, not by a label a join may choose, so taking the seat
 * renames this session the only way a name exists any more: it releases the slots it held and takes
 * the lead's. The ticket on the mode entry is what it takes back on the way out, and both directions
 * are this one call — a name, and the session that answers to it.
 *
 * Loaded by the runtime's `name` seam, so a session that never takes the seat pays nothing for it.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { labelKey } from "../../lib/session-address.ts";
import { releaseOtherSlots, takeStanding } from "../../lib/workflow/standing.ts";
import { holderOf, readSlots, sameHolder } from "../../lib/session-slots.ts";
import { busActorOf, type BoardSession } from "../../lib/workflow/session.ts";

/** What one rename did: why it did not land, and who it displaced when it did. */
export interface NameAnswer {
	/** The slot refused the name; nothing moved. */
	refused?: string;
	/** The name this session took from somebody, who is owed a notice. */
	displaced?: string;
}

/**
 * Make `name` this session's name: release the slots it held, then take this one.
 *
 * The release comes first, because a session holding two slots draws no name at all — `slotNameOf`
 * answers nothing when more than one record fits, which is the rule that keeps a name from being a
 * guess. A release that fails is not the rename's failure: the take is what answers, and the mode's
 * ticket still names the slot to put back.
 *
 * A name this session already holds is no write at all: a seated session re-asserts its name on every
 * turn, and a store rewritten every turn is a file a sync client fights over.
 *
 * `take` displaces a live holder of the name, which is `/lead --take` and nothing else: a seat that
 * quietly took a working session's name would rename a peer mid-turn.
 */
export async function takeName(input: {
	session: BoardSession;
	ctx: ExtensionContext;
	name: string;
	take?: boolean;
}): Promise<NameAnswer> {
	const store = await input.session.store(input.ctx.cwd);
	// One `who()` for the whole call: it reads the slots on every ask now, so a second one here
	// would pay for the same readdir twice. The holder is the **address** — what a standing records and
	// a seat lease records — so `slotNameOf` can find this session again.
	const who = await input.session.who(input.ctx, input.ctx.cwd);
	const holder = holderOf(busActorOf(who));
	const file = { dir: store.dir, lockDir: store.lockDir(), now: input.session.now() };
	const { slots } = await readSlots(store.dir);
	const mine = slots.filter((slot) => slot.holder !== undefined && sameHolder(slot.holder, holder));
	const already = mine.length === 1 && labelKey(mine[0]?.label ?? "") === labelKey(input.name);
	if (already) return {};
	// One body with `/team join`'s release: a session that holds two slots draws no name at all, and the
	// sweep that leaves it one is the record module's, not each door's own copy of it.
	await releaseOtherSlots(file, holder, input.name);
	const roster = await input.session.roster(input.ctx.cwd).catch(() => undefined);
	const written = await takeStanding({ ...file, label: input.name, holder, roster, take: input.take === true });
	if (!written.ok) return { refused: written.error };
	const displaced = written.displaced?.holder?.label;
	return displaced === undefined ? {} : { displaced };
}
