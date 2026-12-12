/**
 * A `/new` on a running bus: the row it keeps, the beat that keeps the row, and the mail.
 *
 * `own-record.test.ts` pins which row a start serves; this suite pins what happens after it — the
 * half a row on disk cannot answer by itself. A served row is only worth keeping while the process
 * goes on beating it: with no beat its `lastSeen` is the stamp the shutdown left, so a peer's prune
 * takes the row and its claims once the TTL passes, and the session that reset stops holding its own
 * card. The mail is the same fact seen from the other side: a message lands in the inbox of the id
 * the previous transcript had, and the only way the next transcript can read it is to serve that id.
 *
 * The extension is loaded for real — `session_start` and `session_shutdown` are emitted at it — so
 * these cases fail if the host's event stops reaching `start`/`stop`: a `/new` shutdown would remove
 * the row, and the successor would mint one. The bus is built on the fake host rather than on an
 * empty double, which is what lets a case watch the label channel the footer itself reads.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { SESSION_TTL_MS } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { busMessage, landMessage } from "../../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { createFakePi, emit } from "../../../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { registerMail as sessionBus } from "./register.ts";
import { createSessionBus } from "./runtime.ts";
import { type BusStore, createBusStore } from "./store.ts";
import type { SessionBusOptions } from "./api.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** This process, as the bus records it: the pid and the start token a `/new` keeps. */
const PID = 4_242;
const TOKEN = "started-here";

/**
 * One process's bus, with the two transcripts a `/new` swaps between it.
 *
 * The clock is a number rather than a stub so a heartbeat can be driven by hand: the interval is
 * recorded and never scheduled, which is what lets a case advance ten minutes and tick once.
 */
function world() {
	let now = 1_000_000;
	const ticks: Array<() => Promise<void> | void> = [];
	const dir = scratchDir(temps, "pi-session-bus-");
	// The title is the address's first fact (card #1059), so a case names the transcript it opens: a
	// session with no title is addressed by its directory, which no case here means.
	const open = (sessionId: string, pid = PID, name = "tom", overrides: SessionBusOptions = {}) => {
		const fake = createFakePi();
		const bus = createSessionBus(fake.pi, {
			dir,
			pid,
			alive: () => true,
			startTokenFn: () => TOKEN,
			now: () => now,
			heartbeatMs: 10,
			watchMs: 0,
			interval: (_ms, callback) => {
				ticks.push(callback);
				return () => {};
			},
			repo: { root: "/repo", key: "shared" },
			...overrides,
		});
		sessionBus(fake.pi, { bus });
		return { ...fake, bus, ctx: fakeCtx({ cwd: "/repo", sessionId, sessionName: name }).ctx };
	};
	return {
		dir,
		open,
		ticks,
		now: () => now,
		advance: (ms: number) => {
			now += ms;
		},
		/** One heartbeat, landed: the callback is the beat's promise, so awaiting it awaits the writes. */
		beat: async () => {
			for (const tick of ticks.splice(0)) await tick();
		},
	};
}

/** A shutdown the host calls a `/new`: the one reason that keeps the row. */
async function reset(from: ReturnType<ReturnType<typeof world>["open"]>) {
	await emit(from.pi, "session_shutdown", { type: "session_shutdown", reason: "new" }, from.ctx);
}

