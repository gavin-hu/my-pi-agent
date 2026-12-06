/**
 * What a bare `/lead` answers: the seat's line, state by state.
 *
 * The read is pure, so these cases hand in the record and this session's standing rather than a
 * repository: what is pinned is the sentence — which word it names, and which tone it is news in — for
 * every state the record and the runtime can be in together.
 */

import { describe, expect, test } from "bun:test";
import type { SeatHolder, SeatLease, SeatRead } from "./domain/seat-lease.ts";
import { seatReport } from "./lead-read.ts";

const NOW = 1_000_000;
const ME: SeatHolder = { id: "s-me" };
const PEER: SeatHolder = { id: "s-kate" };

/** The team's word for an id, as the roster answers it. */
const namer = (id: string): string => (id === ME.id ? "gavin" : id === PEER.id ? "kate" : id);

/** A lease one holder holds, `left` milliseconds from {@link NOW}. */
function leaseOf(holder: SeatHolder, left: number): SeatLease {
	return { v: 2, holder, acquiredAt: NOW - 60_000, renewedAt: NOW, leaseUntil: NOW + left };
}

/** One report, with the facts a case names and the defaults every other field keeps. */
function report(input: { read: SeatRead; seated?: boolean; holder?: SeatHolder; aside?: string }) {
	return seatReport({
		seated: input.seated ?? false,
		read: input.read,
		holder: input.holder ?? ME,
		aside: input.aside,
		namer,
		now: NOW,
	});
}

describe("the seat's line", () => {
	test("nobody holds it: the read invites the one word that takes it", () => {
		expect(report({ read: { kind: "none" } })).toEqual({ text: "seat: nobody · `/lead take` takes it", tone: "info" });
	});

	test("this session holds it: the term, and the two words that move it", () => {
		const answer = report({ read: { kind: "lease", lease: leaseOf(ME, 10 * 60_000) }, seated: true });

		expect(answer).toEqual({
			text: "seat: gavin · 10m left · `/lead drop` gives it back · `/lead hand <peer>` passes it on",
			tone: "info",
		});
	});

	test("another session holds it: the term, and the word only a person may type", () => {
		const answer = report({ read: { kind: "lease", lease: leaseOf(PEER, 13 * 60_000) } });

		expect(answer).toEqual({
			text: "seat: kate holds it, 13m left · `/lead steal` takes it over",
			tone: "info",
		});
	});

	test("a lease that ran out is free to take, so the read says take and not steal", () => {
		const answer = report({ read: { kind: "lease", lease: leaseOf(PEER, -2 * 60_000) } });

		expect(answer).toEqual({
			text: "seat: kate held it, lapsed 2m ago · `/lead take` takes it",
			tone: "info",
		});
	});

	test("a record nobody can use is reported, and is no seat at all", () => {
		const answer = report({ read: { kind: "unreadable", why: "it is not a seat record this build understands" } });

		expect(answer.tone).toBe("warning");
		expect(answer.text).toContain("the seat record cannot be read");
		expect(answer.text).toContain("no session holds it");
	});

	test("the record names this session while the runtime stands it down: its own sentence says why", () => {
		// A membership the seat needs is the runtime's reason, and it is the sentence the turn already pays.
		const why = "this session is on no team, and the seat is a role over one — `/team join <label>` first";
		const answer = report({ read: { kind: "lease", lease: leaseOf(ME, 8 * 60_000) }, aside: why });

		expect(answer).toEqual({ text: `seat: ${why}`, tone: "warning" });
	});

	test("stood down with no sentence — plan mode — the lease is still this session's, and a take resumes it", () => {
		const answer = report({ read: { kind: "lease", lease: leaseOf(ME, 8 * 60_000) } });

		expect(answer).toEqual({
			text: "seat: gavin · 8m left · not in force here — `/lead take` resumes it",
			tone: "info",
		});
	});

	test("a lease a peer took between the reconcile and the read is reported as theirs, not as ours", () => {
		// The record is read after the runtime asked, so the chip can be a moment behind it. The file is the
		// one that acts, and the line must not offer `drop` on somebody else's seat.
		const answer = report({ read: { kind: "lease", lease: leaseOf(PEER, 9 * 60_000) }, seated: true });

		expect(answer).toEqual({
			text: "seat: kate holds it, 9m left · `/lead steal` takes it over",
			tone: "info",
		});
	});

	test("a lease of this session's that ran out reads as a lapse, never as a minute left", () => {
		// The chip and the page call this state `nobody holds it`; the record is still this session's, so the
		// word that puts it back is its own — and `termText` clamps at a minute, which used to turn an
		// expired lease into `1m left` (#1407).
		const answer = report({ read: { kind: "lease", lease: leaseOf(ME, -21 * 60_000) }, seated: true });

		expect(answer).toEqual({
			text: "seat: gavin held it, lapsed 21m ago · `/lead take` resumes it",
			tone: "info",
		});
	});

	test("a holder the roster has no word for reads as the door resolved it", () => {
		// The namer is the door's, so a peer the roster cannot name is its id's tail — the record never
		// prints an id of its own choosing.
		const answer = report({ read: { kind: "lease", lease: leaseOf({ id: "s-gone" }, 60_000) } });

		expect(answer.text).toBe("seat: s-gone holds it, 1m left · `/lead steal` takes it over");
	});
});
