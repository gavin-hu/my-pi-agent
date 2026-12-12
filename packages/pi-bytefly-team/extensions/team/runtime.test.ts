/**
 * The seat's runtime: the lease, and the chip.
 *
 * The mode is a lease (`lib/record/workflow/seat-text.ts`), so the cases that used to ask "is the page
 * served here?" ask the store instead: a lease this session holds arms it, anybody else's stands it
 * down, and a lapsed one is renewed rather than lost. Every write goes to a real temp directory,
 * because the lock and the record are the subject.
 *
 * It hides nothing and refuses nothing (#1173). The cases that used to prove a closed list went with
 * the list: admission is `write-gate.test.ts`'s, availability is `memberTools`'.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSeat, type SeatHolder, type SeatLease, takeSeat } from "./card/seat-text.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { Membership } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { causeOf, JOIN_DOORS, notOnTeam } from "@gavin-hu/pi-bytefly/lib/record/team/join.ts";
import { noTeamLine } from "./card/hand-text.ts";
import { createLeadRuntime, type LeadDeps, noTeamRefusal } from "./runtime.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-runtime-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
const GAVIN: SeatHolder = { id: "gavin" };
const MIKE: SeatHolder = { id: "mike" };

const ACTIVE = [
	"read",
	"grep",
	"bash",
	"write",
	"edit",
	"worktree",
	"job",
	"watch",
	"powershell",
	"board",
	"card",
	"session",
	"plan",
	"todo",
	"goal",
	"question",
	"web_search",
	"web_fetch",
	"subagent",
];

/** A pi whose `subagent` declares the read-only pin, plus two annotated strangers the list has never heard of. */
function makePi(options: { active?: string[]; pinnedSubagent?: boolean; allTools?: unknown[] } = {}) {
	const subagent =
		options.pinnedSubagent === false
			? { name: "subagent", parameters: { properties: {} } }
			: {
					name: "subagent",
					parameters: { properties: { readOnly: { type: "boolean" } } },
				};
	return createFakePi({
		active: options.active ?? ACTIVE,
		allTools: options.allTools ?? [
			subagent,
			{ name: "mcp_read", annotations: { readOnlyHint: true } },
			{ name: "mcp_write", annotations: { readOnlyHint: false } },
			{ name: "mystery" },
		],
	});
}

/** A board of this case's own: its directory, its lock's, the clock, and the notices it sent. */
interface CaseDeps extends LeadDeps {
	/** The board's directory, and the lease's own file in it. */
	dir: string;
	seatPath: string;
	/** Every notice the runtime sent, as `to: text`. */
	told: string[];
	/** The board, so a peer's lease can be written around the runtime. */
	seatAt(holder: SeatHolder, now: number): Promise<void>;
	/** Move the clock this case's store answers with. */
	at(next: number): void;
	/** Every tick the runtime armed, as the promise it draws: a case runs the clock instead of waiting for it. */
	ticks: (() => Promise<void>)[];
	/** How many stops the runtime asked for: one disarm, one stop. */
	stops(): number;
}

let cases = 0;

