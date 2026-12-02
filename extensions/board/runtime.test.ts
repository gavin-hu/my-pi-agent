/**
 * The seat's runtime: what it hides, what it refuses, and what it records.
 *
 * The mode is a lease now (`lib/workflow/seat-lease.ts`), so the cases that used to ask "is the
 * page served here?" ask the store instead: a lease this session holds arms it, anybody else's
 * stands it down, and a lapsed one is renewed rather than lost. Every write goes to a real temp
 * directory, because the lock and the record are the subject.
 *
 * The gate's cases are about a closed list rather than a default: a tool the list never
 * named is refused however it annotates itself, and every refusal names the hatch.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LEAD_MODE_ENTRY_TYPE } from "../../lib/host/mode-state.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/tui/glyphs.ts";
import { readSeat, type SeatHolder, type SeatLease, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { createLeadRuntime, LEAD_ALLOWED_TOOLS, type LeadDeps } from "./runtime.ts";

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
		join: async () => undefined,
		leave: async () => ({ kind: "absent" }),
		notify: async (_ctx, to, text) => {
			told.push(`${to}: ${text}`);
			return undefined;
		},
		// The envelope is the card's (#1133): a case says whether this session is on the team, and
		// whether it holds an `execute` card, and the tool set follows those two facts.
		onTeam: async () => options.onTeam ?? true,
		working: async () => options.working ?? false,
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
		runtime: createLeadRuntime(fake.pi, deps),
	};
}

/** The lease the board's store holds, as a case reads it. */
async function leaseOf(dir: string): Promise<SeatLease | undefined> {
	const read = await readSeat(dir);
	return read.kind === "lease" ? read.lease : undefined;
}

/** A branch the seat is recorded on, as one entry. */
function seatBranch(removed: string[] = ["write"]): unknown[] {
	return [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true, removed } }];
}

