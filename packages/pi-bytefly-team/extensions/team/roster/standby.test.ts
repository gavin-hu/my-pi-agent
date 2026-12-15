/**
 * Standby election and the two seat/card refusals: pure ordering, the takeover audit, notices, the
 * `/new` resume, and the pen ceiling that the election never moves.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { PLAN_MODE_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import {
	handSeat,
	LEASE_MS,
	readSeat,
	type SeatLease,
	seatHolderOf,
	takeSeat,
} from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";
import { namedRows } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import type { Membership } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { boardHarness } from "../../../../../test/helpers/board.ts";
import { writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { rosterSession } from "../../../../../test/helpers/fixtures/session-roster.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { penRefusal, seatTakes } from "../card/lead.ts";
import { seatTakeRefusal } from "../card/seat-text.ts";
import { actorOf } from "../card/session.ts";
import type { LeadFacts } from "../lead-context.ts";
import { createLeadRuntime } from "../runtime.ts";
import { checkStandby, electStandby, standbyDebtKinds, type StandbyDeps } from "./standby.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;
const MEMBER: Membership = {
	kind: "member",
	row: rosterSession(NOW, "s-member", "member"),
	state: "live",
};

/** The facts a debt test needs, with every group empty unless the case names it. */
function factsOf(overrides: Partial<LeadFacts> = {}): LeadFacts {
	return {
		standing: { kind: "absent" },
		authority: "lead",
		approve: [],
		review: [],
		land: [],
		requested: [],
		untold: [],
		pool: [],
		ready: [],
		blocked: [],
		mail: 0,
		peers: [],
		gates: { plan: 0, review: 0, land: 0 },
		escalations: [],
		dispatch: [],
		...overrides,
	};
}

/** One joined-session record on the board's bus, live at `NOW` unless the case says otherwise. */
async function seedRow(
	board: ReturnType<typeof boardHarness>,
	id: string,
	label: string,
	extra: { pid?: number; lastSeen?: number } = {},
): Promise<void> {
	const busDir = await board.runtime.busDir(board.cwd);
	writeBusRecord(busDir, {
		id,
		label,
		lastSeen: extra.lastSeen ?? NOW,
		watching: { armed: true, wake: true },
		...(extra.pid === undefined ? {} : { pid: extra.pid }),
	});
}

/** One card file on a real store, named the way the reader expects. */
function writeCardFile(dir: string, card: ReturnType<typeof boardCard>): void {
	const cards = join(dir, "cards");
	mkdirSync(cards, { recursive: true });
	writeFileSync(join(cards, `${card.id.padStart(4, "0")}.json`), JSON.stringify(card));
}

/** One unapproved plan card: the board-wide `approve` debt a vacancy elects a standby for. */
async function writeDebt(board: ReturnType<typeof boardHarness>, id = "1"): Promise<void> {
	const store = await board.runtime.store(board.cwd);
	const card = boardCard(id, {
		planPath: "plans/p.md",
		owner: { id: "s-owner", label: "owner" },
		contract: { goal: "G", acceptance: "A", scopeOut: "S", verify: "bun run check" },
	});
	writeCardFile(store.dir, card);
}

/** The election's seams over a harness, with a recorder for the notices it sends. */
function depsOf(
	board: ReturnType<typeof boardHarness>,
	notify: StandbyDeps["notify"] = async () => undefined,
	membership: StandbyDeps["membership"] = async () => MEMBER,
): StandbyDeps {
	return { session: board.runtime, ctx: board.ctx, membership, notify };
}

/** One candidate session's runtime, wired the way the round's `leadDeps` wires it. */
function runtimeOf(board: ReturnType<typeof boardHarness>, clock: { now: number }) {
	return createLeadRuntime({
		board: async (cwd) => {
			const store = await board.runtime.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir() };
		},
		holder: async (ctx) => seatHolderOf(await board.runtime.who(ctx as never, ctx.cwd)),
		rows: async (ctx) => namedRows((await board.runtime.roster(ctx.cwd)) ?? []),
		notify: async () => undefined,
		membership: async () => MEMBER,
		now: () => clock.now,
	});
}

