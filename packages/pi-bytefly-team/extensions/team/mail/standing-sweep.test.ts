/**
 * The sweep that needs no member.
 *
 * A repo whose team stopped has no heartbeat to spend the mail ages, so the only walk that can end a
 * dead inbox's mail is the one a pane runs when it prunes — and `team status` is that door. Three
 * cases hold it: the hour's grace either side, a live peer's inbox left alone beside an inbox no record
 * holds, and the window — one walk a minute per store, read from the files rather than waited for.
 *
 * The bus here is a reader: it starts, never joins, and calls `status`. Nothing beats, which is the
 * whole point — a case that joined would be proving the heartbeat's half.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { busMessage, busStoreFixture, sessionRecord, untoldOf } from "../../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { createSessionBus } from "./runtime.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A pane on the bus that never joined: the reader every case here is. */
async function reader(dir: string, clock: { now: number }) {
	const bus = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => clock.now,
		heartbeatMs: 0,
		watchMs: 0,
		sessionTtlMs: 500,
		messageTtlMs: 24 * HOUR,
		unheldTtlMs: HOUR,
		alive: () => true,
		startTokenFn: () => "started-here",
	});
	await bus.start(
		fakeCtx({ cwd: "/repo", sessionId: "r1", sessionName: "reader", mode: "tui", hasUI: true }).ctx as ExtensionContext,
	);
	return bus;
}

describe("the standing sweep", () => {
	test("ends an unheld note past its grace and keeps the mail inside it", async () => {
		const { dir, store } = busStoreFixture(temps);
		const clock = { now: 1_000_000 };
		const bus = await reader(dir, clock);
		// A peer that stopped beating, and mail it never read: a note and a debt, both inside the message TTL.
		await store.writeSession(sessionRecord("p1", clock.now - 10_000));
		await store.writeMessage("p1", busMessage("1-note", "p1", clock.now));
		await store.writeMessage("p1", { ...busMessage("2-ask", "p1", clock.now), kind: "ask" });

		// The first read is the death: the record is past the bus's TTL, so the record prune takes the row
		// and writes the moment the grace runs from — and inside the grace nothing ends.
		await bus.status();
		expect(await untoldOf(dir, "p1")).toBe(2);
		clock.now += 59 * MINUTE;
		await bus.status();
		expect(await untoldOf(dir, "p1")).toBe(2);

		// A minute past it the note goes and the ask stays: a debt waits for the age a message gets.
		clock.now += 2 * MINUTE;
		await bus.status();
		expect(await untoldOf(dir, "p1")).toBe(1);
		// The ask is what is left: the marker stays beside it, since it is the inbox's lifetime, not a file's.
		expect((await store.peek("p1", { limit: 10 })).mail.map((message) => message.id)).toEqual(["2-ask"]);
		await bus.stop();
	});

	test("leaves the inbox a live record holds and ends the one no record holds", async () => {
		const { dir, store } = busStoreFixture(temps);
		const clock = { now: 1_000_000 };
		const bus = await reader(dir, clock);
		// Nothing is beating, so liveness is the record: a fresh row still holds its inbox, and an id with
		// no row at all holds nothing, which is the only thing that makes mail nobody's.
		await store.writeSession(sessionRecord("alive", clock.now));
		await store.writeMessage("alive", busMessage("3-old", "alive", clock.now - 25 * HOUR));
		await store.writeMessage("dead", busMessage("4-old", "dead", clock.now - 25 * HOUR));

		await bus.status();
		// The fresh record's mail is past the message TTL and still its own to end; the stranger's is not.
		expect(await untoldOf(dir, "alive")).toBe(1);
		expect(await readdir(join(dir, "mail"))).toEqual([storedName("alive")]);
		await bus.stop();
	});

	test("walks once a minute per store, read from the files rather than waited for", async () => {
		const { dir, store } = busStoreFixture(temps);
		const clock = { now: 1_000_000 };
		const bus = await reader(dir, clock);
		// The pane's own first walk, which leaves nothing to do.
		await bus.status();
		// Mail nobody holds, already past its TTL, written after that walk: a second walk would end it now.
		await store.writeMessage("gone", busMessage("5-old", "gone", clock.now - 25 * HOUR));
		clock.now += 1_000;
		await bus.status();
		expect(await readdir(join(dir, "mail"))).toEqual([storedName("gone")]);

		// Past the window, the same door ends it: one walk a minute is the cost rule, and this is the file
		// that says the second read was not a second walk.
		clock.now += MINUTE;
		await bus.status();
		expect(await readdir(join(dir, "mail"))).toEqual([]);
		await bus.stop();
	});
});
