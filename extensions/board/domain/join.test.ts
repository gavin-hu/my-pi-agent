/**
 * Membership: who is on the team, and the tool list that follows from it.
 *
 * The join rule is one sentence and three answers — ask while the standing says nothing good,
 * keep a standing the roster still backs under the name asked for, ask again while it does
 * not — and the cases here are its boundaries: the record that aged out, the process that is
 * gone, the host with no session id, the roster that will not read, and the record that holds
 * another name. `onTeam` is the same roster read reduced to the one answer the doors and the
 * tool list need, and `createMemberTools` is that answer spent. What the record says about its
 * own watch is `join-record.test.ts`; the fixture both suites seed is `test/helpers/join-fixture.ts`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { removeBusRecord, sessionRecord, writeBusRecord } from "../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../test/helpers/context.ts";
import { createFakePi } from "../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import { ID, joinedStanding, joinHarness, LABEL, liveRecord, NOW } from "../../../test/helpers/join-fixture.ts";
import { type RosterSession, SESSION_TTL_MS } from "../../../lib/session/roster.ts";
import { NO_BUS_ERROR } from "../../../lib/session/client.ts";
import { startTokenOf } from "../../../lib/host/spawn.ts";
import { createMemberTools, joinTeam, onTeam, teamStatus } from "./join.ts";
import { stateOfRecord } from "./session.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** One live record as the roster seam hands it back, with the facts a case varies. */
function liveRow(extra: Partial<RosterSession>): RosterSession {
	return { id: ID, label: LABEL, mode: "tui", lastSeen: NOW, mail: 0, ...extra };
}

