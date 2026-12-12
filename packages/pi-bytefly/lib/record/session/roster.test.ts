/**
 * The roster reader: what a teammate list needs from the bus, and what it must not
 * believe.
 *
 * Every case runs against a real directory laid out the way `session-bus` lays one
 * out, because the properties that matter — a missing directory answering `undefined`
 * while an empty one answers `[]`, a file that will not parse not taking the rest with
 * it — are properties of the filesystem. The directory is a temp dir under the OS
 * temp root, removed at teardown.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { BUS_DIR_NAME, HOSTS_DIR_NAME, MAIL_DIR_NAME, MEMBERS_DIR_NAME, storedName } from "./layout.ts";
import { recordFacts, presenceOf, rosterStateOf, SESSION_TTL_MS, sessionRow } from "./roster.ts";
import { readRoster, readTeam } from "./roster-read.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000_000;

/** A bus directory in a temp root, with the file names the store hashes to. */
function busDir(): string {
	const dir = temps.track(tempDir("pi-bus-roster-"));
	mkdirSync(join(dir, MEMBERS_DIR_NAME), { recursive: true });
	return dir;
}

/**
 * One session record, written under the name the store uses for it.
 *
 * The eight required fields are filled in unless a case names them: since #994 the roster requires
 * what the bus requires, and a fixture missing `pid` would describe a file neither writer produces.
 * A case about a missing required field passes it as `undefined`, which `JSON.stringify` leaves out.
 */
/** The row a record reads as, once the reader has judged it: the fields a page draws. */
function expectRow(id: string, label: string, mode: string, lastSeen: number, mail: number) {
	return { pid: process.pid, id, label, mode, startedAt: NOW - 10_000, lastSeen, mail };
}

function writeSession(dir: string, stem: string, record: Record<string, unknown>): void {
	const full = { pid: process.pid, cwd: dir, repoRoot: dir, startedAt: NOW - 10_000, ...record };
	writeFileSync(join(dir, MEMBERS_DIR_NAME, `${stem}.json`), `${JSON.stringify(full, null, 2)}\n`, "utf-8");
}

/** One message file in a session's inbox. */
/**
 * One message file in one inbox: a message the ledger can read, because the count is now what a
 * record's reader can open rather than the names its directory happens to hold.
 */
function writeMail(dir: string, stem: string, id: string, to = "s-1"): void {
	const inbox = join(dir, MAIL_DIR_NAME, stem);
	mkdirSync(inbox, { recursive: true });
	const message = { id, from: "s-2", fromLabel: "peer", to, toLabel: "one", kind: "message", text: "hi", at: 1 };
	writeFileSync(join(inbox, `${id}.json`), JSON.stringify(message), "utf-8");
}