describe("the pure election", () => {
	test("names the board-wide debt kinds, in one fixed order, and ignores reader-relative and dispatch facts", () => {
		expect(standbyDebtKinds(factsOf())).toEqual([]);
		const facts = factsOf({
			requested: ["#1"],
			approve: ["#2"],
			review: ["#3"],
			land: ["#4"],
			untold: ["#5"],
			mail: 4,
			overdue: { count: 2, age: "1h" },
			blocked: [{ ref: "#6", why: "waiting" }],
			pool: ["#7"],
			ready: ["#8"],
		});
		expect(standbyDebtKinds(facts)).toEqual(["requested", "approve", "review", "land", "untold"]);
	});

	test("orders eligible candidates deterministically, excluding gone, id-less and busy sessions", () => {
		const rows = [
			rosterSession(NOW, "s-gone", "gone", { pid: 999_999_999, lastSeen: NOW }),
			rosterSession(NOW, "s-busy", "busy", { startedAt: 1 }),
			rosterSession(NOW, "s-late", "late", { startedAt: 30 }),
			rosterSession(NOW, "s-tie-b", "tie-b", { startedAt: 20 }),
			rosterSession(NOW, "s-tie-a", "tie-a", { startedAt: 20 }),
			rosterSession(NOW, "s-done", "done", { startedAt: 10 }),
			rosterSession(NOW, "", "nameless", { startedAt: 0 }),
		];
		const cards = [
			boardCard("1", { owner: { id: "s-busy", label: "busy" } }),
			boardCard("2", { lane: "done", owner: { id: "s-done", label: "done" }, landed: { sha: "abc", at: 1 } }),
		];
		expect(electStandby(rows, cards, NOW)).toEqual(["s-done", "s-tie-a", "s-tie-b", "s-late"]);
	});
});

describe("the refusal sentences", () => {
	test("a seated session cannot take a card and is sent to /lead drop", () => {
		const refused = seatTakes({ id: "s-lead", label: "lead", seat: "held" });
		expect(refused).toContain("seated session cannot take a card");
		expect(refused).toContain("seat holds no card");
		expect(refused).toContain("/lead drop");
		expect(seatTakes({ id: "s-peer", label: "peer" })).toBeUndefined();
	});

	test("the seat refuses a session holding any open card, naming card release, and ignores done", async () => {
		const board = boardHarness({ track: temps.track, sessionId: "s-one" });
		const store = await board.runtime.store(board.cwd);
		const me = actorOf(await board.runtime.who(board.ctx, board.cwd));
		const owner = { ...(me.id === undefined ? {} : { id: me.id }), label: me.label };
		writeCardFile(store.dir, boardCard("1", { owner, landed: { sha: "abc", at: 1 } }));
		expect(await seatTakeRefusal({ store, me })).toBeUndefined();
		writeCardFile(store.dir, boardCard("2", { owner }));
		const refused = await seatTakeRefusal({ store, me });
		expect(refused).toContain("seat holds no card");
		expect(refused).toContain("#2 plan is yours");
		expect(refused).toContain("card release 2");
	});
});

