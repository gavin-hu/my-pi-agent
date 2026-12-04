/**
 * The seat's runtime: the lease, and the chip.
 *
 * The mode is a lease (`lib/workflow/seat-lease.ts`), so the cases that used to ask "is the page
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
import { readSeat, type SeatHolder, type SeatLease, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { createLeadRuntime, type LeadDeps, NO_TEAM_REFUSAL } from "./runtime.ts";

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
}

let cases = 0;

function caseDeps(
	options: {
		active?: string[];
		pinnedSubagent?: boolean;
		branch?: unknown[];
		broken?: boolean;
		onTeam?: boolean;
		working?: boolean;
	} = {},
) {
	const n = cases++;
	const dir = join(ROOT, `board-${n}`);
	const lockDir = join(ROOT, `presence-${n}`);
	const told: string[] = [];
	const clock = { now: NOW };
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
		onTeam: async () => options.onTeam ?? true,
		now: () => clock.now,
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
	};
	const fake = makePi(options);
	const ctx = fakeCtx({ mode: "tui", hasUI: true, branch: options.branch ?? [] });
	return {
		...fake,
		deps,
		ctx: ctx.ctx,
		statusCalls: ctx.statusCalls,
		runtime: createLeadRuntime(deps),
	};
}

/** The lease the board's store holds, as a case reads it. */
async function leaseOf(dir: string): Promise<SeatLease | undefined> {
	const read = await readSeat(dir);
	return read.kind === "lease" ? read.lease : undefined;
}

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
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"], onTeam: false });
		const answer = await runtime.acquire(ctx);

		expect(answer.kind).toBe("refused");
		// One cause, one wording: the clause the door prints is this one.
		expect(answer.text).toContain(NO_TEAM_REFUSAL);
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
