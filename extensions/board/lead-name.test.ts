/**
 * Lead mode's other half: the name.
 *
 * A sign is decided by a label, so the seat without the lead's name is a lead that cannot sign. These
 * cases are about the pair moving together: the name is asked for before the lease, a refused name
 * takes no lease and leaves no mode, the ticket the branch carries is what a hand leaves alone, and
 * the slot itself is the leave's to drop (`seat.test.ts`).
 *
 * Its own suite rather than cases in `runtime.test.ts`: that file sits at 379 of the 400-line bar, and
 * a suite past the bar is split, never grown.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { LEAD_MODE_ENTRY_TYPE } from "../../lib/mode-state.ts";
import type { LeaveFacts } from "../../lib/workflow/leave.ts";
import { readSeat, type SeatHolder, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { createLeadRuntime, type LeadDeps } from "./runtime.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-name-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
const LEAD: SeatHolder = { id: "s-gavin", label: "gavin" };
/** The session that takes the seat: a teammate's name, so the ticket and the lead's name are two words. */
const TOM: SeatHolder = { id: "s-tom", label: "tom" };

let cases = 0;

/**
 * A board of this case's own, a project whose lead is `gavin`, and a session called `tom`.
 *
 * `seat` puts the lease in tom's hands before the case starts, which is the state a reconcile or a
 * stand-down is asked about; `refuse` is the one name the bus will not take.
 */
async function seatCase(options: { branch?: unknown[]; refuse?: string; seat?: boolean; leave?: LeaveFacts } = {}) {
	const n = cases++;
	const dir = join(ROOT, `board-${n}`);
	const lockDir = join(ROOT, `presence-${n}`);
	const renamed: string[] = [];
	if (options.seat !== false) await takeSeat({ dir, lockDir, now: NOW, holder: TOM });
	const deps: LeadDeps = {
		board: async () => ({ dir, lockDir, lead: LEAD.label }),
		holder: async () => TOM,
		name: async (_ctx, to) => {
			if (to === options.refuse) return { refused: `${to} is held by a live session` };
			renamed.push(to);
			return {};
		},
		// The team is a seam with no wire: the membership `/lead` joins and leaves is `seat.test.ts`'s,
		// driven through the factory. Here the name is the subject, so the join has nothing to do and the
		// leave answers the one fact the stand-down carries.
		join: async () => undefined,
		leaveBlockers: async () => [],
		leave: async () => options.leave ?? { kind: "absent" },
		notify: async () => undefined,
		now: () => NOW,
	};
	const fake = createFakePi();
	const made = fakeCtx({ mode: "tui", hasUI: true, branch: options.branch ?? [] });
	return { runtime: createLeadRuntime(fake.pi, deps), ctx: made.ctx, entries: fake.entries, renamed, dir };
}

/** A branch carrying the seat and the ticket a rename left, which is what a resume replays. */
function ticketBranch(as = "tom"): unknown[] {
	return [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true, removed: ["write"], as } }];
}

describe("lead runtime — the name", () => {
	test("takes the lead's name before the lease, and records the ticket it replaces", async () => {
		const { runtime, ctx, entries, renamed } = await seatCase({ seat: false });

		const line = await runtime.acquire(ctx);

		expect(line).toContain("seat: tom · lease 30m");
		expect(runtime.isEnabled()).toBe(true);
		expect(renamed).toEqual([LEAD.label]);
		// The ticket is who this session was: the rename it protects can be undone from the branch alone.
		expect((entries.at(-1)?.data as { as?: unknown }).as).toBe(TOM.label);
	});

	test("a name the bus refuses is no seat, and takes no lease", async () => {
		const { runtime, ctx, renamed, dir } = await seatCase({ seat: false, refuse: LEAD.label });

		const line = await runtime.acquire(ctx);

		expect(line).toContain("not taken — gavin is held by a live session");
		expect(runtime.isEnabled()).toBe(false);
		expect(renamed).toEqual([]);
		expect((await readSeat(dir)).kind).toBe("none");
	});

	test("the way out leaves the name to the leave, so the seat goes down without a second rename", async () => {
		const going = await seatCase({ branch: ticketBranch() });
		await going.runtime.reconcile(going.ctx);
		expect(going.runtime.isEnabled()).toBe(true);
		expect(going.renamed).toEqual([LEAD.label]);

		expect(await going.runtime.drop(going.ctx)).toEqual({ was: true, facts: { kind: "absent" } });
		// Not the ticket: the leave drops the slot this session stood in, and handing the old name back
		// here would leave a standing behind for a session that just left the team.
		expect(going.renamed).toEqual([LEAD.label]);
		expect(going.runtime.isEnabled()).toBe(false);
	});

	test("a leave that did not land gives the ticket back, so no label is left owned by no seat", async () => {
		// The bus refused the leave, so this session is still on the team and still holds the lead's slot:
		// the ticket is the only name recorded to put back, and the next lead cannot take a label nobody
		// is the seat for.
		const kept = await seatCase({
			branch: ticketBranch(),
			refuse: TOM.label,
			leave: { kind: "failed", error: "the session bus is not loaded" },
		});
		await kept.runtime.reconcile(kept.ctx);

		expect(await kept.runtime.drop(kept.ctx)).toEqual({
			was: true,
			facts: { kind: "failed", error: "the session bus is not loaded" },
			leftover: "tom is held by a live session",
		});
		// The bus refused the ticket, which is the leftover the line carries; nothing else was renamed.
		expect(kept.renamed).toEqual([LEAD.label]);
	});

	test("a branch with no ticket hands the seat on without guessing a name", async () => {
		// An entry written before the ticket existed. There is nothing recorded to hand back, so the hand
		// leaves the label where it is rather than inventing the name the peer should take.
		const { runtime, ctx, renamed } = await seatCase({
			branch: [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true } }],
		});
		await runtime.reconcile(ctx);

		expect(await runtime.hand(ctx, "mike")).toContain("seat: mike");
		expect(renamed).toEqual([LEAD.label]);
	});
});
