/**
 * Lead mode's other half: the name.
 *
 * A sign is decided by a label, so the seat without the lead's name is a lead that cannot sign. These
 * cases are about the pair moving together: the name is asked for before the lease, a refused name
 * takes no lease and leaves no mode, the ticket the branch carries is what gives the name back, and a
 * bus that keeps it leaves the stand-down standing.
 *
 * Its own suite rather than cases in `runtime.test.ts`: that file sits at 379 of the 400-line bar, and
 * a suite past the bar is split, never grown.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { LEAD_MODE_ENTRY_TYPE } from "../../lib/mode-state.ts";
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
async function seatCase(options: { branch?: unknown[]; refuse?: string; seat?: boolean } = {}) {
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

	test("gives the name back with the seat, and says when the bus keeps it", async () => {
		const going = await seatCase({ branch: ticketBranch() });
		await going.runtime.reconcile(going.ctx);
		expect(going.runtime.isEnabled()).toBe(true);
		expect(going.renamed).toEqual([LEAD.label]);

		expect(await going.runtime.drop(going.ctx)).toEqual({ was: true });
		expect(going.renamed).toEqual([LEAD.label, TOM.label]);

		// A bus that keeps the name takes nothing off the stand-down: the mode ends either way, and the
		// leftover is one clause the line carries.
		const kept = await seatCase({ branch: ticketBranch(), refuse: TOM.label });
		await kept.runtime.reconcile(kept.ctx);
		expect(await kept.runtime.drop(kept.ctx)).toEqual({ was: true, leftover: "tom is held by a live session" });
		expect(kept.runtime.isEnabled()).toBe(false);
	});

	test("a branch with no ticket keeps the name it has, rather than guessing one", async () => {
		// An entry written before the ticket existed. There is nothing recorded to hand back, so the
		// stand-down leaves the label where it is rather than inventing the name to rejoin.
		const { runtime, ctx, renamed } = await seatCase({
			branch: [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true } }],
		});
		await runtime.reconcile(ctx);

		expect(await runtime.drop(ctx)).toEqual({ was: true });
		expect(renamed).toEqual([LEAD.label]);
	});
});
