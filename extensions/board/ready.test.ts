/**
 * The contract's own message: the one a peer sends the lead when its wording becomes approvable.
 *
 * The first gate is the lead's, so this is the only message in the round that travels towards a
 * signature. What these cases pin is the moment it is owed — a write that changed something and
 * left a whole, unsigned contract — and the states it must stay quiet in: a repeated call, a
 * contract already signed, a board that names no lead, and a lead neither a record nor a seat
 * answers. A failed send is a line on the result and never the write, which is the same rule a
 * sign's message keeps.
 *
 * It is its own suite because `tools.test.ts` is named at its height in
 * `test/suite-sizes.test.ts`, and a named suite may not gain a line.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { takeSeat } from "../../lib/workflow/seat-lease.ts";
import { resultText } from "../../test/helpers/fixtures/board.ts";
import {
	bench,
	flushFixture,
	LEAD,
	LEAD_ID,
	NOW,
	onBus,
	type Sent,
	signBus,
	signPlan,
	type Session,
} from "../../test/helpers/board-signs.ts";

afterAll(flushFixture);

/** The three lines a half-written contract holds, so one call can complete it. */
const HALF = { goal: "g", acceptance: "a", scopeOut: "s" };

/** The fourth line, which is the one that makes a contract whole. */
const VERIFY = "bun run check";

/**
 * The bus's word for a session, which is what a lease records — `my-pi-agent-51d173` — and a team
 * name is not.
 */
const ADDRESS = "my-pi-agent-51d173";

/**
 * The lead on the bus, under the id the fixture gives it.
 *
 * A notice reports the address of the record it sent to, so a lead a case means to reach holds one:
 * the team's name is not one the bus resolves.
 */
async function busLead(who: { lead: Session }): Promise<void> {
	await onBus(who.lead, { id: LEAD_ID, label: LEAD });
}

/**
 * A claimed card whose contract states three lines, and the plan it names.
 *
 * Nothing is approvable yet, which is the state each case starts from: the write that adds
 * `verify` is the transition under test, and starting from `claimedWithContract` would spend it
 * inside the fixture.
 */
async function halfContract(who: { peer: Session }): Promise<string> {
	const plan = await signPlan(who.peer);
	await who.peer.call({ action: "add", title: "One" });
	await who.peer.callCard({ action: "take", id: "1" });
	const written = await who.peer.callCard({ action: "contract", id: "1", path: plan, ...HALF });
	expect(written.isError).toBeFalsy();
	return plan;
}

