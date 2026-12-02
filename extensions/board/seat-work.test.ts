/**
 * The seat's work grant at its two doors: the `seat` verb's answers, and the mode's tool set.
 *
 * The pure rule is `lib/workflow/seat-work.test.ts`'s; this suite is the call a model makes and the
 * consequence a session feels — the grant written, a card claimed and opened, the withdrawal that
 * parks it, and the narrowing that comes back with the grant gone. The branch entry a call leaves is
 * the runtime's to write, so every seating call here is followed by the reconcile the extension runs
 * on the same turn (`extensions/board/index.ts`'s event seam).
 */

import { afterAll, describe, expect, test } from "bun:test";
import { LEAD_MODE_ENTRY_TYPE, lastModeState } from "../../lib/host/mode-state.ts";
import { readSeat, takeSeat, setWorkSeat, type SeatLease, seatHolderOf } from "../../lib/workflow/seat-lease.ts";
import { namedRows } from "../../lib/team/teammate.ts";
import { boardTools, LINES, seed, tempTracker, writePlan, NOW } from "../../test/helpers/board-tools.ts";
import { createLeadRuntime, type LeadRuntime } from "./runtime.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** The tools a worker has, which is what a working seat is judged by keeping. */
const ACTIVE = ["read", "edit", "write", "bash", "git", "board", "card", "session", "plan", "subagent"];

/**
 * A board with both tools registered, and the runtime the extension would wire over it.
 *
 * `seat` is the verb plus the reconcile: the record is the lease's, and the standing every gate reads
 * is the branch entry the mode writes from it — so a case that skips the second half would be asking
 * the gates about a seat nobody had announced.
 */
function tools() {
	const harness = boardTools({ track: temps.track, active: ACTIVE });
	/** Whether this session holds an `execute` card: the one fact the envelope reads (#1133). */
	const facts = { working: false };
	const runtime: LeadRuntime = createLeadRuntime(harness.fake.pi, {
		board: async (cwd) => {
			const store = await harness.runtime.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir() };
		},
		holder: async (ctx) => seatHolderOf(await harness.runtime.who(ctx as never, ctx.cwd)),
		rows: async (ctx) => namedRows((await harness.runtime.roster(ctx.cwd)) ?? []),
		join: async () => undefined,
		leave: async () => ({ kind: "absent" }),
		notify: async () => "no bus in this fixture",
		onTeam: async () => true,
		working: async () => facts.working,
		now: () => NOW,
	});
	/**
	 * The branch entry the host writes, which this fixture keeps beside the branch rather than in it.
	 *
	 * `pi.appendEntry` lands on the host's entries and `getBranch()` answers the branch the case was
	 * handed; a real session reads one stream. A case that asks the gates what a call left says so here.
	 */
	let pushed = 0;
	const sync = () => {
		const lead = harness.fake.entries.filter((entry) => entry.customType === LEAD_MODE_ENTRY_TYPE);
		harness.ctx.sessionManager.getBranch().push(...lead.slice(pushed));
		pushed = lead.length;
	};
	const seat = async (verb: string, extra: Record<string, unknown> = {}) => {
		const answer = await harness.call({ action: "seat", verb, ...extra });
		await runtime.reconcile(harness.ctx);
		sync();
		return answer;
	};
	return { harness, runtime, seat, sync, facts };
}

/** The lease a harness's board holds, as the record carries it. */
async function leaseOf(harness: ReturnType<typeof tools>["harness"]): Promise<SeatLease | undefined> {
	const store = await harness.runtime.store(harness.ctx.cwd);
	const read = await readSeat(store.dir);
	return read.kind === "lease" ? read.lease : undefined;
}

/** A pool card, added the way a model adds one, and the id its details answer with. */
async function addedCard(harness: ReturnType<typeof tools>["harness"]): Promise<string> {
	const added = await harness.call({ action: "add", title: "Work grant holds one card", paths: ["src/x"] });
	return added.details.card?.id ?? "";
}