function caseDeps(
	options: {
		active?: string[];
		pinnedSubagent?: boolean;
		branch?: unknown[];
		broken?: boolean;
		membership?: Membership;
		working?: boolean;
	} = {},
) {
	const n = cases++;
	const dir = join(ROOT, `board-${n}`);
	const lockDir = join(ROOT, `presence-${n}`);
	const told: string[] = [];
	const clock = { now: NOW };
	const ticks: (() => Promise<void>)[] = [];
	let stops = 0;
	const deps: CaseDeps = {
		board: async () => {
			if (options.broken === true) throw new Error("no store here");
			return { dir, lockDir };
		},
		holder: async () => GAVIN,
		// No record answers here, so the word is the id's tail — and these ids spell their tails as their words.
		rows: async () => [],
		// The team's two halves are seams here: `seat.test.ts` drives the factory's own join and leave,
		// and this suite is the lease. `absent` is what a leave answers for a session the bus never had.
		notify: async (_ctx, to, text) => {
			told.push(`${to}: ${text}`);
			return undefined;
		},
		// The seat is a role over a member: a case says whether this session is on the team.
		membership: async () =>
			options.membership ??
			({
				kind: "member",
				row: { id: "x", label: "x", mode: "tui", lastSeen: 0, mail: 0 },
				state: "live",
			} as Membership),
		now: () => clock.now,
		// The chip's tick, recorded rather than armed: fifteen seconds is a clock a case never waits on. The
		// product hands a void callback to the timer and this one returns its draw, so the case awaits it.
		interval: (_ms, tick) => {
			ticks.push(tick as () => Promise<void>);
			return () => {
				stops += 1;
			};
		},
		dir,
		seatPath: join(dir, "seat.json"),
		told,
		seatAt: async (holder, now) => {
			const taken = await takeSeat({ dir, lockDir, now, holder });
			if (!taken.ok) throw new Error(taken.refusal.kind);
		},
		at: (next) => {
			clock.now = next;
		},
		ticks,
		stops: () => stops,
	};
	const fake = makePi(options);
	const ctx = fakeCtx({ mode: "tui", hasUI: true, branch: options.branch ?? [] });
	return {
		...fake,
		deps,
		ctx: ctx.ctx,
		statusCalls: ctx.statusCalls,
		statuses: ctx.statuses,
		runtime: createLeadRuntime(deps),
	};
}

/** The lease the board's store holds, as a case reads it. */
async function leaseOf(dir: string): Promise<SeatLease | undefined> {
	const read = await readSeat(dir);
	return read.kind === "lease" ? read.lease : undefined;
}

describe("lead runtime — the chip", () => {
	// The chip is a string a footer repaints, and a lease lapses with no write: these are the cases that
	// keep the two from telling a third story (#1407). The page and `/lead` read the same rule.
	test("lapses with the lease on its own tick, and says so instead of claiming the office", async () => {
		const { runtime, ctx, statuses, deps } = caseDeps();
		await runtime.acquire(ctx);
		expect(statuses.get(STATUS_KEYS.leadMode)).toBe(`${GLYPHS.lead} lead · 10m`);
		// Thirty-one minutes later the record has been free for twenty-one, and no door has run: the page
		// already says `unheld 21m`, and the chip is the surface that used to keep saying `lead`.
		deps.at(NOW + 31 * 60_000);
		expect(deps.ticks.length).toBe(1);
		await deps.ticks[0]?.();
		expect(statuses.get(STATUS_KEYS.leadMode)).toBe(`${GLYPHS.lead} lead · lapsed 21m`);
	});

	test("writes nothing to the lease: it draws, and renewal stays the doors' work", async () => {
		const { runtime, ctx, deps } = caseDeps();
		await runtime.acquire(ctx);
		const taken = await leaseOf(deps.dir);
		deps.at(NOW + 31 * 60_000);
		await deps.ticks[0]?.();
		// A tick that renewed would let an abandoned pane hold the office for ever and refuse every take.
		expect(await leaseOf(deps.dir)).toEqual(taken);
	});

	test("draws nothing for a seat that is not this session's", async () => {
		const { runtime, ctx, statuses } = caseDeps();
		await runtime.reconcile(ctx);
		expect(statuses.has(STATUS_KEYS.leadMode)).toBe(false);
	});

	test("arms one tick however many doors ask, and stops it at shutdown", async () => {
		const { runtime, ctx, deps } = caseDeps();
		await runtime.reconcile(ctx);
		await runtime.reconcile(ctx);
		await runtime.reconcile(ctx);
		expect(deps.ticks.length).toBe(1);
		runtime.disarm();
		runtime.disarm();
		expect(deps.stops()).toBe(1);
	});
});