describe("readRoster", () => {
	test("answers undefined when the bus has never been used here", async () => {
		const missing = join(temps.track(tempDir("pi-bus-absent-")), BUS_DIR_NAME);
		expect(await readRoster(missing)).toBeUndefined();
	});

	test("answers an empty list when the bus exists but nobody joined", async () => {
		expect(await readRoster(busDir())).toEqual([]);
	});

	test("reads the fields a teammate row needs, and counts its mail", async () => {
		const dir = busDir();
		// The record and the inbox are filed under one name, so the reader finds mail by the id it
		// trusts rather than by the file name it arrived in.
		writeSession(dir, storedName("s-1"), { id: "s-1", label: "billing-core", mode: "tui", lastSeen: NOW - 5_000 });
		writeMail(dir, storedName("s-1"), "1");
		writeMail(dir, storedName("s-1"), "2");
		writeSession(dir, storedName("s-2"), { id: "s-2", label: "billing-lead", mode: "print", lastSeen: NOW - 90_000 });
		const sessions = await readRoster(dir);
		expect(sessions).toEqual([
			expectRow("s-1", "billing-core", "tui", NOW - 5_000, 2),
			expectRow("s-2", "billing-lead", "print", NOW - 90_000, 0),
		]);
	});

	test("counts only the mail the record does not say it was told about", async () => {
		const dir = busDir();
		writeSession(dir, storedName("s-1"), {
			id: "s-1",
			label: "billing-core",
			mode: "tui",
			lastSeen: NOW,
			seenMail: ["1", "999"],
		});
		writeMail(dir, storedName("s-1"), "1");
		writeMail(dir, storedName("s-1"), "2");
		// The number the Team tab draws is the one `team status` draws: a told id is not counted,
		// and a stale id names no file, so it takes nothing off the count.
		expect((await readRoster(dir))?.[0]?.mail).toBe(1);
	});

	test("a malformed cursor costs the cursor, not the row", async () => {
		const dir = busDir();
		writeSession(dir, storedName("s-1"), {
			id: "s-1",
			label: "billing-core",
			mode: "tui",
			lastSeen: NOW,
			seenMail: "1",
		});
		writeMail(dir, storedName("s-1"), "1");
		// A page must still draw a teammate: the most a bad field can do is count its mail as untold.
		expect((await readRoster(dir))?.[0]).toEqual(expectRow("s-1", "billing-core", "tui", NOW, 1));
	});

	test("reads the process a record names, so the rule can tell who died", async () => {
		const dir = busDir();
		writeSession(dir, "aaa", {
			id: "s-1",
			label: "billing-core",
			mode: "tui",
			lastSeen: NOW,
			pid: 4242,
			startToken: "Mon Oct 26 00:02:00 2026",
		});
		// A record that names no process, or names one that is not a pid, is left without
		// the fields rather than being called dead on a malformed number.
		writeSession(dir, "bbb", { id: "s-2", label: "billing-lead", mode: "tui", lastSeen: NOW, pid: "4242" });
		const sessions = await readRoster(dir);
		expect(sessions?.[0]).toEqual({
			...expectRow("s-1", "billing-core", "tui", NOW, 0),
			pid: 4242,
			startToken: "Mon Oct 26 00:02:00 2026",
		});
		expect(sessions?.[1]?.pid).toBeUndefined();
	});

	test("reads the listening field when it is there, and hides a malformed one", async () => {
		const dir = busDir();
		writeSession(dir, "aaa", {
			id: "s-1",
			label: "billing-core",
			mode: "tui",
			lastSeen: NOW,
			watching: { armed: true, wake: true },
		});
		writeSession(dir, "bbb", { id: "s-2", label: "billing-lead", mode: "tui", lastSeen: NOW, watching: "on" });
		const sessions = await readRoster(dir);
		expect(sessions?.[0]?.watching).toEqual({ armed: true, wake: true });
		// A malformed field costs the claim that mail will reach the peer, not the row.
		expect(sessions?.[1]).toEqual(expectRow("s-2", "billing-lead", "tui", NOW, 0));
	});

	test("reads the turn's stamp when it is a time, and hides anything else", async () => {
		const dir = busDir();
		writeSession(dir, "aaa", { id: "s-1", label: "billing-core", mode: "tui", lastSeen: NOW, turnAt: NOW - 5 });
		writeSession(dir, "bbb", { id: "s-2", label: "billing-lead", mode: "tui", lastSeen: NOW, turnAt: "working" });
		const sessions = await readRoster(dir);
		expect(sessions?.[0]?.turnAt).toBe(NOW - 5);
		// A stamp this build cannot read loses the claim that the session is at work, not the row.
		expect(sessions?.[1]).toEqual(expectRow("s-2", "billing-lead", "tui", NOW, 0));
	});

	test("orders by label, so a repaint does not reorder the list", async () => {
		const dir = busDir();
		writeSession(dir, "aaa", { id: "s-1", label: "web", mode: "tui", lastSeen: NOW });
		writeSession(dir, "bbb", { id: "s-2", label: "api", mode: "tui", lastSeen: NOW });
		expect((await readRoster(dir))?.map((session) => session.label)).toEqual(["api", "web"]);
	});

	test("skips a file that will not parse or is not a record, and keeps the rest", async () => {
		const dir = busDir();
		writeFileSync(join(dir, MEMBERS_DIR_NAME, "broken.json"), "{ not json\n", "utf-8");
		writeSession(dir, "half", { id: "s-half", label: "half" });
		writeFileSync(join(dir, MEMBERS_DIR_NAME, "notes.txt"), "not a record\n", "utf-8");
		writeSession(dir, "good", { id: "s-1", label: "billing-core", mode: "tui", lastSeen: NOW });
		expect(await readRoster(dir)).toEqual([expectRow("s-1", "billing-core", "tui", NOW, 0)]);
	});

	test("counts only message files, so a leftover directory entry is not mail", async () => {
		const dir = busDir();
		writeSession(dir, storedName("s-1"), { id: "s-1", label: "billing-core", mode: "tui", lastSeen: NOW });
		writeMail(dir, storedName("s-1"), "1");
		writeFileSync(join(dir, MAIL_DIR_NAME, storedName("s-1"), "README"), "x\n", "utf-8");
		expect((await readRoster(dir))?.[0]?.mail).toBe(1);
	});
	test("names a session's record and its inbox with one value, and never changes it", () => {
		// The digest is the on-disk contract: a bus written by an older build is found only while this
		// stays put, so the literal is the assertion rather than its shape.
		expect(storedName("s-1")).toBe("6a840baf5d8c3ff241688aeb14546e65");
		expect(storedName("s-2")).toMatch(/^[0-9a-f]{32}$/);
		expect(storedName("s-1")).not.toBe(storedName("s-2"));
	});
});

