/**
 * Lead mode's other half: the name.
 *
 * A sign is decided by a name, so the seat without the lead's is a lead that cannot sign. These cases
 * are about the pair moving together: the name is asked for before the lease, a refused name takes no
 * lease and leaves no mode, and a lease that could not be taken gives the lead's word back.
 *
 * What is deliberately *not* here any more is the branch's ticket (#1099): a name lives on the
 * session's record, so standing down asks for a fresh one rather than restoring a stored one, and a
 * resume replays a mode rather than a word.
 *
 * Its own suite rather than cases in `runtime.test.ts`: that file sits at the bar, and a suite past
 * the bar is split, never grown.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LeaveFacts } from "../../lib/workflow/leave.ts";
import { shortId } from "../../lib/session/who.ts";
import { namedRows } from "../../lib/team/teammate.ts";
import { readSeat, type SeatHolder, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { namedRow } from "../../test/helpers/team-names.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { createLeadRuntime, type LeadDeps } from "./runtime.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-name-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
const LEAD: SeatHolder = { id: "s-gavin" };
/** The session that takes the seat, and the id its record is filed under. */
const TOM: SeatHolder = { id: "s-tom" };
/** The project's lead, which is the name the seat writes as. */
const LEAD_WORD = "gavin";

let cases = 0;

/**
 * A board of this case's own, a project whose lead is `gavin`, and a session called `tom`.
 *
 * `seat` puts the lease in tom's hands before the case starts, which is the state a reconcile or a
 * stand-down is asked about; `refuse` is the one name the bus will not take. `named` is what the
 * session's record is read as wearing, which is what a stand-down compares the lead's word against.
 */
async function seatCase(
	options: { refuse?: string; seat?: boolean; leave?: LeaveFacts; named?: string } = {},
): Promise<{
	runtime: ReturnType<typeof createLeadRuntime>;
	ctx: ReturnType<typeof fakeCtx>["ctx"];
	entries: ReturnType<typeof createFakePi>["entries"];
	renamed: Array<string | undefined>;
	dir: string;
}> {
	const n = cases++;
	const dir = join(ROOT, `board-${n}`);
	const lockDir = join(ROOT, `presence-${n}`);
	const renamed: Array<string | undefined> = [];
	if (options.seat !== false) await takeSeat({ dir, lockDir, now: NOW, holder: TOM });
	const deps: LeadDeps = {
		board: async () => ({ dir, lockDir, lead: LEAD_WORD }),
		holder: async () => TOM,
		// The roster as this fixture's bus would answer it: the record's word for each session, read after
		// every name the case took — which is what a resolution at print sees.
		rows: async () =>
			namedRows([
				namedRow(LEAD.id, LEAD_WORD, NOW, 0),
				namedRow(TOM.id, renamed.at(-1) ?? options.named ?? shortId(TOM.id), NOW, 0),
			]),
		name: async (_ctx, to) => {
			if (to !== undefined && to === options.refuse) return { refused: `${to} is held by a live session` };
			renamed.push(to);
			return {};
		},
		// The team is a seam with no wire: the membership `/lead` joins and leaves is `seat.test.ts`'s,
		// driven through the factory. Here the name is the subject, so the join has nothing to do and the
		// leave answers the one fact the stand-down carries.
		join: async () => undefined,
		leave: async () => options.leave ?? { kind: "absent" },
		notify: async () => undefined,
		now: () => NOW,
	};
	const fake = createFakePi();
	const made = fakeCtx({ mode: "tui", hasUI: true, branch: [] });
	return { runtime: createLeadRuntime(fake.pi, deps), ctx: made.ctx, entries: fake.entries, renamed, dir };
}

describe("lead runtime — the name", () => {
	test("takes the lead's name before the lease, and the branch records the mode alone", async () => {
		const { runtime, ctx, entries, renamed } = await seatCase({ seat: false });

		const { text: line } = await runtime.acquire(ctx);

		// The name was taken before the lease, so the word is read after the write: the line a reader gets is
		// the name this session now holds, not the tail it wore before the take.
		expect(line).toContain("seat: gavin · lease 30m");
		expect(runtime.isEnabled()).toBe(true);
		expect(renamed).toEqual([LEAD_WORD]);
		// No ticket: the record carries the name, so there is nothing for the branch to remember.
		expect(entries.at(-1)?.data).toEqual({ enabled: true, removed: [] });
	});

	test("a name the bus refuses is no seat, and takes no lease", async () => {
		const { runtime, ctx, renamed, dir } = await seatCase({ seat: false, refuse: LEAD_WORD });

		const { text: line } = await runtime.acquire(ctx);

		expect(line).toContain("not taken — gavin is held by a live session");
		expect(runtime.isEnabled()).toBe(false);
		expect(renamed).toEqual([]);
		expect((await readSeat(dir)).kind).toBe("none");
	});

	test("a lease that could not be taken gives the lead's word back to the role", async () => {
		// The name landed and the lease did not, so the record wears a name its session cannot sign under:
		// the bare take asks for one of this session's own, and the mode stands down either way.
		const taken = await seatCase({ seat: false });
		// A second holder takes the lease between the name and the write, which is the race the take loses.
		await takeSeat({ dir: taken.dir, lockDir: join(ROOT, `presence-taken-${cases}`), now: NOW, holder: LEAD });

		const { text: line } = await taken.runtime.acquire(taken.ctx);

		expect(line).toContain("gavin holds it");
		// A seat already somebody else's, so the lease would have had to be stolen.
		expect(taken.renamed).toEqual([LEAD_WORD, undefined]);
	});

	test("the way out leaves the name to the leave, so the seat goes down without a second rename", async () => {
		const going = await seatCase({ named: LEAD_WORD });
		await going.runtime.reconcile(going.ctx);
		expect(going.runtime.isEnabled()).toBe(true);
		expect(going.renamed).toEqual([LEAD_WORD]);

		// This session was already on the team, so the roster is not the mode's to restore.
		expect(await going.runtime.drop(going.ctx)).toEqual({ was: true });
		// The leave removes the row, so there is nothing to give back afterwards.
		expect(going.renamed).toEqual([LEAD_WORD]);
		expect(going.runtime.isEnabled()).toBe(false);
	});

	test("a reconcile that stands down gives the lead's word up only while the record still wears it", async () => {
		const mine = await seatCase({ seat: false, named: LEAD_WORD });
		await mine.runtime.reconcile(mine.ctx);
		expect(mine.renamed).toEqual([undefined]);

		const someoneElse = await seatCase({ seat: false, named: "tom" });
		await someoneElse.runtime.reconcile(someoneElse.ctx);
		// Nothing to give up: the record already wears this session's own word, and a register every turn
		// is a file a sync client fights over.
		expect(someoneElse.renamed).toEqual([]);
	});

	test("a reconcile while seated re-asserts the lead's name, whatever the record says", async () => {
		const { runtime, ctx, renamed } = await seatCase({ named: "tom" });
		await runtime.reconcile(ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(renamed).toEqual([LEAD_WORD]);
	});
});