describe("the standby election on a board", () => {
	test("takes the seat deterministically, records the audit, and self-adopts without self-mail", async () => {
		const board = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-one" });
		await seedRow(board, "s-two", "two");
		await seedRow(board, "s-one", "one");
		await writeDebt(board);
		const store = await board.runtime.store(board.cwd);
		const sent: Array<{ to: string; text: string }> = [];
		const adopted = await checkStandby(
			depsOf(board, async (to, text) => {
				sent.push({ to, text });
				return undefined;
			}),
		);
		expect(adopted).toBe(true);
		expect(sent).toEqual([]);
		const read = await readSeat(store.dir);
		expect(read.kind).toBe("lease");
		if (read.kind !== "lease") return;
		expect(read.lease.holder).toEqual({ id: "s-one" });
		expect(read.lease.takeover).toEqual({
			by: "standby",
			at: NOW,
			debt: ["approve"],
			previous: { kind: "none" },
			candidates: ["s-one", "s-two"],
		});
	});

	test("notifies the elected peer and the lapsed old holder, naming the standby taker", async () => {
		const board = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-actor" });
		const store = await board.runtime.store(board.cwd);
		await seedRow(board, "s-aa", "aa");
		await seedRow(board, "s-bb", "bb");
		const lapsed = await takeSeat({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: NOW - LEASE_MS - 1,
			holder: { id: "s-old" },
		});
		expect(lapsed.ok).toBe(true);
		await writeDebt(board);
		const sent: Array<{ to: string; text: string }> = [];
		const adopted = await checkStandby(
			depsOf(board, async (to, text) => {
				sent.push({ to, text });
				return undefined;
			}),
		);
		expect(adopted).toBe(false);
		expect(sent.map((one) => one.to)).toEqual(["s-aa", "s-old"]);
		expect(sent[0]?.text).toContain("standby");
		expect(sent[1]?.text).toContain("standby");
		expect(sent[1]?.text).toContain("s-aa");
		const read = await readSeat(store.dir);
		expect(read.kind).toBe("lease");
		if (read.kind !== "lease") return;
		expect(read.lease.holder).toEqual({ id: "s-aa" });
		expect(read.lease.takeover?.previous).toEqual({
			kind: "lapsed",
			holder: { id: "s-old" },
			leaseUntil: NOW - 1,
		});
		expect(read.lease.takeover?.candidates).toEqual(["s-aa", "s-bb"]);
	});

	test("leaves a live seat, no debt, an unreadable record, a planning branch and a non-member alone", async () => {
		const live = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-one" });
		await seedRow(live, "s-one", "one");
		await writeDebt(live);
		const liveStore = await live.runtime.store(live.cwd);
		await takeSeat({ dir: liveStore.dir, lockDir: liveStore.lockDir(), now: NOW, holder: { id: "s-other" } });
		expect(await checkStandby(depsOf(live))).toBe(false);
		const kept = await readSeat(liveStore.dir);
		expect(kept.kind === "lease" ? kept.lease.takeover : "missing").toBeUndefined();

		const debtless = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-one" });
		await seedRow(debtless, "s-one", "one");
		expect(await checkStandby(depsOf(debtless))).toBe(false);
		expect((await readSeat((await debtless.runtime.store(debtless.cwd)).dir)).kind).toBe("none");

		const broken = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-one" });
		await seedRow(broken, "s-one", "one");
		await writeDebt(broken);
		const brokenStore = await broken.runtime.store(broken.cwd);
		mkdirSync(brokenStore.dir, { recursive: true });
		writeFileSync(join(brokenStore.dir, "seat.json"), "{ not a seat\n");
		expect(await checkStandby(depsOf(broken))).toBe(false);

		const planning = boardHarness({
			track: temps.track,
			clock: () => NOW,
			sessionId: "s-one",
			branch: [{ type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: { enabled: true } }],
		});
		await seedRow(planning, "s-one", "one");
		await writeDebt(planning);
		expect(await checkStandby(depsOf(planning))).toBe(false);
		expect((await readSeat((await planning.runtime.store(planning.cwd)).dir)).kind).toBe("none");

		const solo = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-one" });
		await seedRow(solo, "s-one", "one");
		await writeDebt(solo);
		expect(
			await checkStandby(
				depsOf(
					solo,
					async () => undefined,
					async () => ({ kind: "absent" }),
				),
			),
		).toBe(false);
	});

	test("explicit hand and steal win over a standby lease and clear its takeover audit", async () => {
		const board = boardHarness({ track: temps.track, clock: () => NOW, sessionId: "s-one" });
		const store = await board.runtime.store(board.cwd);
		await seedRow(board, "s-one", "one");
		await writeDebt(board);
		expect(await checkStandby(depsOf(board))).toBe(true);
		const stolen = await takeSeat({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: NOW + 1,
			holder: { id: "s-steal" },
			steal: true,
		});
		expect(stolen.ok).toBe(true);
		if (!stolen.ok) return;
		expect(stolen.lease?.takeover).toBeUndefined();
		expect(stolen.displaced?.holder).toEqual({ id: "s-one" });
		const handed = await handSeat({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: NOW + 2,
			holder: { id: "s-steal" },
			to: { id: "s-next" },
		});
		expect(handed.ok).toBe(true);
		if (!handed.ok) return;
		expect(handed.lease?.holder).toEqual({ id: "s-next" });
		expect(handed.lease?.takeover).toBeUndefined();
	});

	test("/new keeps the seat through the stable pane row id, with no branch state", async () => {
		const clock = { now: NOW };
		const pid = 4_242;
		const before = boardHarness({
			track: temps.track,
			clock: () => clock.now,
			sessionId: "s-old",
			pid,
		});
		const after = boardHarness({
			track: temps.track,
			cwd: before.cwd,
			agentDir: before.agentDir,
			clock: () => clock.now,
			sessionId: "s-new",
			pid,
		});
		await seedRow(before, "s-old", "lead", { pid });
		const store = await before.runtime.store(before.cwd);
		await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-old" } });
		const resumed = runtimeOf(after, clock);
		await resumed.reconcile(after.ctx);
		expect(resumed.isEnabled()).toBe(true);
		const read = await readSeat(store.dir);
		expect(read.kind === "lease" ? read.lease.holder : undefined).toEqual({ id: "s-old" });
	});

	test("an election on a person board grants no pen: the pen stays the person's", async () => {
		const board = boardHarness({
			track: temps.track,
			clock: () => NOW,
			sessionId: "s-one",
			authority: "person",
		});
		await seedRow(board, "s-one", "one");
		await writeDebt(board);
		const store = await board.runtime.store(board.cwd);
		expect(await checkStandby(depsOf(board))).toBe(true);
		const lease = await readSeat(store.dir);
		expect(lease.kind === "lease" ? (lease.lease as SeatLease).holder : undefined).toEqual({ id: "s-one" });
		const actor = actorOf(await board.runtime.who(board.ctx, board.cwd));
		expect(store.config().authority).toBe("person");
		expect(penRefusal(actor, "person")).toContain("pen is the person's");
	});
});