describe("a `/new` on a running bus", () => {
	test("the served row keeps the name, and the transcript Pi holds is left to itself", async () => {
		const land = world();
		const before = land.open("s-old");
		await emit(before.pi, "session_start", { type: "session_start", reason: "startup" }, before.ctx);
		// The name is on the record (#1099), so the fixture takes one the way a team door does.
		await before.bus.register({ listen: false, details: { team: { name: "tom" } } });

		const after = land.open("s-new");
		await reset(before);
		await emit(after.pi, "session_start", { type: "session_start", reason: "new" }, after.ctx);
		await after.bus.start(after.ctx);

		// The row is the process's, and keeps the id and the name the previous transcript took; no `/new`
		// rewrites either.
		expect((await after.bus.status()).me).toEqual({ id: "s-old", label: "tom" });
		// Pi's title is the transcript owner's, so a served start writes nothing to it: the row is the team's
		// fact, and `/resume` is where a person's own name shows (card #1057).
		expect(after.pi.getSessionName()).toBeUndefined();
	});

	test("the row it kept is still the session's own, with its claims, after a peer's prune past the TTL", async () => {
		const land = world();
		const before = land.open("s-old");
		await emit(before.pi, "session_start", { type: "session_start", reason: "startup" }, before.ctx);
		await before.bus.register({ wake: true, details: { team: { name: "tom" } } });
		await before.bus.claim(["/repo/src/a.ts"]);
		await reset(before);

		const after = land.open("s-new");
		await emit(after.pi, "session_start", { type: "session_start", reason: "new" }, after.ctx);
		// The channel starts the bus without blocking the reload, so a case that waits for it asks the
		// same start again — memoized, so it is the channel's answer — and joins nothing itself: the join
		// is what the served start owes.
		await after.bus.start(after.ctx);
		const store = createBusStore({ dir: land.dir });
		// The served row is the one a peer addresses, and the successor is on the bus under it.
		expect((await after.bus.status()).me).toEqual({ id: "s-old", label: "tom" });

		// Ten quiet minutes, one beat, and then a peer that acts: its prune is what would take the row,
		// and the claims a card is worked under, from a session whose transcript was merely reset.
		land.advance(SESSION_TTL_MS + 1);
		await land.beat();
		const peer = land.open("s-peer", PID + 1);
		await emit(peer.pi, "session_start", { type: "session_start", reason: "startup" }, peer.ctx);
		await peer.bus.register({ listen: false });

		expect((await store.session("s-old"))?.id).toBe("s-old");
		expect((await store.claims()).map((claim) => [claim.path, claim.owner])).toEqual([["src/a.ts", "s-old"]]);
	});

	test("the mail its inbox was not told about is still the next transcript's to read", async () => {
		const land = world();
		const before = land.open("s-old");
		await emit(before.pi, "session_start", { type: "session_start", reason: "startup" }, before.ctx);
		await before.bus.register({ listen: false });
		await land.beat();
		// A peer's message, landed after the cursor the reset will carry: nothing has been told about it.
		await landMessage(land.dir, busMessage("m9", "s-old", land.now()), land.now());
		await reset(before);

		const after = land.open("s-new");
		await emit(after.pi, "session_start", { type: "session_start", reason: "new" }, after.ctx);
		await after.bus.start(after.ctx);
		const peeked = await after.bus.peek();
		expect([...peeked.unread]).toEqual(["m9"]);
		// The inbox is the served id's, which is why the count is not `unaccounted` mail on a row nobody
		// holds: without the served row this read finds an empty inbox under the new id.
		expect((await after.bus.status()).unaccounted?.messages ?? []).toEqual([]);
	});

	test("a start that minted — no `/new` before it — joins nothing, as it never did", async () => {
		const land = world();
		const first = land.open("s-first");
		await emit(first.pi, "session_start", { type: "session_start", reason: "startup" }, first.ctx);
		// A reader is not a member: starting the bus puts nobody on it, and no beat is armed for a
		// session that has not named itself.
		expect(await createBusStore({ dir: land.dir }).sessions()).toEqual([]);
		expect(land.ticks).toHaveLength(0);
		// Nor is a name published or written onto the transcript: the bar names a session that joined, and
		// nothing else.
		expect(first.pi.getSessionName()).toBeUndefined();
	});
});