describe("board seat work", () => {
	test("takes a free seat with the grant, and the claim it allows lands like a peer's", async () => {
		const { harness, seat } = tools();
		const id = await addedCard(harness);
		const granted = await seat("work");
		expect(granted.content[0].text).toContain("seat: `work` granted");
		expect((await leaseOf(harness))?.work).toBe(true);
		expect(lastModeState(harness.ctx.sessionManager.getBranch())).toMatchObject({ mode: "lead", work: true });

		const claimed = await harness.callCard({ action: "take", id });
		expect(claimed.isError).toBeUndefined();
		expect(claimed.details.card?.lane).toBe("plan");
		expect(claimed.details.card?.owner?.id).toBe(harness.ctx.sessionManager.getSessionId());
	});

	test("refuses a claim on a held seat in the door's own words", async () => {
		const { harness, seat } = tools();
		const id = await addedCard(harness);
		await seat("take");
		const refused = await harness.callCard({ action: "take", id });
		expect(refused.isError).toBe(true);
		expect(refused.content[0].text).toContain(
			"Lead mode holds the seat: `/lead drop` gives it back before taking a card.",
		);
		expect((await leaseOf(harness))?.work).toBeUndefined();
	});

	test("parks the card in execute when the grant is withdrawn, and says where it went", async () => {
		const { harness, seat } = tools();
		await seat("work");
		const id = await addedCard(harness);
		await seed(harness, id, "execute");
		const withdrawn = await seat("unwork");
		expect(withdrawn.content[0].text).toContain("`work` withdrawn");
		expect(withdrawn.content[0].text).toContain(`#${id} parked on the decision`);
		const store = await harness.runtime.store(harness.ctx.cwd);
		const card = await store.read(id);
		expect(card?.lane).toBe("blocked");
		expect(card?.blocked).toEqual({
			kind: "decision",
			note: "the seat's `work` grant was withdrawn — `board seat work` gives it back",
		});
	});

	test("a repeat is an answer rather than a write, and the verb needs the seat", async () => {
		const { harness, seat } = tools();
		const off = await harness.call({ action: "seat", verb: "unwork" });
		expect(off.isError).toBe(true);
		expect(off.content[0].text).toContain("there is no seat on this board");
		await seat("work");
		const again = await harness.call({ action: "seat", verb: "work" });
		expect(again.content[0].text).toContain("already granted");
	});

	test("takes a live holder's seat only when asked, and the refusal names the call that does", async () => {
		const { harness, seat } = tools();
		const store = await harness.runtime.store(harness.ctx.cwd);
		const taken = await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-other" } });
		expect(taken.ok).toBe(true);
		const refused = await harness.call({ action: "seat", verb: "work" });
		expect(refused.isError).toBe(true);
		expect(refused.content[0].text).toContain("`board seat work steal: true` takes it over");
		const granted = await seat("work", { steal: true });
		expect(granted.isError).toBeUndefined();
		expect((await leaseOf(harness))?.holder.id).toBe(harness.ctx.sessionManager.getSessionId());
		expect((await leaseOf(harness))?.work).toBe(true);
	});

	test("names the grant's door when a session working an execute card reaches for the seat", async () => {
		const { harness, seat } = tools();
		const id = await addedCard(harness);
		await seed(harness, id, "execute");
		// A plain take strands the card, so it is refused — and the door it names is the verb below.
		const refused = await harness.call({ action: "seat", verb: "take" });
		expect(refused.isError).toBe(true);
		expect(refused.content[0].text).toContain("`board seat work` holds the seat and that card");
		const granted = await seat("work");
		expect(granted.isError).toBeUndefined();
		expect((await leaseOf(harness))?.work).toBe(true);
	});
});

describe("the grant's tool set", () => {
	test("narrows a member with no card, and widens on a card rather than on a grant", async () => {
		const { harness, runtime, seat, sync, facts } = tools();
		await seat("take");
		// The coordination seat: the shell is hidden and the call is refused by name.
		expect(harness.fake.pi.getActiveTools()).not.toContain("bash");
		expect(await runtime.refusal("bash", { command: "ls" })).toContain("Lead mode holds the seat");

		// The grant is a lease fact and no longer widens anything (#1133): the tools follow the card.
		const store = await harness.runtime.store(harness.ctx.cwd);
		const holder = { id: "s-lead" };
		await setWorkSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder, work: true });
		await runtime.reconcile(harness.ctx);
		sync();
		expect(harness.fake.pi.getActiveTools()).not.toContain("bash");

		// A card in `execute` is the permission: the same lease, and now a peer's tools.
		facts.working = true;
		await runtime.reconcile(harness.ctx);
		sync();
		expect(harness.fake.pi.getActiveTools()).toContain("bash");
		expect(harness.fake.pi.getActiveTools()).toContain("edit");

		// The card leaves, and the tools go with it.
		facts.working = false;
		await runtime.reconcile(harness.ctx);
		sync();
		expect(harness.fake.pi.getActiveTools()).not.toContain("bash");
	});

	test("a resumed branch's grant widens nothing, because the envelope reads the cards", async () => {
		const { harness, runtime } = tools();
		const store = await harness.runtime.store(harness.ctx.cwd);
		const taken = await takeSeat({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: NOW,
			holder: { id: "s-lead" },
			work: true,
		});
		expect(taken.ok).toBe(true);
		harness.ctx.sessionManager.getBranch().push({
			type: "custom",
			customType: LEAD_MODE_ENTRY_TYPE,
			data: { enabled: true, removed: [], work: true },
		});
		await runtime.reconcile(harness.ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(harness.fake.pi.getActiveTools()).not.toContain("edit");
	});
});

describe("the plan lane's own case", () => {
	test("a card parked from `plan` keeps its contract, because the seat may not write either", async () => {
		const { harness, seat } = tools();
		await seat("work");
		const id = await addedCard(harness);
		await harness.callCard({ action: "take", id });
		await harness.callCard({ action: "contract", id, path: await writePlan(harness), ...LINES });
		await seat("unwork");
		const store = await harness.runtime.store(harness.ctx.cwd);
		const card = await store.read(id);
		expect(card?.lane).toBe("blocked");
		expect(card?.contract?.goal).toBe(LINES.goal);
	});
});
