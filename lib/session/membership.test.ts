import { describe, expect, test } from "bun:test";
import { type Membership, membershipOf } from "./membership.ts";
import type { RosterSession } from "./roster.ts";
import { SESSION_TTL_MS } from "./roster.ts";

const NOW = 1_700_000_000_000;
const ME = { id: "01a2-mine", pid: 4242 };
/** One clock, so a token read and the row it is compared with cannot disagree by accident. */
const TOKEN = "Fri Dec  4 09:00:00 2026";

/** One record as the module reads it: every field the rule touches, and nothing else. */
function row(fields: Partial<RosterSession> & { id: string }): RosterSession {
	return { label: fields.id, mode: "tui", lastSeen: NOW, mail: 0, ...fields };
}

/** A seam set in which every pid is alive unless the case says otherwise. */
function seams(alive: (pid: number) => boolean = () => true, token?: () => string | undefined) {
	return { alive, ...(token === undefined ? {} : { token }) };
}

/** The answer for one roster and one asking session, in the module's own terms. */
function ask(
	roster: readonly RosterSession[] | undefined,
	me: { id?: string; pid: number } = ME,
	now = NOW,
	options = seams(),
): Membership {
	return membershipOf(roster, me, now, options);
}

describe("membershipOf: this pane", () => {
	test("its row under this transcript's id is a membership", () => {
		const mine = row({ id: "01a2-mine", pid: ME.pid });
		expect(ask([mine])).toEqual({ kind: "member", row: mine, state: "live" });
	});

	test("a stopped heartbeat on a running process is still a membership", () => {
		const mine = row({ id: "01a2-mine", pid: ME.pid, lastSeen: NOW - SESSION_TTL_MS - 1 });
		expect(ask([mine])).toEqual({ kind: "member", row: mine, state: "quiet" });
	});

	test("a `/new` keeps the row under the id it was minted with", () => {
		const before = row({ id: "01a2-old", pid: ME.pid });
		// The transcript moved; the record did not.
		expect(ask([before])).toEqual({ kind: "member", row: before, state: "live" });
	});

	test("the fresher of two rows naming this pane wins", () => {
		const stale = row({ id: "01a2-older", pid: ME.pid, lastSeen: NOW - 5_000 });
		const fresh = row({ id: "01a2-newer", pid: ME.pid });
		expect(ask([stale, fresh])).toEqual({ kind: "member", row: fresh, state: "live" });
	});

	test("a row naming no process is decided by its id, because cannot tell is not a death", () => {
		const old = row({ id: "01a2-mine" });
		expect(ask([old])).toEqual({ kind: "member", row: old, state: "live" });
	});

	test("a recorded token that disagrees is a process that ended, not one wearing the pid", () => {
		const reused = row({
			id: "01a2-mine",
			pid: ME.pid,
			startToken: "Thu Dec  3 09:00:00 2026",
			lastSeen: NOW - SESSION_TTL_MS - 1,
		});
		// The rule's own answer: a pid-alive row whose token moved is the same `gone` as a stopped
		// process, so this module never has to repeat the token comparison.
		expect(
			ask(
				[reused],
				ME,
				NOW,
				seams(
					() => true,
					() => TOKEN,
				),
			),
		).toEqual({ kind: "gone", row: reused });
	});

	test("a matching token keeps a quiet row", () => {
		const quiet = row({ id: "01a2-mine", pid: ME.pid, startToken: TOKEN, lastSeen: NOW - SESSION_TTL_MS - 1 });
		expect(
			ask(
				[quiet],
				ME,
				NOW,
				seams(
					() => true,
					() => TOKEN,
				),
			),
		).toEqual({ kind: "member", row: quiet, state: "quiet" });
	});
});

describe("membershipOf: another pane", () => {
	test("a live row under this id belongs to another pane", () => {
		const theirs = row({ id: "01a2-mine", pid: 9999 });
		expect(ask([theirs])).toEqual({ kind: "elsewhere", row: theirs });
	});

	test("a row whose process ended is gone, not elsewhere", () => {
		const dead = row({ id: "01a2-mine", pid: 9999 });
		expect(
			ask(
				[dead],
				ME,
				NOW,
				seams(() => false),
			),
		).toEqual({ kind: "gone", row: dead });
	});

	test("another machine's row is never judged by pid", () => {
		const foreign = row({ id: "01a2-mine", pid: ME.pid, foreign: true, lastSeen: NOW - 1 });
		expect(ask([foreign])).toEqual({ kind: "elsewhere", row: foreign });
	});

	test("its own row younger than the `/new` under the same id wins", () => {
		const theirs = row({ id: "01a2-new", pid: ME.pid });
		const mine = row({ id: "01a2-old", pid: ME.pid });
		expect(ask([theirs, mine])).toEqual({ kind: "member", row: theirs, state: "live" });
	});
});

describe("membershipOf: no row", () => {
	test("an empty roster is absent", () => {
		expect(ask([])).toEqual({ kind: "absent" });
	});

	test("a bus that was never used is absent, not unknown", () => {
		expect(ask(undefined)).toEqual({ kind: "absent" });
	});

	test("a host with no session id has no record to look for", () => {
		expect(ask([row({ id: "01a2-mine", pid: ME.pid })], { pid: ME.pid })).toEqual({
			kind: "unknown",
			why: "no-session-id",
		});
	});
});

describe("membershipOf: the seams", () => {
	test("no start token is read for a live row, because the heartbeat decides", () => {
		let asked = 0;
		const count = () => {
			asked += 1;
			return TOKEN;
		};
		ask(
			[row({ id: "01a2-mine", pid: ME.pid, startToken: TOKEN })],
			ME,
			NOW,
			seams(() => true, count),
		);
		expect(asked).toBe(0);
	});

	test("one token read answers a quiet row, state and pane together", () => {
		let asked = 0;
		const count = () => {
			asked += 1;
			return TOKEN;
		};
		const quiet = row({ id: "01a2-mine", pid: ME.pid, startToken: TOKEN, lastSeen: NOW - SESSION_TTL_MS - 1 });
		expect(
			ask(
				[quiet],
				ME,
				NOW,
				seams(() => true, count),
			),
		).toEqual({ kind: "member", row: quiet, state: "quiet" });
		expect(asked).toBe(1);
	});
});

describe("membershipOf: the row travels with the answer", () => {
	test("a member's watch and details ride with the row", () => {
		const mine = row({
			id: "01a2-mine",
			pid: ME.pid,
			watching: { armed: true, wake: true },
			details: { team: { name: "gavin" } },
		});
		const found = ask([mine]);
		if (found.kind !== "member") throw new Error(`expected a member, got ${found.kind}`);
		expect(found.row.watching).toEqual({ armed: true, wake: true });
		expect(found.row.details).toEqual({ team: { name: "gavin" } });
	});
});
