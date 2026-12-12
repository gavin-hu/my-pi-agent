/**
 * The drain's machine: when it raises a turn, and what a turn is settled for.
 *
 * These are the three traps the four per-source reporters each had to carry, with one
 * owner instead of four, so
 * each case is the edge a per-source reporter could not see: a second source waking
 * in the same window, a settle that must follow the send, an aborted run that is not
 * a request to interrupt again.
 */

import { describe, expect, test } from "bun:test";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_NUDGE_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
	type PendingSettleEvent,
} from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { createFakePi, emit, type FakePi } from "../../../../test/helpers/fakes.ts";
import pending from "./index.ts";
import { askTurn, pendingBurst } from "../../../../test/helpers/pending.ts";

/** A source on the bus: what it owes, and what it was told was reported. */
interface FakeSource {
	owes(bursts: PendingBurst[]): void;
	settles: PendingSettleEvent[];
}

/** The extension mounted on a fake host, with a way to add sources to its bus. */
function mount(): { fake: FakePi; source(name: string): FakeSource } {
	const fake = createFakePi();
	pending(fake.pi);
	const source = (name: string): FakeSource => {
		let owed: PendingBurst[] = [];
		const settles: PendingSettleEvent[] = [];
		fake.pi.events.on(PENDING_COLLECT_CHANNEL, (event: PendingCollectEvent) => event.add(owed));
		fake.pi.events.on(PENDING_SETTLE_CHANNEL, (event: PendingSettleEvent) => {
			if (event.source === name) settles.push(event);
		});
		return {
			owes: (bursts) => {
				owed = bursts;
			},
			settles,
		};
	};
	return { fake, source };
}

/** A session start, which is where the nudge listener is armed. */
async function start(fake: FakePi): Promise<void> {
	await emit(fake.pi, "session_start", { type: "session_start", reason: "startup" }, {});
}

/** What the drain sent instead of returning a message. */
function raised(fake: FakePi): unknown[] {
	return fake.customMessages;
}

describe("the turn's one notice", () => {
	test("asks every source and answers with one message, not one per source", async () => {
		const { fake, source } = mount();
		source("job").owes([pendingBurst()]);
		source("watch").owes([pendingBurst({ source: "watch", headline: "1 watched line matched", at: 2 })]);

		const sent = await askTurn(fake.pi);

		expect(sent?.message?.customType).toBe(NOTICE_TYPE);
		expect(sent?.message?.content.split("\n")).toEqual([
			"[PENDING]",
			"- job: 1 background job finished — `job logs <id>`",
			"- watch: 1 watched line matched — `job logs <id>`",
		]);
		// One message, and nothing pushed beside it.
		expect(raised(fake)).toEqual([]);
	});

	test("nothing owed is nothing to inject", async () => {
		const { fake, source } = mount();
		source("job");
		expect(await askTurn(fake.pi)).toBeUndefined();
	});

	test("settles each source with its own ids, and only after the notice is built", async () => {
		const { fake, source } = mount();
		const job = source("job");
		job.owes([pendingBurst({ ids: ["j1", "j2"] })]);
		const watch = source("watch");
		watch.owes([pendingBurst({ source: "watch", ids: ["w3"], at: 2 })]);
		expect(job.settles).toEqual([]);

		await askTurn(fake.pi);

		expect(job.settles).toEqual([{ source: "job", ids: ["j1", "j2"], woke: false }]);
		expect(watch.settles).toEqual([{ source: "watch", ids: ["w3"], woke: false }]);
	});
});

describe("raising a turn", () => {
	test("a nudge sends the notice and asks for one turn", async () => {
		const { fake, source } = mount();
		await start(fake);
		const job = source("job");
		job.owes([pendingBurst({ wake: true })]);

		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});

		expect(raised(fake)).toHaveLength(1);
		expect(raised(fake)[0]).toMatchObject({ options: { triggerTurn: true } });
		expect(job.settles).toEqual([{ source: "job", ids: ["j1"], woke: true }]);
	});

	test("a second source waking in the same window raises no second turn", async () => {
		const { fake, source } = mount();
		await start(fake);
		source("job").owes([pendingBurst({ wake: true })]);
		source("session-bus").owes([pendingBurst({ source: "session-bus", wake: true, at: 2 })]);

		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});

		expect(raised(fake)).toHaveLength(1);
	});

	test("a nudge during a run waits for the settle, then raises once", async () => {
		const { fake, source } = mount();
		await start(fake);
		source("job").owes([pendingBurst({ wake: true })]);

		await emit(fake.pi, "agent_start", {}, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(raised(fake)).toEqual([]);

		await emit(fake.pi, "agent_settled", {}, {});
		expect(raised(fake)).toHaveLength(1);
	});

	test("an aborted settle leaves it owed, and the next settle raises it", async () => {
		const { fake, source } = mount();
		await start(fake);
		source("job").owes([pendingBurst({ wake: true })]);

		await emit(fake.pi, "agent_start", {}, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		await emit(fake.pi, "agent_settled", { aborted: true }, {});
		expect(raised(fake)).toEqual([]);

		await emit(fake.pi, "agent_settled", {}, {});
		expect(raised(fake)).toHaveLength(1);
	});

	test("a nudge nothing asked a turn for raises none, and settles nothing", async () => {
		const { fake, source } = mount();
		await start(fake);
		const job = source("job");
		job.owes([pendingBurst({ wake: false })]);

		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});

		expect(raised(fake)).toEqual([]);
		expect(job.settles).toEqual([]);
		// Still owed, so the next turn reports it as a count.
		const sent = await askTurn(fake.pi);
		expect(sent?.message?.content).toContain("job: 1 background job finished");
	});

	test("a send that throws settles nothing, so the retry reports it again", async () => {
		const { fake, source } = mount();
		await start(fake);
		const job = source("job");
		job.owes([pendingBurst({ wake: true })]);
		const send = fake.pi.sendMessage;
		fake.pi.sendMessage = () => {
			throw new Error("the host refused the message");
		};

		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(job.settles).toEqual([]);

		fake.pi.sendMessage = send;
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(raised(fake)).toHaveLength(1);
		expect(job.settles).toEqual([{ source: "job", ids: ["j1"], woke: true }]);
	});

	test("a new session forgets the window the last one opened", async () => {
		const { fake, source } = mount();
		await start(fake);
		source("job").owes([pendingBurst({ wake: true })]);
		await emit(fake.pi, "agent_start", {}, {});
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});
		expect(raised(fake)).toEqual([]);

		await start(fake);
		fake.pi.events.emit(PENDING_NUDGE_CHANNEL, {});

		expect(raised(fake)).toHaveLength(1);
	});
});