describe("a contract that became approvable", () => {
	test("tells the lead, naming the card and both doors a sign has", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent, delivered: LEAD }) });
		// The record path: the lead is on the bus, so its own record is what the notice is addressed to.
		await busLead(who);
		const plan = await halfContract(who);
		// Three lines are not a contract the lead can sign, so nothing has been said yet.
		expect(sent).toHaveLength(0);

		const done = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(done.isError).toBeFalsy();
		expect(sent).toHaveLength(1);
		expect(sent[0]?.kind).toBe("event");
		// The record's id is what the bus is addressed with; the name is what the sentence calls it.
		expect(sent[0]?.to).toBe(LEAD_ID);
		expect(sent[0]?.text).toContain('Contract ready: #1 "One"');
		expect(sent[0]?.text).toContain(`the lead (${LEAD}) approves`);
		expect(sent[0]?.text).toContain("`/board sign 1`");
		expect(resultText(done)).toContain(`told ${LEAD}`);
		// The transcript block reads the same clause without the body's continuation indent.
		expect(done.details.told).toBe(`told ${LEAD}`);
	});

	test("says nothing for a write that changed nothing", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent, delivered: LEAD }) });
		await busLead(who);
		const plan = await halfContract(who);
		await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(sent).toHaveLength(1);

		// The same four lines again: the store writes nothing, so the lead is not asked twice.
		const again = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(again.isError).toBeFalsy();
		expect(sent).toHaveLength(1);
		expect(again.details.told).toBeUndefined();
	});

	test("asks again when a changed line drops the presentation it held", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent, delivered: LEAD }) });
		await busLead(who);
		const plan = await halfContract(who);
		await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		await who.lead.callCard({ action: "present", id: "1" });
		expect((await who.peer.callCard({ action: "show", id: "1" })).details.card?.contract?.request).toBeDefined();
		sent.length = 0;

		// The wording moved, so the sign names a contract that no longer exists: the lead is asked
		// again rather than left holding an approval for the old lines.
		const changed = await who.peer.callCard({ action: "contract", id: "1", path: plan, goal: "g2" });
		expect(changed.isError).toBeFalsy();
		// One drop rule: the changed line takes the presentation with the signature it was waiting for,
		// so the card is back to owing an ask rather than holding one for wording that is gone.
		expect(changed.details.card?.contract?.request).toBeUndefined();
		expect(sent).toHaveLength(1);
		expect(sent[0]?.text).toContain("Contract ready");
	});

	test("says nothing on a board that names no lead", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent }) }, { lead: "" });
		const plan = await halfContract(who);
		const done = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(done.isError).toBeFalsy();
		// Nothing can sign it as a session, so there is no gate to announce: the person's door is
		// the only one, and the card's own state is what says it is open.
		expect(sent).toHaveLength(0);
		expect(done.details.told).toBeUndefined();
	});

	test("a send that fails is a line on the result, never the write", async () => {
		const who = bench({ notify: signBus({ fail: "the session bus is not loaded" }) });
		await busLead(who);
		const plan = await halfContract(who);
		const done = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(done.isError).toBeFalsy();
		// The contract is on the card, which is the durable half; the message is the wake-up.
		expect(done.details.card?.contract?.verify).toBe(VERIFY);
		expect(resultText(done)).toContain("was not told (the session bus is not loaded)");
		expect(done.details.told).toContain("was not told");
	});

	test("reaches the lead by its live record, and says when it is not listening", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent, delivered: LEAD }) });
		// The lead renamed itself: the record holds the label, so the id it answers by now is what
		// the message must be addressed with. Its watch is off, which the result has to say.
		await onBus(who.lead, { id: "s-new", label: LEAD, watching: { armed: false, wake: false } });
		const plan = await halfContract(who);
		const done = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(sent[0]?.to).toBe("s-new");
		expect(resultText(done)).toContain("not listening: it reads this at its next turn");
	});

	test("reaches the lead through the seat when no record answers its name", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent, delivered: ADDRESS }) });
		// The name answers no record here, so the lease is the one record left that names a session to
		// send to — and its holder is the address the bus resolves where the name is not.
		const store = await who.peer.board.runtime.store(who.peer.board.ctx.cwd);
		const held = await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { label: ADDRESS } });
		expect(held.ok).toBe(true);
		const plan = await halfContract(who);

		const done = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(sent[0]?.to).toBe(ADDRESS);
		expect(resultText(done)).toContain(`told ${ADDRESS}`);
		expect(done.details.told).toBe(`told ${ADDRESS}`);
	});

	test("says nobody could be told when neither a record nor a seat names the lead", async () => {
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent, delivered: LEAD }) });
		const plan = await halfContract(who);

		const done = await who.peer.callCard({ action: "contract", id: "1", path: plan, verify: VERIFY });
		expect(done.isError).toBeFalsy();
		// Never the bare name: the bus refuses one as an address, so the board says what it knows and
		// the contract it came after is the durable half either way.
		expect(sent).toHaveLength(0);
		const clause = "was not told (no live session answers to that name, and no session holds the seat)";
		expect(resultText(done)).toContain(clause);
		expect(done.details.told).toContain(clause);
		expect(done.details.card?.contract?.verify).toBe(VERIFY);
	});
});
