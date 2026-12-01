/**
 * The seat's word: derived at the moment it prints, never stored on the record.
 *
 * `holder-label.test.ts` beside it is a *card owner's* word (#847) — a different subject. These are
 * the cases the design exists for: a session that takes the seat before it is named, a holder that
 * renames while the lease stands still, a version-1 record whose label is stale, one whose holder has
 * no id, a board with no bus, and a host that reports no id at all.
 *
 * The runtime is wired the way `index.ts` wires it — the lease in a real store, the word from the
 * roster the same call already reads — so a case about a rename moves a row and nothing else.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { SEAT_FILE, readSeat, type SeatLease, seatHolderOf, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { shortId } from "../../lib/session/who.ts";
import { namedRows } from "../../lib/team/teammate.ts";
import { buildLeadContext, leadFacts, LEAD_CONTEXT_MARKER } from "./context.ts";
import { createLeadRuntime, type LeadDeps } from "./runtime.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { writeJoinedRecord } from "../../test/helpers/bus.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { named } from "../../test/helpers/team-names.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;
/** The session every case works the board as: the id a lease records. */
const ME = "s-one";
/** The peer a case hands the seat to, whose word a line about a seat this session does not hold prints. */
const PEER = "s-peer";
/** The project's lead, which is the name the seat writes as. */
const LEAD = "gavin";
/** The word a build before #1099 filed a holder under: kept loose, so this case reads as the old record. */
const LEGACY_LABEL = "gavin";
/** One board, one session on it, and the runtime wired the way the extension wires it. */
async function seatCase(options: { record?: string; peer?: string; bus?: boolean; idless?: boolean } = {}) {
	const clock = { now: NOW };
	const harness = boardHarness({ track: temps.track, clock: () => clock.now, sessionId: ME, lead: LEAD });
	const busDir = await harness.runtime.busDir(harness.cwd);
	/** The one row this case's bus holds for this session, under whatever name it is wearing now. */
	const nameAs = (name: string, id = ME): void => {
		writeJoinedRecord(busDir, { id, label: name, lastSeen: clock.now, details: named(name) });
	};
	if (options.record !== undefined) nameAs(options.record);
	if (options.peer !== undefined) nameAs(options.peer, PEER);
	const deps: LeadDeps = {
		board: async (cwd) => {
			const store = await harness.runtime.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir(), lead: store.config().lead };
		},
		// A host with no id holds no seat; the case that asks is the one that says so.
		holder: async (ctx) =>
			options.idless === true ? undefined : seatHolderOf(await harness.runtime.who(ctx as never, ctx.cwd)),
		// The word a line prints: this case's roster, or none at all while the bus is off.
		rows: async (ctx) => (options.bus === false ? [] : namedRows((await harness.runtime.roster(ctx.cwd)) ?? [])),
		// The name seam as the extension has it: one record written, which is what a later read resolves.
		name: async (_ctx, to) => {
			if (options.bus === false || to === undefined) return {};
			nameAs(to);
			return {};
		},
		join: async () => undefined,
		leave: async () => ({ kind: "absent" }),
		notify: async () => undefined,
		now: () => clock.now,
	};
	const runtime = createLeadRuntime(harness.fake.pi, deps);
	const store = await harness.runtime.store(harness.cwd);
	/** The lease as the file holds it, for a case that asks what a read and a write left there. */
	const lease = async (): Promise<SeatLease | undefined> => {
		const read = await readSeat(store.dir);
		return read.kind === "lease" ? read.lease : undefined;
	};
	/** Put a record on disk by hand, which is how a case plants a version this build only reads. */
	const plant = (record: unknown): void => {
		mkdirSync(store.dir, { recursive: true });
		writeFileSync(join(store.dir, SEAT_FILE), `${JSON.stringify(record, null, "\t")}\n`);
	};
	return { harness, runtime, ctx: harness.ctx, busDir, nameAs, clock, store, lease, plant };
}

