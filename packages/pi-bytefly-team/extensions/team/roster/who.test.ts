/**
 * The words a session is named by: its name or its id's tail, and the actor a card op is made as.
 *
 * The shapes are two surfaces' (`card` prints an owner and a chip, the round prints a member line), so
 * what is asserted here is the vocabulary itself: one word per session however many surfaces draw it,
 * the id a card keeps riding beside it, and a register's answer read as the line says it.
 */

import { describe, expect, test } from "bun:test";
import type { SessionRecord } from "../session/record.ts";
import { SESSION_TTL_MS } from "../session/roster.ts";
import { actorOf, presenceOf, sessionRow, stateOfRecord, whoAt, wordOf } from "./who.ts";

const NAMED = { id: "s-9f2c41aa", name: "gavin" };
const UNNAMED = { id: "s-9f2c41aa" };

describe("the word a surface prints for a session", () => {
	test("is the name the team gave it", () => {
		expect(wordOf(NAMED)).toBe("gavin");
	});

	test("is the id's tail while nobody has taken one, so a line is never blank", () => {
		expect(wordOf(UNNAMED)).toBe("2c41aa");
		expect(wordOf(UNNAMED)).not.toBe("");
	});

	test("is a word rather than nothing when the host reports no id at all", () => {
		expect(wordOf({})).toBe("session");
	});
});

describe("the actor a card op is made as", () => {
	test("is the word as its label and the id as the owner a card keeps", () => {
		expect(actorOf(NAMED)).toEqual({ id: "s-9f2c41aa", label: "gavin" });
	});

	test("rides the seat along, because it is a fact about the session and not a name", () => {
		expect(actorOf({ ...NAMED, seat: "held" })).toEqual({ id: "s-9f2c41aa", label: "gavin", seat: "held" });
	});

	test("has no id to hand when the host reports none, and still names the write", () => {
		expect(actorOf({})).toEqual({ label: "session" });
	});

	test("carries round membership so a reviewer can be told it is not on the team", () => {
		expect(actorOf({ ...NAMED, member: true })).toEqual({ id: "s-9f2c41aa", label: "gavin", member: true });
	});
});

describe("whoAt membership", () => {
	const AT = 1_000_000_000;
	const row = { id: "s-me", label: "me", mode: "tui", lastSeen: AT, mail: 0 };
	const seams = {
		sessionId: async () => "s-me",
		ownRoster: async () => [row],
		storeDir: async () => "/agent/repos/x/team",
		seatStanding: async () => undefined,
		teammateName: async () => undefined,
		now: () => AT,
	};

	test("marks a session whose row the bus holds as a member", async () => {
		expect(await whoAt(seams, {} as never, "/repo")).toMatchObject({ id: "s-me", member: true });
	});

	test("leaves membership absent for a session with no bus record", async () => {
		expect(await whoAt({ ...seams, ownRoster: async () => [] }, {} as never, "/repo")).toEqual({ id: "s-me" });
	});
});

describe("what a register answered, as a line reads it", () => {
	const record = (watching?: { armed: boolean }): SessionRecord => ({ watching }) as SessionRecord;

	test("is the name it took, and whether mail is listened for", () => {
		expect(stateOfRecord(record({ armed: true }), "gavin")).toEqual({ name: "gavin", listening: true });
		expect(stateOfRecord(record({ armed: false }), "gavin")).toEqual({ name: "gavin", listening: false });
	});

	test("says nothing about a fact the record does not carry, rather than guessing one", () => {
		expect(stateOfRecord(record(), undefined)).toEqual({});
	});
});

const NOW = 1_000_000_000;

