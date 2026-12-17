/**
 * One session, one recorded join, and a bus directory in a temp root — the join suites' fixture.
 *
 * `joinTeam` is one body with two halves, read by two suites: what the bus record says about its
 * watch (`join-record.test.ts`), and when the door asks at all (`join.test.ts`). The harness they
 * both seed lives here rather than in two copies, because `test/shared-helpers.test.ts` fails a
 * declaration whose body matches one in another `*.test.ts` — and a fixture two suites seed is
 * exactly the body that rule is for. `test/helpers/bus.ts` is the neighbour it sits beside.
 *
 * The temp directory is tracked by the caller's `TempTracker`, so cleanup stays the suite's own
 * `afterAll`: a helper that owned the tracker would have to know when its suite ends.
 *
 * A join answers `ok` and records nothing on the bus itself: a case that wants the record a real
 * join leaves writes it, which is the only way to say "the bus holds this session" and "the bus
 * does not" with the same caller.
 */

import { type RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { MembershipSeams } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { readRoster } from "@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts";
import { type Register, type RegisterInput } from "@gavin-hu/pi-bytefly-team/extensions/team/session/client.ts";
import type { JoinSession } from "@gavin-hu/pi-bytefly-team/extensions/team/roster/join.ts";
import type { TeamStanding, TeamState } from "@gavin-hu/pi-bytefly-team/extensions/team/card/session.ts";
import { registeredRecord, writeBusRecord } from "../../../test/helpers/bus.ts";
import { stubDeferred } from "./board.ts";
import { fakeCtx } from "../../../test/helpers/context.ts";
import { tempDir } from "../../../test/helpers/env.ts";
import type { TempTracker } from "../../../test/helpers/git.ts";

/** The clock every case reads: an age is judged against it, so it cannot be the wall clock. */
export const NOW = 500_000;

/** The session id the fake context reports. */
export const ID = "s-lead";

/** The label a card is written as, and the name the page's seat renames. */
export const LABEL = "billing-core";

/**
 * This machine, for the fixture's own roster read.
 *
 * The read is the host-named one, which is the only way a record's pid can be compared with this
 * process: a record seeded with another `host` is foreign, and the record a case leaves alone is
 * this machine's. A read that named no machine would mark every hosted record foreign instead.
 */
const HOST = "this-machine";

/**
 * This process's start token, as a case states it.
 *
 * The real read spawns `ps`, and a host without one (Windows) cannot answer at all: the roster then
 * leaves an aged row `quiet` rather than asking, so a case about the token has to say what it is.
 * This is the fixture's stand-in, and a case overrides it to say "another process".
 */
const START_TOKEN = "started-here";

/** What a case may vary about the session its claim joins as. */
interface JoinHarnessOptions {
	/** The standing the session already carries, or none when it has not asked yet. */
	record?: TeamState;
	/** Make the join reject, so the swallow-and-record path is the one under test. */
	fails?: boolean;
	/** The sentence the bus refuses with, so the failure's own reading is the one under test. */
	refuses?: string;
	/** The host-named roster the session reads; absence is the temp bus directory this harness writes. */
	roster?: () => Promise<RosterSession[] | undefined>;
	/**
	 * The roster's process reads, so a case states a start time this host may not be able to answer.
	 * Carried to `membershipOf`, which is the only reader of it; defaulted to {@link START_TOKEN}.
	 */
	seams?: MembershipSeams;
}

/** The session, the bus it asks, what it asked, and the record directory a case may seed. */
interface JoinHarness {
	session: JoinSession;
	team: Register;
	ctx: ReturnType<typeof fakeCtx>["ctx"];
	/** Every input the join was handed, in order: absent means it never asked. */
	asked: Array<RegisterInput | undefined>;
	busDir: string;
	/** The standing the session carries now, after the join recorded its answer. */
	standing: () => TeamState | undefined;
	/**
	 * The start token the roster states for a row, so a case says "this process's" without naming the
	 * fixture's own constant: the value the harness's `seams.token` answers with.
	 */
	startToken: string;
}

/** One session, one recorded join, and a bus directory, seeded by the case. */
export function joinHarness(temps: TempTracker, options: JoinHarnessOptions = {}): JoinHarness {
	let standing = options.record;
	const busDir = temps.track(tempDir("pi-bus-join-"));
	const asked: Array<RegisterInput | undefined> = [];
	const team: Register = {
		async register(_ctx, input) {
			asked.push(input);
			if (options.fails === true) throw new Error("the bus went away");
			if (options.refuses !== undefined) return { ok: false, error: options.refuses };
			// The record a real register answers with is the row as it now stands: the block it was handed,
			// else the name the row already carried — where a name lives since #1099.
			const details = (input?.details ?? { team: { name: LABEL } }) as Record<string, unknown>;
			return { ok: true, record: registeredRecord(LABEL, { armed: true, wake: false }, ID, details) };
		},
	};
	const session: JoinSession = {
		defer: stubDeferred(),
		team: {
			last: () => standing,
			record: (result) => {
				standing = result;
			},
		} satisfies TeamStanding,
		ownRoster: options.roster ?? (() => readRoster(busDir, { host: HOST })),
		now: () => NOW,
		seams: { token: () => START_TOKEN, ...options.seams },
	};
	const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: ID });
	return { session, team, ctx, asked, busDir, standing: () => standing, startToken: START_TOKEN };
}

/** The joined standing, as a case seeds it: on the team, and armed unless it says not. */
export function joinedStanding(watching: { armed: boolean; wake?: boolean } = { armed: true, wake: false }): TeamState {
	return { name: LABEL, listening: watching.armed };
}

/** One live record for this session, where the roster reads it. */
export function liveRecord(busDir: string, lastSeen = NOW): string {
	return writeBusRecord(busDir, { id: ID, label: LABEL, lastSeen, details: { team: { name: LABEL } } });
}