describe("a `/reload` on a running bus", () => {
	test("the shutdown keeps the row, and the start that follows adopts it and beats it", async () => {
		const land = world();
		const before = land.open("s-one", PID, "custom");
		await emit(before.pi, "session_start", { type: "session_start", reason: "startup" }, before.ctx);
		await before.bus.register({ wake: true, details: { team: { name: "custom" } } });
		const begun = await createBusStore({ dir: land.dir }).session("s-one");
		expect(begun?.label).toBe("custom");

		// A reload replaces the extension runtime, not the session: the shutdown lands on the old one and
		// the start on the new one, under the same session id and the same process.
		const after = land.open("s-one", PID, "custom");
		await emit(before.pi, "session_shutdown", { type: "session_shutdown", reason: "reload" }, before.ctx);
		// The real path, not a seeded row: the shutdown itself is what must keep it.
		expect((await createBusStore({ dir: land.dir }).session("s-one"))?.label).toBe("custom");

		await emit(after.pi, "session_start", { type: "session_start", reason: "reload" }, after.ctx);
		await after.bus.start(after.ctx);
		// No door is typed: the row is this pane's, so the start joins it — the whole card.
		expect((await after.bus.status()).onBus).toBe(true);

		// One beat, and the row is the one the shutdown left with a fresh heartbeat: same name, same clock.
		land.advance(1_000);
		await land.beat();
		const kept = await createBusStore({ dir: land.dir }).session("s-one");
		// Pi's transcript title is this session's, and the row keeps the address derived from it: the
		// name a teammate types is the board's slot (card #1059).
		expect(kept?.label).toBe("custom");
		expect(kept?.startedAt).toBe(begun?.startedAt);
		expect(kept?.lastSeen).toBe(land.now());
	});

	test("its claims outlive the TTL, because the reloaded runtime is what beats them", async () => {
		const land = world();
		const before = land.open("s-one", PID, "custom");
		await emit(before.pi, "session_start", { type: "session_start", reason: "startup" }, before.ctx);
		await before.bus.register({ wake: true, details: { team: { name: "custom" } } });
		await before.bus.claim(["/repo/src/a.ts"]);

		const after = land.open("s-one", PID, "custom");
		await emit(before.pi, "session_shutdown", { type: "session_shutdown", reason: "reload" }, before.ctx);
		await emit(after.pi, "session_start", { type: "session_start", reason: "reload" }, after.ctx);
		await after.bus.start(after.ctx);
		expect((await after.bus.status()).onBus).toBe(true);

		// Ten quiet minutes, one beat, and then a peer that acts: the prune that would take an unjoined
		// session's row and the claims a card is worked under finds a row still being written.
		land.advance(SESSION_TTL_MS + 1);
		await land.beat();
		const store = createBusStore({ dir: land.dir });
		const peer = land.open("s-peer", PID + 1);
		await emit(peer.pi, "session_start", { type: "session_start", reason: "startup" }, peer.ctx);
		await peer.bus.register({ listen: false });

		expect((await store.session("s-one"))?.id).toBe("s-one");
		expect((await store.claims()).map((claim) => [claim.path, claim.owner])).toEqual([["src/a.ts", "s-one"]]);
	});
});

describe("a row a peer's prune took", () => {
	test("is not put back by a beat in flight, and the pane ends its membership", async () => {
		const land = world();
		const lines: string[] = [];
		const issued: string[] = [];
		const base = createBusStore({ dir: land.dir });
		let release = (): void => {};
		const gate = new Promise<void>((done) => {
			release = done;
		});
		let holding = false;
		// The pause sits on the write itself, which is where production's race lands: after the beat decided
		// to write, before the write. Both writers are paused, so the case is about the same call either way.
		const pause = async (id: string): Promise<void> => {
			issued.push(id);
			if (holding) await gate;
		};
		const store: BusStore = {
			...base,
			async writeSession(target) {
				await pause(target.id);
				await base.writeSession(target);
			},
			async replaceSession(target) {
				await pause(target.id);
				return await base.replaceSession(target);
			},
		};
		const before = land.open("s-old", PID, "tom", { store, stderr: (line) => lines.push(line) });
		await emit(before.pi, "session_start", { type: "session_start", reason: "startup" }, before.ctx);
		await before.bus.register({ listen: false });
		await before.bus.claim(["/repo/src/a.ts"]);

		land.advance(SESSION_TTL_MS + 1);
		holding = true;
		const beaten = land.beat();
		while (issued.length === 0) await Promise.resolve();

		// A peer's prune from a store of its own: the row it reads is the one the held write has not replaced.
		const peer = createBusStore({ dir: land.dir });
		await peer.pruneRecords({ now: land.now(), activeIds: new Set(), sessionTtlMs: SESSION_TTL_MS });
		expect(await peer.session("s-old")).toBeUndefined();
		expect(await peer.claims()).toEqual([]);

		holding = false;
		release();
		await beaten;

		// The beat found the row gone: nothing is put back, the pane says so once, and it is a reader.
		expect(await peer.session("s-old")).toBeUndefined();
		expect(lines).toEqual(["session-bus: a peer pruned this session's row; it is off the bus until /team join\n"]);
		expect((await before.bus.status()).onBus).toBe(false);
		// And the membership is over: the next beat has nothing to write, because none was armed.
		const writes = issued.length;
		await land.beat();
		expect(issued).toHaveLength(writes);
	});
});