describe("joinTeam", () => {
	test("asks when this session has not asked yet: for the watch, and nothing about the address", async () => {
		const { session, team, ctx, asked } = joinHarness(temps);
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("repeats a disarmed join from a live record, so a door cannot turn mail back on", async () => {
		const { session, team, ctx, asked, busDir } = joinHarness(temps, {
			record: joinedStanding({ armed: false, wake: false }),
		});
		writeBusRecord(busDir, { id: ID, label: "core-claims", lastSeen: NOW });
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ listen: false }]);
	});

	test("asks again when the bus stopped and took its record with it", async () => {
		const { session, team, ctx, asked, busDir } = joinHarness(temps, { record: joinedStanding() });
		// Armed and waking, so the first join has nothing to ask — the case is about the removal.
		const file = writeBusRecord(busDir, {
			id: ID,
			label: LABEL,
			lastSeen: NOW,
			watching: { armed: true, wake: true },
			details: { team: { name: LABEL } },
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([]);
		// A stop removes the record, and the standing is no evidence that peers resolve the
		// name any more: without this the next claim writes a card under a dead label.
		removeBusRecord(file);
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("asks again when the record aged out of the bus's TTL", async () => {
		const { session, team, ctx, asked, busDir } = joinHarness(temps, { record: joinedStanding() });
		liveRecord(busDir, NOW - SESSION_TTL_MS - 1);
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("asks again when the only record is another session's", async () => {
		const { session, team, ctx, asked, busDir } = joinHarness(temps, { record: joinedStanding() });
		writeBusRecord(busDir, { id: "s-peer", label: "billing-web", lastSeen: NOW });
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("asks again after a failure, which a later attempt replaces", async () => {
		const { session, team, ctx, asked, standing } = joinHarness(temps, {
			record: { error: "the session bus is not loaded" },
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
		expect(standing()).toEqual(joinedStanding());
	});

	test("repeats a disarmed join, so asking again cannot arm mail the user turned off", async () => {
		const { session, team, ctx, asked } = joinHarness(temps, {
			record: joinedStanding({ armed: false, wake: false }),
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ listen: false }]);
	});

	test("repeats an armed watch with the wake it had", async () => {
		const { session, team, ctx, asked } = joinHarness(temps, { record: joinedStanding({ armed: true, wake: true }) });
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("keeps the standing for a host that reports no session id, which has no record to look for", async () => {
		const { session, team, asked } = joinHarness(temps, { record: joinedStanding() });
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "" });
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([]);
	});

	test("keeps a standing when the roster cannot be read, so a guess cannot spend it", async () => {
		// A roster that will not read is no evidence against the watch the standing promises, and since
		// #1059 a join renames nothing, so there is nothing a second ask could put right either.
		for (const watching of [
			{ armed: true, wake: false },
			{ armed: false, wake: false },
		]) {
			const { session, team, ctx, asked } = joinHarness(temps, {
				record: { name: "core-claims", listening: watching.armed },
				roster: async () => {
					throw new Error("no agent directory");
				},
			});
			await joinTeam(session, team, ctx);
			expect(asked).toEqual([]);
		}
	});

	test("records a join that threw as a failure, the way it records a refused one", async () => {
		const { session, team, ctx, standing } = joinHarness(temps, { fails: true });
		await joinTeam(session, team, ctx);
		expect(standing()).toEqual({ error: "the bus went away" });
	});

	test("answers with the state a line reads, and records it", async () => {
		const { session, team, ctx, standing } = joinHarness(temps);
		expect(await joinTeam(session, team, ctx)).toEqual({ name: LABEL, listening: true });
		expect(standing()).toEqual(joinedStanding());
	});

	test("a refusal with no bus names the extension, because the door that renames refuses the same way", async () => {
		const { session, team, ctx } = joinHarness(temps, { refuses: NO_BUS_ERROR });
		// `/team join` is the answer to every other refusal, and here it is the answer to nothing:
		// there is no bus to ask, so the sentence names the switch instead of the verb.
		expect(await joinTeam(session, team, ctx)).toEqual({
			error: NO_BUS_ERROR,
			fix: "Turn the `session-bus` extension on in `/bytefly`.",
		});
	});

	test("a reason the roster cannot place is reported with no advice grafted onto it", async () => {
		const { session, team, ctx } = joinHarness(temps, { refuses: "the request was lost" });
		expect(await joinTeam(session, team, ctx)).toEqual({ error: "the request was lost" });
	});
	test("holds the record this process wrote, so the door asks nothing", async () => {
		const { session, team, ctx, asked } = joinHarness(temps, {
			roster: async () => [liveRow({ pid: process.pid, watching: { armed: true, wake: true } })],
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([]);
	});

	test("asks when the record names another live process", async () => {
		// `process.ppid` is alive for the length of the run, so the ask is the identity rule rather
		// than a record the read called gone.
		const { session, team, ctx, asked } = joinHarness(temps, {
			roster: async () => [liveRow({ pid: process.ppid, watching: { armed: true, wake: true } })],
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("asks when the pid is this process's but its start token is another process's", async () => {
		// A pid the machine reused belongs to another process now, and a live record never reaches
		// the read's own token check: this is the case that has to ask.
		const { session, team, ctx, asked } = joinHarness(temps, {
			roster: async () => [liveRow({ pid: process.pid, startToken: "0", watching: { armed: true, wake: true } })],
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});

	test("holds the record whose start token is this process's", async () => {
		const token = startTokenOf(process.pid);
		const { session, team, ctx, asked } = joinHarness(temps, {
			roster: async () => [
				liveRow({
					pid: process.pid,
					...(token === undefined ? {} : { startToken: token }),
					watching: { armed: true, wake: true },
				}),
			],
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([]);
	});

	test("asks for a record from another machine, whose pid names a local process by coincidence", async () => {
		const { session, team, ctx, asked } = joinHarness(temps, {
			roster: async () => [liveRow({ pid: process.pid, foreign: true, watching: { armed: true, wake: true } })],
		});
		await joinTeam(session, team, ctx);
		expect(asked).toEqual([{ wake: true }]);
	});
});

describe("onTeam", () => {
	test("is true for a live record of this session, and asks the bus nothing", async () => {
		const { session, ctx, busDir, asked } = joinHarness(temps);
		liveRecord(busDir);
		expect(await onTeam(session, ctx)).toBe(true);
		// The rule is a read of the files, so a turn-start question costs no request.
		expect(asked).toEqual([]);
	});

	test("is false for a session the bus has no record of", async () => {
		const { session, ctx, asked } = joinHarness(temps);
		expect(await onTeam(session, ctx)).toBe(false);
		expect(asked).toEqual([]);
	});

	test("is false for a record whose heartbeat aged out, which the bus still remembers", async () => {
		const { session, ctx, busDir } = joinHarness(temps);
		liveRecord(busDir, NOW - SESSION_TTL_MS - 1);
		expect(await onTeam(session, ctx)).toBe(false);
	});

	test("is false for a host with no session id, which has no record to look for", async () => {
		const { session, busDir } = joinHarness(temps);
		liveRecord(busDir);
		const { ctx } = fakeCtx({ cwd: "/repo/billing" });
		expect(await onTeam(session, ctx)).toBe(false);
	});

	test("is false when the roster cannot be read, never a throw", async () => {
		const { session, ctx } = joinHarness(temps, {
			roster: async () => {
				throw new Error("no agent directory");
			},
		});
		expect(await onTeam(session, ctx)).toBe(false);
	});

	test("is true for the row this process serves, which a `/new` kept under the previous id", async () => {
		// The defect: the record outlives the transcript, so the id this context reports names no row
		// while the pid in one is this process's. A case holding only one of those two answers cannot
		// fail on the code before the fix, which is why the roster here is the served row and the
		// context is the id after the reset.
		const { session, ctx, busDir, asked } = joinHarness(temps);
		writeBusRecord(busDir, { id: "before-a-new", label: LABEL, lastSeen: NOW, pid: process.pid });
		expect(await onTeam(session, ctx)).toBe(true);
		expect(asked).toEqual([]);
	});

	test("is false for a row whose pid is this process's number but whose machine is another's", async () => {
		// A stranger's pid names a local process by coincidence. The read names this machine (`HOST`),
		// so the row is foreign and the pid half of `sessionRow` must not answer for it.
		const { session, ctx, busDir } = joinHarness(temps);
		writeBusRecord(busDir, {
			id: "before-a-new",
			label: LABEL,
			lastSeen: NOW,
			pid: process.pid,
			host: "another-machine",
		});
		expect(await onTeam(session, ctx)).toBe(false);
	});
});

describe("createMemberTools", () => {
	/** A host whose bus is loaded or not, and whose active set the case reads back. */
	function host(bus: boolean): { pi: ReturnType<typeof createFakePi>["pi"]; active: () => string[] } {
		const fake = createFakePi({ active: ["read"], ...(bus ? { allTools: [{ name: "session" }] } : {}) });
		return { pi: fake.pi, active: () => fake.pi.getActiveTools() };
	}

	test("offers the names while this session is on the team, and withdraws them when it is not", async () => {
		const { session, ctx, busDir } = joinHarness(temps);
		const { pi, active } = host(true);
		const tools = createMemberTools(pi, session, ["board"], { solo: false });
		await tools.sync(ctx);
		expect(active()).toEqual(["read"]);
		const file = liveRecord(busDir);
		await tools.sync(ctx);
		expect(active()).toEqual(["read", "board"]);
		removeBusRecord(file);
		await tools.sync(ctx);
		expect(active()).toEqual(["read"]);
	});

	test("offers a solo surface with no bus loaded, and never one that needs the bus", async () => {
		const { session, ctx } = joinHarness(temps);
		const solo = host(false);
		const needsBus = host(false);
		await createMemberTools(solo.pi, session, ["board"], { solo: true }).sync(ctx);
		await createMemberTools(needsBus.pi, session, ["board"], { solo: false }).sync(ctx);
		expect(solo.active()).toEqual(["read", "board"]);
		expect(needsBus.active()).toEqual(["read"]);
	});

	test("does not put a tool back that the user removed while the team did not change", async () => {
		const { session, ctx, busDir } = joinHarness(temps);
		const { pi, active } = host(true);
		liveRecord(busDir);
		const tools = createMemberTools(pi, session, ["board"], { solo: false });
		await tools.sync(ctx);
		// A removal by hand is the user's own answer, and a level-triggered sync would spend every turn
		// undoing it.
		pi.setActiveTools(["read"]);
		await tools.sync(ctx);
		expect(active()).toEqual(["read"]);
	});

	test("offers `board` to the session whose row a `/new` kept", async () => {
		// The acceptance in its own words: the tool a reset pane is offered comes from the same answer
		// the doors gate on, so a served row is not only `onTeam`'s truth but the tool list's.
		const { session, ctx, busDir } = joinHarness(temps);
		const { pi, active } = host(true);
		writeBusRecord(busDir, { id: "before-a-new", label: LABEL, lastSeen: NOW, pid: process.pid });
		await createMemberTools(pi, session, ["board"], { solo: false }).sync(ctx);
		expect(active()).toEqual(["read", "board"]);
	});
});

describe("teamStatus", () => {
	test("reads the live record, so a disarm through the bus is not hidden by an old standing", async () => {
		// The standing says the join armed a watch; the record is what a `join({listen: false})`
		// rewrote afterwards, and the record is what a peer resolves.
		const { session, ctx, busDir } = joinHarness(temps, { record: joinedStanding({ armed: true, wake: false }) });
		writeBusRecord(busDir, {
			id: ID,
			label: LABEL,
			lastSeen: NOW,
			watching: { armed: false, wake: false },
			details: { team: { name: LABEL } },
		});
		expect(await teamStatus(session, ctx)).toEqual({ name: LABEL, listening: false });
	});

	test("does not repeat a join the bus no longer holds", async () => {
		// The record was pruned or the bus stopped: an ok standing is history, and a line that
		// repeated it would name a team no peer resolves.
		const { session, ctx } = joinHarness(temps, { record: joinedStanding() });
		expect(await teamStatus(session, ctx)).toBeUndefined();
	});

	test("keeps the standing when the roster cannot be read, which is no answer at all", async () => {
		const { session, ctx } = joinHarness(temps, {
			record: joinedStanding({ armed: false, wake: false }),
			roster: async () => {
				throw new Error("no agent directory");
			},
		});
		expect(await teamStatus(session, ctx)).toEqual({ name: LABEL, listening: false });
	});

	test("falls back to the standing's failure, which is the reason to report", async () => {
		const { session, ctx } = joinHarness(temps, { record: { error: "the session bus is not loaded" } });
		expect(await teamStatus(session, ctx)).toEqual({ error: "the session bus is not loaded" });
	});

	test("says nothing when this session has neither asked nor been recorded", async () => {
		const { session, ctx } = joinHarness(temps);
		expect(await teamStatus(session, ctx)).toBeUndefined();
	});

	test("prints the name alone for a record from before the listening field", async () => {
		// `watching` absent is "the record does not say", not "not listening", and there is no
		// standing to fill it in: the line must not accuse a peer that may be listening.
		const { session, ctx, busDir } = joinHarness(temps);
		liveRecord(busDir);
		expect(await teamStatus(session, ctx)).toEqual({ name: LABEL });
	});
});

describe("stateOfRecord", () => {
	test("reads the name the record carries and the watch it states, and nothing else", () => {
		const details = { team: { name: LABEL } };
		expect(stateOfRecord({ ...sessionRecord("s1"), details, watching: { armed: true, wake: false } }, LABEL)).toEqual({
			name: LABEL,
			listening: true,
		});
		// A record written before the field existed carries a name and no listening claim: a line that
		// guessed one would accuse a peer of ignoring mail.
		expect(stateOfRecord({ ...sessionRecord("s1"), details }, LABEL)).toEqual({ name: LABEL });
		// A record nobody named has no word to print, which is the answer rather than a guess at the id.
		expect(stateOfRecord(sessionRecord("s1"), undefined)).toEqual({});
	});
});
