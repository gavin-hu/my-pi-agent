/**
 * The park's escalation doors: a missing code writes nothing, a present one marks the park and
 * appends one ledger entry, and the pool's shelf or a worker's lead-board park takes no code.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readEscalations } from "@gavin-hu/pi-bytefly/lib/record/board/escalation.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { boardHarness, boardTool } from "../../../../../test/helpers/board.ts";
import { boardResultText } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 50_000;
const CODES = "authority, judgment, context, risk";
const CORE: Actor = { id: "s-core", label: "billing-core" };
const SEAT: Actor = { id: "s-seat", label: "billing-seat", seat: "held" };

describe("the card park door", () => {
	test("refuses a person-pen park without a code, writing no card and no ledger entry", async () => {
		const { board, call, callCard } = boardTool({ now: NOW, track: temps.track, authority: "person" });
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const store = await board.runtime.store(board.ctx.cwd);

		const refused = await callCard({ action: "park", id: "1", why: "waiting on legal" });
		expect(refused.details.error).toBeDefined();
		expect(boardResultText(refused)).toContain(CODES);
		expect((await store.read("1"))?.lane).toBe("plan");
		expect((await store.read("1"))?.waiting).toBeUndefined();
		expect(await readEscalations(store.dir)).toEqual([]);

		const unknown = await callCard({ action: "park", id: "1", why: "waiting on legal", reason: "nope" });
		expect(unknown.details.error).toContain(CODES);
		expect(await readEscalations(store.dir)).toEqual([]);
	});

	test("records the mark and one ledger entry when the park carries a code", async () => {
		const { board, call, callCard } = boardTool({ now: NOW, track: temps.track, authority: "person" });
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const store = await board.runtime.store(board.ctx.cwd);
		const parked = await callCard({
			action: "park",
			id: "1",
			why: "waiting on legal",
			reason: "judgment",
		});
		expect(parked.details.error).toBeUndefined();
		expect(parked.details.card?.lane).toBe("blocked");
		expect(parked.details.card?.waiting).toMatchObject({
			why: "waiting on legal",
			escalation: { trigger: "park", reason: "judgment" },
		});
		const ledger = await readEscalations(store.dir);
		expect(ledger).toHaveLength(1);
		expect(ledger[0]).toMatchObject({
			trigger: "park",
			reason: "judgment",
			why: "waiting on legal",
			by: parked.details.me.label,
			at: NOW,
			card: "1",
		});
	});

	test("a pool shelf takes no reason code", async () => {
		const { board, call, callCard } = boardTool({ now: NOW, track: temps.track, authority: "person" });
		await call({ action: "add", title: "One" });
		const store = await board.runtime.store(board.ctx.cwd);
		const refused = await callCard({ action: "park", id: "1", why: "later", reason: "risk" });
		expect(refused.details.error).toContain("no `reason`");
		expect((await store.read("1"))?.waiting).toBeUndefined();
		const plain = await callCard({ action: "park", id: "1", why: "later" });
		expect(plain.details.error).toBeUndefined();
		expect((await store.read("1"))?.waiting).toMatchObject({ why: "later" });
		expect(await readEscalations(store.dir)).toEqual([]);
	});

	test("the seat's park on a lead board records a decision, not a worker's park", async () => {
		const board = boardHarness({ now: NOW, track: temps.track, authority: "lead" });
		const store = await board.runtime.store(board.cwd);
		await store.create({ title: "One", paths: [] }, CORE, NOW);
		await store.mutate("1", { kind: "claim" }, CORE, NOW);

		const missing = await store.mutate("1", { kind: "move", lane: "blocked", why: "the schema moved" }, SEAT, NOW);
		expect(missing.ok).toBe(false);
		if (!missing.ok) expect(missing.error).toContain(CODES);
		expect((await store.read("1"))?.waiting).toBeUndefined();
		expect(await readEscalations(store.dir)).toEqual([]);

		const worker = await store.mutate("1", { kind: "move", lane: "blocked", why: "the schema moved" }, CORE, NOW);
		expect(worker.ok).toBe(true);
		if (worker.ok) expect(worker.card.waiting?.escalation).toBeUndefined();
		expect(await readEscalations(store.dir)).toEqual([]);
	});

	test("the seat's refusal records the decision code in the ledger", async () => {
		const board = boardHarness({ now: NOW, track: temps.track, authority: "lead" });
		const store = await board.runtime.store(board.cwd);
		await store.create({ title: "One", paths: [] }, CORE, NOW);
		await store.mutate("1", { kind: "claim" }, CORE, NOW);
		const stopped = await store.mutate(
			"1",
			{ kind: "move", lane: "blocked", why: "the schema moved", reason: "authority" },
			SEAT,
			NOW,
		);
		expect(stopped.ok).toBe(true);
		if (stopped.ok) {
			expect(stopped.card.waiting?.escalation).toEqual({ trigger: "decision", reason: "authority" });
		}
		expect(await readEscalations(store.dir)).toMatchObject([
			{ trigger: "decision", reason: "authority", why: "the schema moved", card: "1", by: SEAT.label },
		]);
	});

	test("a person's brake refuses a code and records no escalation", async () => {
		const board = boardHarness({ now: NOW, track: temps.track });
		const store = await board.runtime.store(board.cwd);
		await store.create({ title: "One", paths: [] }, CORE, NOW);
		await store.mutate("1", { kind: "claim" }, CORE, NOW);
		const withCode = await store.mutate(
			"1",
			{ kind: "move", lane: "blocked", why: "legal", reason: "risk" },
			personActor(),
			NOW,
		);
		expect(withCode.ok).toBe(false);
		if (!withCode.ok) expect(withCode.error).toContain("brake");
		const brake = await store.mutate("1", { kind: "move", lane: "blocked", why: "legal" }, personActor(), NOW);
		expect(brake.ok).toBe(true);
		if (brake.ok) {
			expect(brake.card.waiting?.person).toBe(true);
			expect(brake.card.waiting?.escalation).toBeUndefined();
		}
		expect(await readEscalations(store.dir)).toEqual([]);
	});
});
