/**
 * What a read answers: the board, one card, the lead's rollup, and the archive.
 *
 * Three answers and two tools. `board read` is the collection — the board itself, or the pile behind
 * `archived: true` — narrowed by a lane, a query, or the cards this session holds. `card show` is the
 * one card the id names, read from the board or from the archive beside it, because a finished card is
 * still a record a reader may want to look at. The words are `row.ts`'s; what this module decides is
 * which card, which lane, and which refusal.
 *
 * Reached with `import()` from the call that lists, the way `archive.ts` is: none of it is needed
 * before a `list` arrives, so a session that never lists pays nothing for it and the board's entry
 * keeps the static graph `test/dependencies.test.ts` measures.
 */

import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { BoardDeferred } from "../round.ts";
import { textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { planIsGone } from "./artifact.ts";
import { holds, matchesQuery } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardArg, cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { indexOf } from "@gavin-hu/pi-bytefly/lib/record/board/links.ts";
import { buildRound } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import { formatRound, withLiveOwner } from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";
import type { BoardStore } from "./door.ts";
import type { TeammateRow } from "@gavin-hu/pi-bytefly/lib/record/team/tab.ts";
import { formatArchive, formatBoard, formatBoardScreen, formatCard } from "./row.ts";
import { refusal } from "./answer.ts";
import type { CardArgs } from "./params.ts";
import type { AnyVerb, CardAction } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import type { BoardDetails } from "./answer.ts";

/**
 * The roster as the rows a listing prints, with the team's name where a record carries one.
 *
 * Both the board and the archive read their owner words through this, so one listing cannot name a
 * session two ways. `namedRows` is the same body the page's snapshot uses, and it reads nothing: since
 * #1099 the name is on the record the roster read already opened.
 */
async function named(
	roster: readonly RosterSession[] | undefined,
	defer: BoardDeferred,
): Promise<readonly TeammateRow[] | undefined> {
	if (roster === undefined) return undefined;
	const { namedRows } = await defer.teammate.get();
	return namedRows(roster);
}

/** `board read`: the board, the lead's rollup, or the archive. */
export async function read(
	store: BoardStore,
	action: CardAction,
	me: BoardDetails["me"],
	args: CardArgs,
	roster: () => Promise<readonly RosterSession[] | undefined>,
	defer: BoardDeferred,
	// The one surface difference on this verb: the board's own command prints a screen a person scans,
	// while the tool returns the report a model reads. Both are this same scan and these same filters,
	// which is what keeps the two bodies from disagreeing about which cards exist.
	screen = false,
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	// The roster is read for every listing, not only a rollup: a card shows its owner by the name the
	// session answers to now, and a rename moves the record rather than the card. No bus (`undefined`)
	// leaves the label the card kept. A decision that follows: `query` matches the live name, so the
	// dead one matches nothing — the rename is the board saying it no longer answers to it.
	//
	// The team's name is the one a reader is owed (#1083), and since #1099 it rides the record the read
	// already opened — so one read serves both, and there is no directory whose failure could leave a
	// listing half named.
	const read = await roster().catch(() => undefined);
	const rosterRows = await named(read, defer);
	if (args.archived === true) return readArchive(store, action, me, args, rosterRows);
	// One read of the pile answers both questions a listing asks — the cards, and the files the
	// reader refused, which is the difference between "not there" and "there, and unreadable".
	const scanned = await store.scan();
	const cards = scanned.cards.map((card) => withLiveOwner(card, rosterRows));
	const skipped = scanned.skipped;
	// A directory listing, not a read: a listing says what it left aside without opening one.
	const archived = await store.archivedCount();
	const listed = cards.filter(
		(card) =>
			(args.lane === undefined || card.lane === args.lane) &&
			(args.query === undefined || matchesQuery(card, args.query)) &&
			// The same rule a claim is checked against, so "mine" cannot list a card this
			// session could not release.
			(args.mine !== true || holds(card, me)),
	);
	// A finished card is history rather than work, and nothing prunes it — this
	// repository's own board is mostly finished cards — so a listing that names no lane
	// leaves them out and says how many. A named lane and `card` are unchanged; the rollup
	// counts the whole board, which is what makes it a rollup.
	const hiddenDone = args.lane === undefined ? listed.filter((card) => card.lane === "done").length : 0;
	const shown = hiddenDone === 0 ? listed : listed.filter((card) => card.lane !== "done");
	// The rollup is the whole board's answer, so it is printed *after* the listing rather than
	// instead of it: a filter beside `round` asked two questions, and a call that answered only
	// one of them dropped the other without saying so.
	const narrowed = args.lane !== undefined || args.query !== undefined || args.mine === true;
	const listing = screen
		? formatBoardScreen(shown, { hiddenDone, archived, skipped, narrowed })
		: formatBoard(shown, { hiddenDone, archived, skipped, narrowed });
	const details: BoardDetails = {
		action,
		me,
		cards: shown,
		...(narrowed ? { narrowed } : {}),
		...(args.mine === true ? { mine: true } : {}),
	};
	if (args.round !== true) return textResult(listing, details);
	const round = buildRound(cards, Date.now());
	const text = `${listing}\n\n${formatRound(cards, round, rosterRows)}`;
	return textResult(text, { ...details, round });
}

/**
 * `read archived: true`: the cards set aside, which no read of the board opens.
 *
 * A lane and a rollup are answers about the board, so asking for the archive with either is refused
 * rather than quietly ignored: the pile is one thing, and every card in it is finished. A query and
 * `mine` narrow it, because both are questions about a card.
 */
async function readArchive(
	store: BoardStore,
	action: CardAction,
	me: BoardDetails["me"],
	args: CardArgs,
	roster: readonly RosterSession[] | undefined,
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	const wrong = (["lane", "round"] as const).filter((field) => args[field] !== undefined);
	if (wrong.length > 0) {
		return refusal(
			action,
			me,
			`archived does not read ${wrong.join(", ")}: the archive is one pile of finished cards, out of the board.`,
		);
	}
	const pile = await store.archived();
	// A finished card's owner can have renamed after the close too, and the pile is read by the same person.
	const cards = pile.cards.map((card) => withLiveOwner(card, roster));
	const shown = cards.filter(
		(card) => (args.query === undefined || matchesQuery(card, args.query)) && (args.mine !== true || holds(card, me)),
	);
	return textResult(formatArchive(shown, pile.skipped), {
		action,
		me,
		cards: shown,
		...(args.mine === true ? { mine: true } : {}),
	});
}

/**
 * `card show`: one card, by the id the call named.
 *
 * Read from the board first and from the archive beside it second, because a finished card is still a
 * record somebody may need to look at — and the sentence says which pile it was found in, so a reader
 * does not try to move a card the board no longer opens. Gone, unreadable, and set aside are three
 * different answers, and each names the one thing a reader can do about it.
 */
export async function showCard(
	store: BoardStore,
	action: AnyVerb,
	me: BoardDetails["me"],
	raw: string,
	now: number,
	roster: () => Promise<readonly RosterSession[] | undefined>,
	planDir: () => Promise<string>,
	defer: BoardDeferred,
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	const arg = cardArg(raw);
	if ("error" in arg) return refusal(action, me, arg.error);
	const id = arg.id;
	// The roster is read for the same reason a board read reads it: a card shows its owner by the name the
	// session answers to now, and a rename moves the record rather than the card.
	const rows = await named(await roster().catch(() => undefined), defer);
	const scanned = await store.scan();
	const card = scanned.cards.map((entry) => withLiveOwner(entry, rows)).find((entry) => entry.id === id);
	if (card !== undefined) {
		// The one stat a read can afford, and the only card it can afford it on: a row carries no plan line,
		// so this is where a reader learns the file it would move on is already gone. The store is resolved
		// for it alone, because a card keeps the plan's name rather than a path.
		return textResult(formatCard(card, indexOf(scanned.cards), now, planIsGone(await planDir(), card)), {
			action,
			me,
			card,
		});
	}
	const pile = await store.archived();
	const aside = pile.cards.map((entry) => withLiveOwner(entry, rows)).find((entry) => entry.id === id);
	if (aside !== undefined) {
		return textResult(`${formatCard(aside)}\n  archived: the record is read-only, and \`drop\` removes it for good.`, {
			action,
			me,
			card: aside,
		});
	}
	const unreadable = scanned.skipped.find((entry) => entry.id === id);
	return refusal(
		action,
		me,
		unreadable === undefined
			? `${cardRef(id)} does not exist.`
			: `${cardRef(id)} is there and this build cannot read it (${unreadable.file}: ${unreadable.why}).`,
	);
}
