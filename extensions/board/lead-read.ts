/**
 * What a bare `/lead` answers: the seat's line, in every state the record and the session can be in.
 *
 * The read is the one word this door answers without writing, so its sentence comes from the record and
 * from whether this session is seated — never from a mode. Each state names the word that changes it:
 * held here and `drop` gives it back (or `hand` passes it on), nobody and `take` takes it, another live
 * holder and `steal` takes it over, a lapsed one and `take` takes it, a record nobody can read, and the
 * session the record names while the runtime stands it down.
 *
 * Pure: a door hands in the lease it read, the word for an id, and the runtime's own sentence for the
 * stood-down case, so the lines are proved without a repository, a clock or a bus.
 */

import {
	holderText,
	refusalLine,
	type SeatHolder,
	seatPlaceOf,
	type SeatNamer,
	type SeatRead,
	termText,
} from "./domain/seat-lease.ts";
import type { LeadAnswer } from "./lead-command.ts";

/** What one report was given: the record, this session's standing, and the words for both. */
export interface SeatReport {
	/** Whether the runtime holds the seat right now, which is what the chip draws. */
	seated: boolean;
	/** The record as the door just read it. */
	read: SeatRead;
	/** Who this session is, when the host reports an id: the record is compared with it. */
	holder: SeatHolder | undefined;
	/** The runtime's sentence for a seat it stood down on, absent while the seat is held here. */
	aside: string | undefined;
	/** The team's word for an id, resolved where the line is printed. */
	namer: SeatNamer;
	/** The clock the term is measured at. */
	now: number;
}

/** What a bare `/lead` says, in the state the record and the runtime together are in. */
export function seatReport(input: SeatReport): LeadAnswer {
	const { seated, read, holder, aside, namer, now } = input;
	// No record is the answer that invites a take, and it is the one state a reader acts on first.
	if (read.kind === "none") return { text: "seat: nobody · `/lead take` takes it", tone: "info" };
	// A record nobody can use is none: it is reported rather than repaired, and `steal` is the word that
	// replaces debris.
	if (read.kind === "unreadable") {
		const fact = refusalLine({ kind: "unreadable", why: read.why }, namer, now);
		return { text: `seat: ${fact} · no session holds it`, tone: "warning" };
	}
	const place = seatPlaceOf(read, holder, now);
	const left = termText(read.lease.leaseUntil - now);
	const word = namer(read.lease.holder.id);
	// Seated: the office is this session's, and the two words that move it are the two a lead types. The
	// lease is checked again because it was read after the reconcile: a peer that took it in between leaves
	// the chip on and another holder in the file, and the file is the one that acts.
	if (place === "mine" && seated) {
		return {
			text: `seat: ${word} · ${left} left · \`/lead drop\` gives it back · \`/lead hand <peer>\` passes it on`,
			tone: "info",
		};
	}
	// The record names this session and the office is not in force here: a lapse, or a mode that stood it
	// down. The two are told apart because their doors differ in cost, and `holderText` words the lapse as a
	// lapse — `termText` clamps at a minute, which used to read an expired lease as "1m left" (#1407).
	if (place === "mine" || place === "mine-lapsed") {
		return {
			text:
				aside !== undefined
					? `seat: ${aside}`
					: place === "mine-lapsed"
						? `seat: ${holderText(read.lease, namer, now)} · \`/lead take\` resumes it`
						: `seat: ${word} · ${left} left · not in force here — \`/lead take\` resumes it`,
			tone: aside === undefined ? "info" : "warning",
		};
	}
	// Somebody else's, lapsed or live: the record's own word decides which door is open.
	const door = place === "lapsed" ? "`/lead take` takes it" : "`/lead steal` takes it over";
	return { text: `seat: ${holderText(read.lease, namer, now)} · ${door}`, tone: "info" };
}