describe("presenceOf", () => {
	const core = { id: "s-core", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 0 };

	test("answers nothing when this repository has no bus to ask", () => {
		// No bus is a question rather than an answer: a machine that has recorded nobody cannot say a
		// session stopped, so the caller is left with "cannot tell".
		expect(presenceOf(undefined, { id: "s-core", label: "billing-core" }, NOW)).toBeUndefined();
	});

	test("answers absent for a label the roster exists and does not name", () => {
		// An empty bus and a bus that never met this label are the same answer: no record, and so
		// nothing that says the session is running.
		expect(presenceOf([], { label: "billing-core" }, NOW)).toBe("absent");
		expect(presenceOf([core], { id: "s-gone", label: "ops-helper" }, NOW)).toBe("absent");
	});

	test("reads the record the owner names, by the rule a holder is matched by", () => {
		// A card written before ids records a label and nothing else, so the label is the one handle
		// there is — and it is a name, so the case does not matter.
		expect(presenceOf([core], { id: "s-core", label: "renamed" }, NOW)).toBe("live");
		expect(presenceOf([core], { label: "BILLING-core" }, NOW + SESSION_TTL_MS + 1)).toBe("quiet");
	});

	test("does not borrow a record a later session holds under the same label", () => {
		// The bus pruned the owner's id and a later session took the name. A card's identity is the
		// id `holds` compares, so the reused label is not this owner's record: `absent` is the fact,
		// and the turn-start sweep leaves the card where it is, because no record is not a stoppage.
		expect(presenceOf([{ ...core, id: "s-new" }], { id: "s-old", label: "billing-core" }, NOW)).toBe("absent");
	});

	test("an id match outranks a label that names another session", () => {
		// A label is a word two sessions can hold in a row; the id is the session. Reading the label
		// first would report a dead peer's state as the holder's.
		const before = { ...core, id: "s-old", lastSeen: NOW - SESSION_TTL_MS - 1 };
		const roster = [before, { ...core, label: "billing-web" }];
		expect(presenceOf(roster, { id: "s-core", label: "billing-core" }, NOW)).toBe("live");
	});
});

describe("sessionRow", () => {
	const core = { id: "s-core", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 0 };

	test("reads the row the id names, and does not ask about its heartbeat", () => {
		// Identity, not liveness: `rosterStateOf` is the caller's second question, and a row whose
		// heartbeat aged out is still the row this session is.
		const stale = { ...core, lastSeen: NOW - SESSION_TTL_MS - 1 };
		expect(sessionRow([stale], { id: "s-core", pid: 4_242 })).toEqual(stale);
	});

	test("answers the row this process serves when the id names none", () => {
		// The `/new` case: same process, a transcript with a new id, and the row minted under the old one.
		const before = { ...core, id: "before-a-new", pid: 4_242 };
		expect(sessionRow([before], { id: "after-a-new", pid: 4_242 })).toEqual(before);
	});

	test("the id's row outranks the row this process also serves", () => {
		// A `/resume` can leave two live rows under one pid; the transcript's own id is the fresher fact.
		const served = { ...core, id: "before-a-new", pid: 4_242 };
		const named = { ...core, id: "after-a-new", pid: 4_242 };
		expect(sessionRow([served, named], { id: "after-a-new", pid: 4_242 })).toEqual(named);
	});

	test("answers the row this process serves when the id names a dead process's row", () => {
		// A resumed transcript can carry an id a process that has since died wrote a row under. Reading
		// that row would call this session `gone` and withdraw the tools it is working with, so the row
		// this process serves is the answer, and the dead row is only a stranger's last word.
		const dead = { ...core, id: "after-a-resume", pid: 4_343 };
		const served = { ...core, id: "after-a-resume~a1b2c3", pid: 4_242 };
		expect(sessionRow([dead, served], { id: "after-a-resume", pid: 4_242 })).toEqual(served);
	});

	test("still names the id's row for a session that serves none of its own", () => {
		// Reading is not joining: a pane with no row is named by its transcript's id, so a reader is
		// never anonymous and never inherited by a row it does not work.
		const named = { ...core, id: "after-a-resume", pid: 4_343 };
		expect(sessionRow([named], { id: "after-a-resume", pid: 4_242 })).toEqual(named);
	});

	test("answers nothing for a row another process or another machine wrote", () => {
		// A pid alone is no identity: a peer's number, and a stranger's, must not answer for this
		// session. `foreign` is the read's fact, which is why the caller has to name its machine.
		expect(sessionRow([{ ...core, pid: 4_343 }], { id: "after-a-new", pid: 4_242 })).toBeUndefined();
		expect(sessionRow([{ ...core, pid: 4_242, foreign: true as const }], { pid: 4_242 })).toBeUndefined();
		expect(sessionRow(undefined, { id: "s-core", pid: 4_242 })).toBeUndefined();
	});
});