describe("the word a take prints", () => {
	test("is the name the session just took, not the tail it wore before it", async () => {
		const made = await seatCase();
		const { text } = await made.runtime.acquire(made.ctx);

		// The record was unnamed when the call began: the line a reader gets is the write's own result.
		expect(text).toContain(`seat: ${LEAD} · lease 30m`);
		expect((await made.lease())?.holder).toEqual({ id: ME });
	});

	test("is refused in one sentence when the host reports no id", async () => {
		const made = await seatCase({ record: "tom", idless: true });
		const { kind, text } = await made.runtime.acquire(made.ctx);

		expect(kind).toBe("refused");
		expect(text).toContain("no session id");
		expect(text.split(".").filter((clause) => clause.trim() !== "")).toHaveLength(1);
		// Nothing was written: a seat nobody can address is not a seat.
		expect(await made.lease()).toBeUndefined();
	});
});

describe("a holder that renames", () => {
	test("moves the word a line prints, and leaves the record's own times alone", async () => {
		const made = await seatCase({ peer: "tom" });
		const taken = await takeSeat({
			dir: made.store.dir,
			lockDir: made.store.lockDir(),
			now: NOW,
			holder: { id: PEER },
		});
		if (!taken.ok) throw new Error(taken.refusal.kind);

		// A peer holds the seat, and this session's turn says whose it is — read from the roster, at print.
		await made.runtime.reconcile(made.ctx);
		expect(made.runtime.situation()).toContain("tom holds it");

		// The rename: one row rewritten, no lease touched. A reconcile inside the quiet half renews nothing.
		made.nameAs("thomas", PEER);
		const before = await made.lease();
		await made.runtime.reconcile(made.ctx);

		// The same record, the same times, the new word — the lease is the one it was.
		expect(made.runtime.situation()).toContain("thomas holds it");
		expect(await made.lease()).toEqual(before);
		expect((await made.lease())?.holder).toEqual({ id: PEER });

		// And the standing the holder itself reads resolves the same way.
		const held = await seatCase({ record: "tom" });
		await held.runtime.acquire(held.ctx);
		const read = await leadFacts(held.harness.runtime, held.harness.ctx);
		if ("error" in read) throw new Error(read.error);
		expect(buildLeadContext(read.facts).split("\n")[0]).toContain(`${LEAD_CONTEXT_MARKER} seat: ${LEAD} ·`);
	});
});

describe("a version-1 record", () => {
	test("reads as its id, so a stale label on disk cannot be printed", async () => {
		const made = await seatCase({ record: "tom" });
		made.plant({
			v: 1,
			holder: { id: ME, label: "stale-name" },
			acquiredAt: NOW - 60_000,
			renewedAt: NOW - 60_000,
			leaseUntil: NOW + 60_000,
		});

		// The read keeps the id and drops the word; the standing prints what the roster carries now.
		expect(await made.lease()).toEqual({
			v: 2,
			holder: { id: ME },
			acquiredAt: NOW - 60_000,
			renewedAt: NOW - 60_000,
			leaseUntil: NOW + 60_000,
		});
		const read = await leadFacts(made.harness.runtime, made.harness.ctx);
		if ("error" in read) throw new Error(read.error);
		expect(read.facts.standing).toMatchObject({ holder: "tom", mine: true });
	});

	test("with no id is debris: no session holds it, and the take names the door that replaces it", async () => {
		const made = await seatCase({ record: "tom" });
		made.plant({
			v: 1,
			holder: { label: LEGACY_LABEL },
			acquiredAt: NOW - 60_000,
			renewedAt: NOW - 60_000,
			leaseUntil: NOW + 60_000,
		});

		expect((await readSeat(made.store.dir)).kind).toBe("unreadable");
		await made.runtime.reconcile(made.ctx);
		expect(made.runtime.isEnabled()).toBe(false);
		expect(made.runtime.situation()).toContain("cannot be read");
		const { kind, text } = await made.runtime.acquire(made.ctx);
		expect(kind).toBe("refused");
		expect(text).toContain("team seat take steal: true");
	});
});

describe("a board with no bus", () => {
	test("prints the id's tail, because no record answers for a name", async () => {
		const made = await seatCase({ bus: false });
		const { text } = await made.runtime.acquire(made.ctx);

		// A solo board still seats a lead: the word is the one `shortId` states, and no write invented one.
		expect(text).toContain(`seat: ${shortId(ME)} · lease 30m`);
		expect(text).not.toContain(LEAD);
	});
});