describe("lead runtime — the lease", () => {
	test("acquire takes the lease, and writes no seat to the branch", async () => {
		const { runtime, ctx, entries, deps, activeTools } = caseDeps({ active: ["read", "write"] });
		const { text: line } = await runtime.acquire(ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(line).toContain("seat: gavin · 10m left");
		// The seat is a licence, not a filter (#1173): the active set is exactly what it was.
		expect(activeTools()).toEqual(["read", "write"]);
		// The office is the record and nothing else (#1133): a branch entry would be a second answer that a
		// `/resume` could revive after the store took the seat away.
		expect(entries).toEqual([]);
		expect((await readSeat(deps.dir)).kind).toBe("lease");
		expect(deps.told).toEqual([]);
	});

	test("drop removes the lease, and leaves the tool set a member's", async () => {
		const { runtime, ctx, activeTools } = caseDeps({ active: ["read", "write"] });
		await runtime.acquire(ctx);
		expect(await runtime.drop(ctx)).toEqual({ was: true });
		expect(runtime.isEnabled()).toBe(false);
		expect(activeTools()).toEqual(["read", "write"]);
		// Nothing left to drop is not a seat this session had.
		expect(await runtime.drop(ctx)).toEqual({ was: false });
	});

	test("refuses to take a seat another session holds, and changes nothing", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"] });
		await deps.seatAt(MIKE, NOW);
		const { text: line } = await runtime.acquire(ctx);
		expect(line).toContain("mike holds it");
		expect(runtime.isEnabled()).toBe(false);
	});

	test("a session on no team takes no seat, and the sentence is the door's", async () => {
		// The write's own guard: `/lead` refuses before this is asked (#1252), and the lease's rule is still
		// stated where the lease is written rather than only where a person typed.
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"], membership: { kind: "absent" } });
		const answer = await runtime.acquire(ctx);

		expect(answer.kind).toBe("refused");
		// One cause, one wording: the clause the door prints is this one.
		expect(answer.text).toContain(noTeamRefusal({ kind: "absent" }));
		expect(runtime.isEnabled()).toBe(false);
		expect((await readSeat(deps.dir)).kind).toBe("none");
	});

	test("a lease another session holds is no seat, and writes nothing off", async () => {
		const { runtime, ctx, deps, entries } = caseDeps({ active: ["read", "write"] });
		await deps.seatAt(MIKE, NOW);
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		expect(runtime.situation()).toContain("mike holds it");
		expect(entries).toEqual([]);
	});

	test("a lapsed lease this session still owns is renewed rather than lost", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"] });
		await deps.seatAt(GAVIN, NOW - 31 * 60_000);
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(runtime.situation()).toBeUndefined();
	});

	test("a record this build cannot read is no seat, and says why", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"] });
		await deps.seatAt(GAVIN, NOW);
		writeFileSync(deps.seatPath, "{ not a seat\n");
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		expect(runtime.situation()).toContain("cannot be read");
	});

	test("a board that cannot be read stands the seat down instead of throwing", async () => {
		const { runtime, ctx } = caseDeps({ active: ["read", "write"], broken: true });
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		expect(runtime.situation()).toContain("board could not be read");
	});

	test("a lease this session holds is renewed rather than taken again", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"] });
		await runtime.acquire(ctx);
		const taken = await leaseOf(deps.dir);
		deps.at(NOW + 5 * 60_000);
		const again = await runtime.acquire(ctx);
		// The door a person may send twice: the answer says the seat is still here, the acquisition time is
		// the one it had, and the term is fresh.
		expect(again.kind).toBe("renewed");
		expect(again.text).toContain("seat: gavin ·");
		expect((await leaseOf(deps.dir))?.acquiredAt).toBe(taken?.acquiredAt);
		expect((await leaseOf(deps.dir))?.renewedAt).toBe(NOW + 5 * 60_000);
	});

	test("renews once two thirds of the term are spent, and not on every turn", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"] });
		await runtime.acquire(ctx);
		const taken = await leaseOf(deps.dir);
		// A turn inside the quiet half writes no record: the lease is where a renewal lands, and the
		// branch the acquire wrote already agrees, so neither moves.
		await runtime.reconcile(ctx);
		await runtime.reconcile(ctx);
		expect((await leaseOf(deps.dir))?.renewedAt).toBe(taken?.renewedAt);
		deps.at(NOW + 16 * 60_000);
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect((await leaseOf(deps.dir))?.renewedAt).toBe(NOW + 16 * 60_000);
	});

	test("a /tree that restores an old seat entry revives nothing", async () => {
		// #1130's class, retired: a branch whose last lead entry says the seat was on, and a store that
		// says nobody holds it. The entry is read by no door any more, so the seat is off and there is
		// nothing to write off — which is the whole repair (#1133).
		const legacy = [{ type: "custom", customType: "lead-mode", data: { enabled: true, removed: [] } }];
		const { runtime, ctx, entries } = caseDeps({ branch: legacy });
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		await runtime.reconcile(ctx);
		expect(entries).toEqual([]);
	});
});