describe("rosterStateOf", () => {
	const session = { id: "s-1", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 0 };

	test("a heartbeat inside the TTL is live, and the boundary is inclusive", () => {
		expect(rosterStateOf(session, NOW)).toBe("live");
		expect(rosterStateOf(session, NOW + SESSION_TTL_MS)).toBe("live");
	});

	test("a heartbeat past the TTL is quiet, not gone", () => {
		// The record still exists: the bus prunes it later, so the page says "quiet".
		expect(rosterStateOf(session, NOW + SESSION_TTL_MS + 1)).toBe("quiet");
	});

	test("a record with no pid is judged by its heartbeat alone, never called dead", () => {
		// A mode that is not a local process writes no pid; nothing may accuse it.
		const probe = () => expect.unreachable("no pid means nothing to probe");
		expect(rosterStateOf(session, NOW + SESSION_TTL_MS + 1, SESSION_TTL_MS, { alive: probe })).toBe("quiet");
	});

	test("a dead pid is gone, and a fresh heartbeat does not outrank it", () => {
		// The heartbeat was written seconds before the crash; the process is the newer fact.
		const dead = { ...session, pid: 4242 };
		expect(rosterStateOf(dead, NOW, SESSION_TTL_MS, { alive: () => false })).toBe("gone");
	});

	test("an alive pid with a fresh heartbeat is live, and the token is never asked for", () => {
		const token = () => expect.unreachable("a one-second poll must not spawn ps");
		const peer = { ...session, pid: 4242 };
		expect(rosterStateOf(peer, NOW, SESSION_TTL_MS, { alive: () => true, token })).toBe("live");
	});

	test("a stale heartbeat on the record's own process stays quiet", () => {
		const peer = { ...session, pid: 4242, startToken: "Mon Oct 26 00:02:00 2026" };
		const seams = { alive: () => true, token: () => "Mon Oct 26 00:02:00 2026" };
		expect(rosterStateOf(peer, NOW + SESSION_TTL_MS + 1, SESSION_TTL_MS, seams)).toBe("quiet");
	});

	test("a pid reused by another process is gone, not quiet", () => {
		// Same pid, another start time: the session that claimed it is gone.
		const peer = { ...session, pid: 4242, startToken: "Mon Oct 26 00:02:00 2026" };
		const seams = { alive: () => true, token: () => "Tue Oct 27 11:00:00 2026" };
		expect(rosterStateOf(peer, NOW + SESSION_TTL_MS + 1, SESSION_TTL_MS, seams)).toBe("gone");
	});

	test("a platform that cannot name a start time leaves a stale pid at quiet", () => {
		// Windows has no `ps`: the answer is ten minutes late, never wrong.
		const peer = { ...session, pid: 4242, startToken: "Mon Oct 26 00:02:00 2026" };
		const seams = { alive: () => true, token: () => undefined };
		expect(rosterStateOf(peer, NOW + SESSION_TTL_MS + 1, SESSION_TTL_MS, seams)).toBe("quiet");
	});
});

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

describe("another machine's record", () => {
	const HERE = "aaaaaaaaaaaaaaa1";
	const THERE = "bbbbbbbbbbbbbbb2";
	const facts = { lastSeen: NOW, pid: 4242 };

	test("is judged by its heartbeat, and the same pid here is still judged gone", () => {
		// Both halves, because a gate that skipped everything would pass the first alone: the pid is
		// a local process on *this* machine's record and nothing of the sort on the other's.
		const dead = { alive: () => false };
		const foreign = recordFacts({ ...facts, host: THERE }, HERE);
		expect(foreign.foreign).toBe(true);
		expect(rosterStateOf(foreign, NOW, SESSION_TTL_MS, dead)).toBe("live");
		// Aged out it is `quiet`, never `gone`: this machine cannot tell, and cannot tell is not a death.
		expect(rosterStateOf(foreign, NOW + SESSION_TTL_MS + 1, SESSION_TTL_MS, dead)).toBe("quiet");
		const own = recordFacts({ ...facts, host: HERE }, HERE);
		expect(own.foreign).toBeUndefined();
		expect(rosterStateOf(own, NOW, SESSION_TTL_MS, dead)).toBe("gone");
	});

	test("is this machine's when the record names no host, and foreign when the caller cannot say", () => {
		// A record an older build wrote was necessarily this machine's; a caller with no identity of
		// its own cannot vouch for a named one, so it falls to the heartbeat rather than to `ps`.
		expect(recordFacts(facts, HERE)).toEqual(facts);
		expect(recordFacts({ ...facts, host: HERE }, undefined).foreign).toBe(true);
	});

	test("is drawn with its machine beside it, and not called foreign on its own machine", async () => {
		const dir = busDir();
		writeSession(dir, storedName("s-1"), { id: "s-1", label: "billing-core", mode: "tui", lastSeen: NOW, host: THERE });
		mkdirSync(join(dir, HOSTS_DIR_NAME), { recursive: true });
		writeFileSync(
			join(dir, HOSTS_DIR_NAME, `${THERE}.json`),
			JSON.stringify({ host: THERE, name: "studio", lastSeen: NOW }),
		);
		// A client's copy of the same row is not a second machine: the name must be the id.
		writeFileSync(
			join(dir, HOSTS_DIR_NAME, `${THERE} (conflicted copy).json`),
			JSON.stringify({ host: THERE, name: "studio", lastSeen: 1 }),
		);
		const here = await readTeam(dir, { host: HERE });
		expect(here.hosts).toEqual([{ host: THERE, name: "studio", lastSeen: NOW }]);
		expect(here.roster?.[0]?.foreign).toBe(true);
		expect(here.roster?.[0]?.host).toBe(THERE);
		const there = await readTeam(dir, { host: THERE });
		expect(there.roster?.[0]?.foreign).toBeUndefined();
	});
});