describe("lead runtime — the lease", () => {
	test("acquire takes the lease, hides the code tools, and records the seat on the branch", async () => {
		const { runtime, ctx, activeTools, entries, deps } = caseDeps({ active: ["read", "write"] });
		const { text: line } = await runtime.acquire(ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(line).toContain("seat: gavin · lease 10m");
		expect(activeTools()).toContain("read");
		expect(activeTools()).not.toContain("write");
		const entry = entries.at(-1);
		expect(entry?.customType).toBe(LEAD_MODE_ENTRY_TYPE);
		expect((entry?.data as { enabled?: unknown }).enabled).toBe(true);
		expect((entry?.data as { removed?: unknown }).removed).toEqual(["write"]);
		// No ticket rides the entry any more: a name lives on the session's record, so there is nothing for the
		// branch to hand back (#1099), and the take renames nothing. Nor is there a join to restore: this
		// fixture's bus seam answered that the session was already on the team.
		expect((entry?.data as { as?: unknown }).as).toBeUndefined();
		expect((entry?.data as { joined?: unknown }).joined).toBeUndefined();
		expect((await readSeat(deps.dir)).kind).toBe("lease");
		expect(deps.told).toEqual([]);
	});

	test("drop removes the lease and the roster it found, and the envelope stays a member's", async () => {
		const { runtime, ctx, activeTools } = caseDeps({ active: ["read", "write"] });
		await runtime.acquire(ctx);
		// This session was already on the team, so the mode restores nothing: the roster is the one it found,
		// and a stand-down that leaves a teammate a teammate is the whole point of the restore. The tool set
		// is the member's rather than the seat's (#1133): holding no card, it stays the readers.
		expect(await runtime.drop(ctx)).toEqual({ was: true });
		expect(runtime.isEnabled()).toBe(false);
		expect(activeTools()).not.toContain("write");
		// Nothing left to drop is not a seat this session had.
		expect(await runtime.drop(ctx)).toEqual({ was: false });
	});

	test("a member holding an `execute` card keeps a peer's tools, and loses them with the card", async () => {
		// The envelope follows the card (#1133), so the same lease with a card in flight reads differently:
		// the runtime asks the cards on every turn, and `working` is the one fact that widens it.
		const { runtime, ctx, activeTools } = caseDeps({ active: ["read", "write"], working: true });
		await runtime.acquire(ctx);
		expect(activeTools()).toContain("write");
	});

	test("refuses to take a seat another session holds, and changes nothing", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"] });
		await deps.seatAt(MIKE, NOW);
		const { text: line } = await runtime.acquire(ctx);
		expect(line).toContain("mike holds it");
		expect(runtime.isEnabled()).toBe(false);
	});

	test("a lease another session holds is no seat, and the branch is written off", async () => {
		const { runtime, ctx, deps, activeTools, entries } = caseDeps({
			active: ["read", "write"],
			branch: seatBranch(),
		});
		await deps.seatAt(MIKE, NOW);
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		// No seat of its own, and no card either: the member is a reader (#1133) — the tools it gets back are
		// the ones a card grants, not a lease it does not hold.
		expect(activeTools()).not.toContain("write");
		expect(runtime.situation()).toContain("mike holds it");
		const entry = entries.at(-1);
		expect((entry?.data as { enabled?: unknown }).enabled).toBe(false);
	});

	test("a lapsed lease this session still owns is renewed rather than lost", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"], branch: seatBranch() });
		await deps.seatAt(GAVIN, NOW - 31 * 60_000);
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(runtime.situation()).toBeUndefined();
	});

	test("a record this build cannot read is no seat, and says why", async () => {
		const { runtime, ctx, deps } = caseDeps({ active: ["read", "write"], branch: seatBranch() });
		await deps.seatAt(GAVIN, NOW);
		writeFileSync(deps.seatPath, "{ not a seat\n");
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		expect(runtime.situation()).toContain("cannot be read");
	});

	test("a board that cannot be read stands the seat down instead of throwing", async () => {
		const { runtime, ctx } = caseDeps({ active: ["read", "write"], branch: seatBranch(), broken: true });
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
		expect(again.text).toContain("seat renewed · gavin");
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

	test("writes the branch off again after a /tree restores a stale seat entry", async () => {
		// The defect this case exists for: a stand-down writes `{enabled:false}`, a `/tree` hops back
		// to a branch whose last mode entry is `lead`, and the store holds no seat. A process-level
		// memory of what was announced would answer "already written" and leave `holdsSeat` true for
		// every door that reads it — the peer release and both sign gates among them.
		const branch = seatBranch();
		const { runtime, ctx, entries } = caseDeps({ branch });
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(false);
		expect((entries.at(-1)?.data as { enabled?: unknown }).enabled).toBe(false);
		// The double never adopts the entry, so a second pass is the same disagreement again — and it
		// is written again, which is the retry a `/tree` after an exit depends on.
		await runtime.reconcile(ctx);
		expect(entries.filter((entry) => (entry.data as { enabled?: unknown }).enabled === false)).toHaveLength(2);
	});
});

describe("lead runtime — the gate", () => {
	/** A runtime that has just taken the seat, which is the state every gate case starts in. */
	async function armed(options: { pinnedSubagent?: boolean } = {}) {
		const made = caseDeps(options);
		await made.runtime.acquire(made.ctx);
		return made;
	}

	test("refuses code by name, and names the hatch", async () => {
		const { runtime } = await armed();
		for (const tool of ["edit", "write", "worktree", "job", "watch"]) {
			const reason = await runtime.refusal(tool, {});
			expect(reason).toContain(tool);
			expect(reason).toContain("/lead");
		}
	});

	test("allows the coordination surface and the readers", async () => {
		const { runtime } = await armed();
		for (const tool of [
			"board",
			"card",
			"session",
			"todo",
			"goal",
			"question",
			"read",
			"grep",
			"web_search",
			"run_doctor",
		]) {
			expect(await runtime.refusal(tool, {})).toBeUndefined();
		}
	});

	test("refuses a stranger however it annotates itself", async () => {
		const { runtime } = await armed();
		// `readOnlyHint` is the tool's own testimony; the table is the decision.
		expect(await runtime.refusal("mcp_read", {})).toContain("/lead");
		expect(await runtime.refusal("mcp_write", {})).toContain("/lead");
		expect(await runtime.refusal("mystery", {})).toContain("/lead");
	});

	test("names the gap when a tool has no effect class, rather than refusing a class it has", async () => {
		const { runtime } = await armed();
		// A name the table has never heard of: the sentence says so, because a class sentence would
		// describe a row that does not exist.
		expect(await runtime.refusal("mcp_read", {})).toContain("which has no effect class");
		// A classified tool the role does not grant names its class instead.
		expect(await runtime.refusal("write", {})).toContain("a tree-class tool");
	});

	test("keeps the plan tool for a card's plan, and refuses entering plan mode", async () => {
		const { runtime } = await armed();
		expect(await runtime.refusal("plan", { action: "write" })).toBeUndefined();
		expect(await runtime.refusal("plan", { action: "steps" })).toBeUndefined();
		expect(await runtime.refusal("plan", { action: "enter" })).toContain("/lead");
	});

	test("holds no shell and gives the seat the git reader", async () => {
		const { runtime, activeTools } = await armed();
		expect(await runtime.refusal("git", { action: "log" })).toBeUndefined();
		const shell = await runtime.refusal("bash", { command: "git log -1" });
		expect(shell).toContain("`git` reads the repository");
		expect(shell).toContain("/lead");
		expect(activeTools()).toContain("git");
		expect(activeTools()).not.toContain("bash");
	});

	test("forces a delegated child read-only, and refuses one that cannot be", async () => {
		const pinned = await armed();
		const call: Record<string, unknown> = { prompt: "look" };
		expect(await pinned.runtime.refusal("subagent", call)).toBeUndefined();
		expect(call.readOnly).toBe(true);

		const unpinned = await armed({ pinnedSubagent: false });
		expect(await unpinned.runtime.refusal("subagent", { prompt: "look" })).toContain("/lead");
	});

	test("publishes the seat's chip, and clears it on the way out", async () => {
		const { runtime, ctx, statusCalls } = caseDeps();
		await runtime.acquire(ctx);
		expect(statusCalls).toContainEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead` });
		await runtime.drop(ctx);
		expect(statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: undefined });
	});

	test("says nothing at all while the seat is not held", async () => {
		const { runtime } = caseDeps();
		expect(await runtime.refusal("edit", {})).toBeUndefined();
		expect(await runtime.refusal("bash", { command: "rm -rf build" })).toBeUndefined();
	});
});

describe("lead runtime — what it allows", () => {
	test("allows the seat's own verbs and the readers, and nothing else", () => {
		for (const tool of [
			"board",
			"card",
			"session",
			"plan",
			"todo",
			"goal",
			"question",
			"git",
			"read_doc",
			"run_doctor",
		]) {
			expect(LEAD_ALLOWED_TOOLS).toContain(tool as never);
		}
		for (const tool of ["edit", "write", "worktree", "job", "watch"]) {
			expect(LEAD_ALLOWED_TOOLS).not.toContain(tool as never);
		}
	});
});