/** One roster row, for the two answers that carry one: no case here prints it. */
const ROW = { id: "01a2", label: "gavin", mode: "tui", lastSeen: 0, mail: 0 };

/** Every way a session is off the team, and the words #1288 asks each one to carry. */
const CAUSES: readonly { answer: Membership; says: string }[] = [
	{ answer: { kind: "absent" }, says: "the session bus has no record of this session" },
	{ answer: { kind: "gone", row: ROW }, says: "names a process that has ended" },
	{ answer: { kind: "elsewhere", row: ROW }, says: "another pane holds this transcript's id" },
	{ answer: { kind: "unknown", why: "no-session-id" }, says: "the host reports no session id" },
	{ answer: { kind: "unknown", why: "unreadable" }, says: "the roster could not be read" },
];

describe("a teamless refusal names its cause", () => {
	test("gives every way off the team its own sentence", () => {
		// The card's whole reason: one sentence for four answers leaves a reader unable to tell
		// whether to join, to join again, or to open another pane.
		const says = CAUSES.map(({ answer }) => causeOf(answer));
		expect(says.every((cause) => cause !== undefined)).toBe(true);
		expect(new Set(says).size, "two answers sharing a sentence is one answer").toBe(CAUSES.length);
	});

	test("says what each answer means, in the clause the card asked for", () => {
		const offenders = CAUSES.filter(({ answer, says }) => !(causeOf(answer) ?? "").includes(says)).map(
			({ says }) => says,
		);
		expect(offenders, "a cause whose sentence does not say what the answer means").toEqual([]);
	});

	test("has no cause for a member, so a caller holding one answer never asks twice", () => {
		expect(causeOf({ kind: "member", row: ROW, state: "live" })).toBeUndefined();
	});

	test("frames one cause three ways, and never drops it", () => {
		// A claim, an offer and a seat refuse for three different reasons, so each keeps its frame —
		// and all three print the funnel's one clause, which is what stops two doors wording it twice.
		for (const { answer } of CAUSES) {
			const cause = causeOf(answer) as string;
			expect(notOnTeam(answer)).toBe(`Not on the team: ${cause}. Join with ${JOIN_DOORS}.`);
			expect(noTeamRefusal(answer)).toContain(cause);
			expect(noTeamLine(cause)).toStartWith(`hand needs a team: ${cause} — an offer is addressed`);
		}
	});

	test("the seat's refusal is the cause's, not a generic sentence", async () => {
		// The end of the wire: the seam hands a value, and the sentence a person reads carries it.
		const { runtime, ctx } = caseDeps({ membership: { kind: "gone", row: ROW } });
		const answer = await runtime.acquire(ctx);
		expect(answer.kind).toBe("refused");
		expect(answer.text).toContain("names a process that has ended");
	});
});
