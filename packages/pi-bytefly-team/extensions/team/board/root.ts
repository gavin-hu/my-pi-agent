/**
 * The one root a repository's round keeps, and the roots it is adopted from.
 *
 * The board and the bus used to be two directories beside each other — `repos/<id>/board` and
 * `repos/<id>/session-bus` — and the team read both. They are one root now, because they are one
 * subject: the cards are what the round works on, the mail is what it says to itself, and the
 * seat is who holds the pen. A root per subject also means one lock, one clock and one sweep,
 * which is why the names live here rather than in the two modules that used to spell them.
 *
 * Two shapes, one module: {@link teamPaths} names what is *in* the root, and
 * {@link adoptionSources} names what an older build left *outside* it, with the entries each of
 * those roots may hold. The second is what `adoptStoreDir` walks, so a machine that has run either
 * of the two previous layouts — the flat one, then the per-repository one — arrives here with its
 * cards, mail, claims, heartbeat and seat.
 *
 * Names only: no file is opened, stat'd or written here, which is why the floor's own modules can
 * agree about the layout without any of them reading the disk.
 */

import { dirname, join } from "node:path";
import { ESCALATION_DIR_NAME } from "./escalation.ts";
import { type AdoptEntry } from "@gavin-hu/pi-bytefly/lib/record/store/adopt.ts";
import {
	ARCHIVE_DIR_NAME,
	BOARD_DIR_NAME,
	CARDS_DIR_NAME,
	ENDED_DIR_NAME,
	NEXT_ID_FILE,
	boardDirFor,
	boardPaths,
} from "./path.ts";
import {
	busPaths,
	BUS_DIR_NAME,
	CLAIMS_DIR_NAME,
	HOSTS_DIR_NAME,
	MAIL_DIR_NAME,
	MEMBERS_DIR_NAME,
	legacyBusDir,
} from "../session/layout.ts";
import { repoStoreDir } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { PLANS_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";

/** The directory under `repos/<id>/` a repository's round is filed in. */
export const TEAM_DIR_NAME = "team";

/** The retirement document, beside the cards and the seat's lease. */
export const TEAM_FILE = "team.json";

/** The seat's lease, beside the cards and the retirement document. */
export const SEAT_FILE = "seat.json";

/** The directory the old standings store lived in. */
export const LEGACY_DIR = "standings";

/** What the old standings directory is renamed to, which is how a second run knows the work is done. */
export const LEGACY_DONE_DIR = "standings.v1";

/** The shared human queue: one file per person-addressed message. */
export const HUMAN_DIR_NAME = "human";

/**
 * The pointer this machine's page left in the store: which tab a session opened, and its token.
 *
 * It lives in the store because the tab has to survive a reload, and in *this* module because the
 * page is one surface of the round: the extension that mounts it may not spell a store path of its
 * own, so it imports this one.
 */
export const PAGE_FILE = "page.json";

/** The dispatch ledger: which session each active debt woke, or which human message carries it. */
export const DISPATCH_FILE = "dispatch.json";

/** One root, named once: every directory and loose file the round keeps. */
export interface TeamPaths {
	/** The root itself. */
	dir: string;
	/** The card pile: one file per card, in lane order by file name. */
	cards: string;
	/** Where a dropped card leaves its record. */
	ended: string;
	/** Where a finished card is set aside. */
	archive: string;
	/** One record per session on the bus. */
	members: string;
	/** One inbox directory per session. */
	mail: string;
	/** The shared human queue: messages addressed to `person`, not to a session. */
	human: string;
	/** The escalation ledger: what asked the person, with its reason code and line. */
	escalations: string;
	/** The debt dispatch ledger: what each active debt woke, or where it escalated. */
	dispatch: string;
	/** One file per claimed path. */
	claims: string;
	/** One file per machine that has written here, the heartbeat a foreign claim lapses on. */
	hosts: string;
	/** The counter two machines agree a card's id through. */
	nextId: string;
	/** The lease: which session holds the seat, and until when. */
	seat: string;
	/** The team's stated names and the standing a retired join left. */
	team: string;
	/** This machine's page pointer. */
	page: string;
}

/** Where one repository's round lives. */
export function teamDirFor(agentDir: string, id: string): string {
	return repoStoreDir(agentDir, id, TEAM_DIR_NAME);
}

/**
 * The root's layout.
 *
 * Composed rather than re-spelled: the card names are `board/path.ts`'s and the mail names are
 * `session/layout.ts`'s, so the two readers that never went through a board — the mailbox, the
 * roster, the ledger — keep deriving their directories from the module that owns the spelling.
 */
export function teamPaths(dir: string): TeamPaths {
	const cards = boardPaths(dir);
	const bus = busPaths(dir);
	return {
		dir,
		cards: cards.cards,
		ended: cards.ended,
		archive: cards.archive,
		members: bus.members,
		mail: bus.mail,
		human: join(dir, HUMAN_DIR_NAME),
		escalations: join(dir, ESCALATION_DIR_NAME),
		dispatch: join(dir, DISPATCH_FILE),
		claims: bus.claims,
		hosts: bus.hosts,
		nextId: join(dir, NEXT_ID_FILE),
		seat: join(dir, SEAT_FILE),
		team: join(dir, TEAM_FILE),
		page: join(dir, PAGE_FILE),
	};
}

/**
 * The round's own directory, from a plan store filed beside it.
 *
 * Every per-repository store is filed as `<agent-dir>/repos/<id>/<concept>`, so a plan store's round
 * is the sibling `team/` — one directory up and across, which is arithmetic rather than an identity:
 * a machine-wide sweep has no working directory to ask git about, and the store's own id is the only
 * thing it and the round are guaranteed to share.
 *
 * It lives here rather than in the plan-side reader that used to spell it, because the name the
 * arithmetic uses is this module's: a sibling spelled elsewhere is a second spelling, and the two
 * disagreed the day the root was renamed.
 */
export function roundDirBesidePlans(planDir: string): string {
	return join(dirname(planDir), TEAM_DIR_NAME);
}

/** The inverse arithmetic: the plan store beside a round directory. */
export function plansDirBesideRound(roundDir: string): string {
	return join(dirname(roundDir), PLANS_DIR_NAME);
}

/**
 * The entries a board root can hold, in the order adoption must carry them.
 *
 * The counter is last of the trio on purpose: `nextCardId` takes the larger of the counter and the
 * highest card it can see, so a counter that arrives without its pile reissues ids — the one loss a
 * store move must never cause. The order is the dependency, and `adoptStoreDir` stops at the first
 * entry it cannot carry.
 */
export const BOARD_ADOPT_ENTRIES: readonly AdoptEntry[] = [
	CARDS_DIR_NAME,
	ENDED_DIR_NAME,
	ARCHIVE_DIR_NAME,
	NEXT_ID_FILE,
	SEAT_FILE,
	TEAM_FILE,
	PAGE_FILE,
	LEGACY_DIR,
	LEGACY_DONE_DIR,
];

/**
 * The names an older build filed the bus's two renamed directories under.
 *
 * These are the only entries adoption renames: a session's record was `sessions/` and an inbox was
 * `inbox/`, and they are `members/` and `mail/` in the shared root. Spelled here because this is the
 * one module that knows what the old layout was called.
 */
const LEGACY_MEMBERS_DIR_NAME = "sessions";
const LEGACY_MAIL_DIR_NAME = "inbox";

/** The entries a bus root can hold — the records, the mail, the claims, the heartbeats. */
export const BUS_ADOPT_ENTRIES: readonly AdoptEntry[] = [
	{ from: LEGACY_MEMBERS_DIR_NAME, to: MEMBERS_DIR_NAME },
	{ from: LEGACY_MAIL_DIR_NAME, to: MAIL_DIR_NAME },
	CLAIMS_DIR_NAME,
	HOSTS_DIR_NAME,
];

/** One root an older build may have filed state in, and the entries it may hold. */
export interface AdoptSource {
	/** The old root. */
	from: string;
	/** The entries to carry, in the order the move must make them. */
	entries: readonly AdoptEntry[];
}

/**
 * The roots this repository's state may be in, newest layout first.
 *
 * Four, because two builds came before this one: the flat spelling under the agent directory, and
 * the per-repository spelling that replaced it. Within each pair the newer root is asked first, so
 * a machine that ran the intermediate release keeps the state it moved there rather than the copy
 * it left behind — a destination that already holds something is kept, never overwritten.
 */
export function adoptionSources(input: { agentDir: string; id: string; key: string }): readonly AdoptSource[] {
	const { agentDir, id, key } = input;
	return [
		{ from: repoStoreDir(agentDir, id, BOARD_DIR_NAME), entries: BOARD_ADOPT_ENTRIES },
		{ from: boardDirFor(agentDir, key), entries: BOARD_ADOPT_ENTRIES },
		{ from: repoStoreDir(agentDir, id, BUS_DIR_NAME), entries: BUS_ADOPT_ENTRIES },
		{ from: legacyBusDir(agentDir)({ key }), entries: BUS_ADOPT_ENTRIES },
	];
}
