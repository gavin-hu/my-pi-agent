/**
 * The Team tab's rows: one per session on the bus, the word each is drawn by, and the signature that
 * decides when a frame is re-sent.
 *
 * Split out of `view.ts` when the frame's owner rows had to carry an `id` beside their label (#925):
 * that file is named at the module bar and may only fall, and this half is a behaviour of its own —
 * who is here, what to call them, and when a repaint is owed — rather than a lane's. The frame still
 * owns the shape a client knows; it reaches these rows through here.
 */

import { sameLabel } from "../session-address.ts";
import { type RosterSession, type RosterState, rosterStateOf } from "../session-roster.ts";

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
	 * The team's name for the session: the slot that holds it, or the bus's address when none does.
	 *
	 * The page draws this, because it is the word every other surface settled on (#1059): `/team`,
	 * the footer chip and a card's own notes name a session the same way, and an address beside them
	 * read as a second session nobody could find.
	 */
	name: string;
	/**
	 * The bus's address for the session — `my-pi-agent-51d173` — which is what a peer sends to.
	 *
	 * Kept beside the name rather than replaced by it: it is the one spelling `session send` reaches
	 * whatever the team calls the session, and a record that is not on the bus has no other.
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
	/** Whether this is the seat the page is read as. */
	you: boolean;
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
	 * The name of the machine this session is on, when it is not this one.
	 *
	 * Drawn as a chip, and absent on this machine's own rows: a fleet tab that said "on studio"
	 * beside every row would be saying nothing about the ones a lead can act on directly.
	 */
	machine?: string;
	/**
	 * Whether this row holds the board's lead role, from the configured name; absent when not.
	 *
	 * Not the same fact as `you`: the page serves as the lead, so on most boards the two
	 * are one row and the same seat — but a board that renames its lead must still point
	 * at the row its gates will answer, and a reader must be able to see the rename.
	 */
	lead?: true;
}

/**
 * One bus record as the frame is handed it: the record, and the team's word for it when the caller
 * could read a slot.
 *
 * The name is the caller's because settling one reads `standings/` (`slotNameOf`), and this module
 * opens nothing: absent is the ordinary answer for a caller that never read the board's directory,
 * and the row then draws the address, which is what every row drew before the slot existed.
 */
export type TeammateRow = RosterSession & { name?: string };

/** The roster as the page shows it, ordered so a repaint never reorders it. */
export function teammatesOf(
	roster: readonly TeammateRow[],
	meLabel: string,
	lead: string | undefined,
	now: number,
	names: ReadonlyMap<string, string>,
): ViewTeammate[] {
	return roster
		.map((session) => {
			// Once, because the rule can cost a process: a quiet record with a start token is
			// settled by asking the host about that pid — never for a record another machine wrote.
			const state = rosterStateOf(session, now);
			const machine = session.foreign === true && session.host !== undefined ? names.get(session.host) : undefined;
			// The team's word when the caller read a slot, the bus's own when it could not: one name
			// every row carries, so a fragment never has to know which half it was handed.
			const name = session.name ?? session.label;
			return {
				id: session.id,
				name,
				label: session.label,
				state,
				// A turn is believed only while the session that wrote it is still there: a crash
				// mid-run leaves the stamp, and a session whose heartbeat has aged is not at work.
				...(state === "live" && session.turnAt !== undefined ? { working: true as const } : {}),
				...(lead !== undefined && sameLabel(name, lead) ? { lead: true as const } : {}),
				seen: session.lastSeen,
				mail: session.mail,
				...(session.refused === undefined ? {} : { refused: session.refused }),
				// A record that does not say is not a promise either way, so the fact is left out
				// rather than drawn as "not listening".
				...(session.watching === undefined ? {} : { listening: session.watching.armed }),
				...(machine === undefined ? {} : { machine }),
				// A label is a name two machines can hold at once, so an id-less match across hosts
				// would mark the other machine's peer as this seat.
				you: session.foreign !== true && sameLabel(name, meLabel),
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

/** What a frame must know about the roster; `seen` is left out on purpose. */ export function rosterSignature(
	teammates: readonly ViewTeammate[] | undefined,
): string {
	if (teammates === undefined) return "";
	return (
		"|" +
		teammates
			.map(
				(teammate) =>
					`${teammate.id}:${teammate.label}:${teammate.name}:${teammate.state}:${teammate.mail}:${teammate.listening}:${String(teammate.working)}:${String(teammate.lead)}${refusedSuffix(teammate.refused)}`,
			)
			.join(",")
	);
}
