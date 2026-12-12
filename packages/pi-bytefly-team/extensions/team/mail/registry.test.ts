/**
 * The registry: the two writes that put this process on the bus and take it off.
 *
 * The behaviour cases live here rather than in `runtime.test.ts`, which is at its line bar and may
 * not grow: what a register owes is the details block it was handed (#1098) and the row it answers
 * with, and what an unregister owes is that row plus every claim that went back with it.
 *
 * The one thing both halves share is the record's writer: a block is merged and measured before it is
 * written, and a removal drains the queue before it removes, so neither can be undone by a heartbeat
 * that was already in flight.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { MAX_DETAIL_CHARS } from "@gavin-hu/pi-bytefly/lib/record/session/details.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import {
	busToolSession as session,
	joinBusSession as joins,
} from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { createSessionBus } from "./runtime.ts";
import { createBusStore } from "./store.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("registering", () => {
	test("writes the details block it was handed, and answers the row it wrote", async () => {
		const dir = scratchDir(temps, "pi-register-");
		const tom = session(dir, "/repo/peer", "s2", "tom");
		await tom.bus.start(tom.ctx);

		const record = await tom.bus.register({ listen: false, details: { team: { name: "tom" } } });

		expect(record.label).toBe("tom");
		expect(record.details).toEqual({ team: { name: "tom" } });
		// The answer is the row, not a claim about one: the store is what a peer reads.
		expect((await createBusStore({ dir }).session("s2"))?.details).toEqual({ team: { name: "tom" } });
	});

	test("merges a later block by key, and a null gives a key up without leaving the bus", async () => {
		const dir = scratchDir(temps, "pi-register-");
		const tom = session(dir, "/repo/peer", "s2", "tom");
		await tom.bus.start(tom.ctx);
		await tom.bus.register({ listen: false, details: { team: { name: "tom" } } });

		// Two owners, one record: the second block cannot cost the first its fact.
		const merged = await tom.bus.register({ listen: false, details: { plan: { at: 7 } } });
		expect(merged.details).toEqual({ team: { name: "tom" }, plan: { at: 7 } });

		// `null` is the delete, and giving a fact up is not leaving the bus.
		const cleared = await tom.bus.register({ listen: false, details: { team: null } });
		expect(cleared.details).toEqual({ plan: { at: 7 } });
		expect((await tom.bus.status()).onBus).toBe(true);
	});

	test("refuses a block past the limit before anything is written, and joins nobody", async () => {
		const dir = scratchDir(temps, "pi-register-");
		const tom = session(dir, "/repo/peer", "s2", "tom");
		await tom.bus.start(tom.ctx);

		await expect(tom.bus.register({ details: { big: "x".repeat(MAX_DETAIL_CHARS + 1) } })).rejects.toThrow(
			/characters.*drop a key or shorten one/,
		);

		// Never half-applied: the block is refused before the merge, so the row carries no details and
		// the session is on no bus — the refresh `currentRecord` makes is the bus's own heartbeat, not
		// this write, and a caller that sent a bad block is not registered on its way to being told.
		expect((await tom.bus.status()).onBus).toBe(false);
		expect((await createBusStore({ dir }).session("s2"))?.details).toBeUndefined();
	});
});

describe("unregistering", () => {
	test("answers the row it removed, and the claims that went back with it", async () => {
		const dir = scratchDir(temps, "pi-register-");
		const tom = session(dir, "/repo/peer", "s2", "tom");
		await joins(tom);
		await tom.bus.claim(["src/a.ts"]);

		const left = await tom.bus.unregister();

		expect(left.removed).toBe(true);
		expect(left.released).toEqual(["src/a.ts"]);
		if (!left.removed) return;
		expect(left.record.label).toBe("tom");
		expect(await createBusStore({ dir }).session("s2")).toBeUndefined();
	});

	test("answers a session that was on no bus, rather than reading it as a failure", async () => {
		const dir = scratchDir(temps, "pi-register-");
		const tom = session(dir, "/repo/peer", "s2", "tom");
		await tom.bus.start(tom.ctx);

		expect(await tom.bus.unregister()).toEqual({ removed: false, released: [] });
	});

	test("a heartbeat that fires after it writes no row back", async () => {
		const dir = scratchDir(temps, "pi-register-");
		const ticks: Array<() => void> = [];
		const bus = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo/peer", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 10,
			watchMs: 0,
			interval: (_ms, callback) => {
				ticks.push(callback);
				return () => {};
			},
		});
		const { ctx } = fakeCtx({ cwd: "/repo/peer", sessionId: "s2", sessionName: "tom" });
		await bus.start(ctx);
		await bus.register({ listen: false });
		await bus.unregister();

		// The tick the closed writer left behind: a removal must survive it, or a peer reads a row
		// nobody beats for the whole session TTL.
		for (const tick of ticks) await (tick() as unknown as Promise<void>);
		await bus.stop();

		expect(await createBusStore({ dir }).session("s2")).toBeUndefined();
	});
});
