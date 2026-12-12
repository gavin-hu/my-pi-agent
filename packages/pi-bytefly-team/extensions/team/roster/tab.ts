/**
 * The Team tab's rows: one per session on the bus, the word each is drawn by, and the signature that
 * decides when a frame is re-sent.
 *
 * Split out of `view.ts` when the frame's owner rows had to carry an `id` beside their label (#925):
 * that file is named at the module bar and may only fall, and this half is a behaviour of its own —
 * who is here, what to call them, and when a repaint is owed — rather than a lane's. The frame still
 * owns the shape a client knows; it reaches these rows through here.
 */

import { type RosterState, rosterStateOf } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { displayName, type TeammateRow, teammateOf } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";

/** One session on the repository's bus, as the Team tab lists it. */
export interface ViewTeammate {
	/**
	 * The session's id: what a join keys on, now that two sessions may hold one name (#925).
	 *
	 * A card's owner carries an id too, so a row and the cards under it pair by identity rather than by
	 * the word they happen to share — the label stays the row's title and its tooltip.
	 */
	id: string;
	/**
	 * The name the session's record carries, or the tail of its id when it carries none.
	 *
	 * The page draws this, because it is the word every other surface settled on (#1059): `/team`,
	 * the footer chip and a card's own notes name a session the same way.
	 */
	name: string;
	/**
	 * The bus's own label for the record — the same word this build writes (`label = name`, else the
	 * id's tail), kept because a page keys rows and tooltips by it.
	 */
	label: string;
	/** `live` while its heartbeat holds, `quiet` once the record has aged out, `gone` once its process is not running. */
	state: RosterState;
	/** When it last proved it was there. */
	seen: number;
	/** Messages waiting in its inbox. */
	mail: number;
	/**
	 * Message files in its inbox this build cannot parse; absent when there are none.
	 *
	 * Kept beside `mail` rather than folded into it: the count is what its owner can open, and
	 * this is what the page has to say exists without promising a row.
	 */
	refused?: readonly string[];
	/** Whether it is listening for mail; absent means its record does not say so. */
	listening?: boolean;
	/**
	 * How many of its asks have sat past the bound, and the oldest one's age, when it has any.
	 *
	 * Absent rather than zero: a card drawing `0 overdue` would say the session is caught up, which
	 * the roster never claims — a record that says nothing about its asks is not a promise either way.
	 * The age is carried beside the count because the column has room for the count and not for the
	 * age, and both are what the terminal prints, so the two surfaces read one fact (#1221).
	 */
	overdue?: { count: number; age: string };
	/**
	 * Whether the bus says it is inside a turn right now; absent when it is not.
	 *
	 * A stamp is believed only beside a fresh heartbeat: a process that died mid-run left
	 * `turnAt` behind, and a `quiet` record says nothing about what it is doing. Absent rather
	 * than `false`, the idiom every other derived flag on a card follows — a fact that is not
	 * there is not drawn.
	 */
	working?: true;
	/**
	 * When the turn it is in began, present only while {@link working} is.
	 *
	 * The turn's own clock, and the only number on a row's activity word: `working` alone cannot
	 * tell a long think from a stuck one, and the age is drawn by the page's ticker rather than by
	 * a frame, so it is signed as the instant it counts from and never as the age itself.
	 */
	turnAt?: number;
	/**
	 * The name of the machine this session is on, when it is not this one.
	 *
	 * Drawn as a chip, and absent on this machine's own rows: a fleet tab that said "on studio"
	 * beside every row would be saying nothing about the ones a lead can act on directly.
	 */
	machine?: string;
	/**
	 * Whether this row holds the board's seat, from the lease's holder id; absent when not.
	 *
	 * The seat is the lead's role, so this is the one row a reader looks for: it is pinned first and
	 * carries the `lead` chip. The id is what compares — a lease records an identity, so a rename or a
	 * handover moves the mark with no write.
	 */
	lead?: true;
}

export type { TeammateRow };

/** The roster as the page shows it, ordered so a repaint never reorders it. */
export function teammatesOf(
	roster: readonly TeammateRow[],
	seatId: string | undefined,
	now: number,
	names: ReadonlyMap<string, string>,
): ViewTeammate[] {
	return roster
		.map((session) => {
			// Once, because the rule can cost a process: a quiet record with a start token is
			// settled by asking the host about that pid — never for a record another machine wrote.
			const state = rosterStateOf(session, now);
			const machine = session.foreign === true && session.host !== undefined ? names.get(session.host) : undefined;
			// The name the record carries — projected by `namedRows`, or read off the block here — else the
			// id's tail: one word every row carries, so a fragment never has to know which half it was handed.
			const name = displayName({ id: session.id, name: session.name ?? teammateOf(session.details)?.name });
			return {
				id: session.id,
				name,
				label: session.label,
				state,
				// A turn is believed only while the session that wrote it is still there: a crash
				// mid-run leaves the stamp, and a session whose heartbeat has aged is not at work.
				// Both words or neither: the age is what makes `working` readable, so a stamp the row does
				// not believe is not carried beside it either.
				...(state === "live" && session.turnAt !== undefined ? { working: true as const, turnAt: session.turnAt } : {}),
				...(seatId !== undefined && session.id === seatId ? { lead: true as const } : {}),
				seen: session.lastSeen,
				mail: session.mail,
				...(session.overdue === undefined ? {} : { overdue: session.overdue }),
				...(session.refused === undefined ? {} : { refused: session.refused }),
				// A record that does not say is not a promise either way, so the fact is left out
				// rather than drawn as "not listening".
				...(session.watching === undefined ? {} : { listening: session.watching.armed }),
				...(machine === undefined ? {} : { machine }),
			};
		})
		.sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The refused names in a signature, or nothing when there are none.
 *
 * A file becoming unreadable moves no card and changes no count, so the names are the only part of
 * the signature that moves — and an inbox with none must sign exactly what it signed before. Two
 * halves of one frame's signature carry it (this module's roster, and the queue `view.ts` assembles),
 * so it is exported rather than spelled twice.
 */
export function refusedSuffix(names: readonly string[] | undefined): string {
	return names === undefined || names.length === 0 ? "" : `:${names.join("+")}`;
}

/**
 * The overdue pair in a signature, or nothing when the row carries none.
 *
 * The count and the age are both signed: a chip whose title names the age goes stale on a repaint
 * that saw only the count change, and the age moves at a unit boundary rather than every second, so
 * signing it costs a frame an hour instead of one per tick.
 */
function overdueSuffix(overdue: { count: number; age: string } | undefined): string {
	return overdue === undefined ? "" : `:${overdue.count}:${overdue.age}`;
}

/**
 * What a frame must know about the roster; `seen` is left out on purpose.
 *
 * A turn's start is signed and its age is not: the start is fixed for the length of the turn, so a
 * frame is pushed when a turn begins or ends, and the ticker moves the number in between. `seen` is
 * the other way round — a heartbeat is not news, and signing it would push a frame every ten seconds.
 */
export function rosterSignature(teammates: readonly ViewTeammate[] | undefined): string {
	if (teammates === undefined) return "";
	return (
		"|" +
		teammates
			.map(
				(teammate) =>
					`${teammate.id}:${teammate.label}:${teammate.name}:${teammate.state}:${teammate.mail}:${teammate.listening}:${String(teammate.working)}:${teammate.turnAt ?? ""}:${String(teammate.lead)}${overdueSuffix(teammate.overdue)}${refusedSuffix(teammate.refused)}`,
			)
			.join(",")
	);
}
