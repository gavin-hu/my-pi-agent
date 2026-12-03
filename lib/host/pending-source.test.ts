/**
 * The source half of the drain: what one extension answers, and when.
 *
 * What is left here is the part with no other owner — a burst owed, a settle that
 * belongs to one source, and a nudge that asks for a turn rather than claiming one.
 * The load→arm ordering and its edges are `pending-source-load.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	PENDING_NUDGE_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingSettleEvent,
} from "../../lib/host/events.ts";
import { registerPendingChannel, type PendingSourceRuntime } from "./pending-source.ts";
import { createFakePi, emit } from "../../test/helpers/fakes.ts";
import { collectBursts as collect, pendingBurst } from "../../test/helpers/pending.ts";

const ctx = {} as ExtensionContext;

/** A runtime that records what the channel does to it. */
function runtime(log: string[], overrides: Partial<PendingSourceRuntime> = {}): PendingSourceRuntime {
	return {
		load: async () => {
			log.push("load");
		},
		shutdown: async () => {
			log.push("shutdown");
		},
		...overrides,
	};
}

/** The burst every collect in this file asks for, unless a case says otherwise. */
function owedBurst(): PendingBurst {
	return pendingBurst({ ids: ["j1", "j2"] });
}

/** Everything a settle the drain sent reaches. */
function settled(pi: ReturnType<typeof createFakePi>["pi"], event: PendingSettleEvent): void {
	pi.events.emit(PENDING_SETTLE_CHANNEL, event);
}

describe("answering the drain", () => {
	test("answers a collect with the burst it owes, and nothing when it owes nothing", async () => {
		const log: string[] = [];
		let owed: PendingBurst | undefined = owedBurst();
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "job",
			runtime: runtime(log),
			pending: () => owed,
			settle: () => {},
		});
		await emit(pi, "session_start", {}, ctx);

		expect(collect(pi)).toEqual([owedBurst()]);

		owed = undefined;
		expect(collect(pi)).toEqual([]);
	});

	test("settles only a settle that names it, and never marks on the way out", async () => {
		const log: string[] = [];
		const marks: Array<{ ids: readonly string[]; woke: boolean }> = [];
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "job",
			runtime: runtime(log),
			pending: owedBurst,
			settle: (ids, woke) => marks.push({ ids, woke }),
		});
		await emit(pi, "session_start", {}, ctx);

		// Reporting is not settling: a collect leaves the burst owed.
		collect(pi);
		expect(marks).toEqual([]);

		settled(pi, { source: "watch", ids: ["w3"], woke: false });
		expect(marks).toEqual([]);

		settled(pi, { source: "job", ids: ["j1", "j2"], woke: true });
		expect(marks).toEqual([{ ids: ["j1", "j2"], woke: true }]);
	});

	test("a nudge asks for a turn and carries nothing of its own", async () => {
		const log: string[] = [];
		const seen: unknown[] = [];
		const { pi } = createFakePi();
		pi.events.on(PENDING_NUDGE_CHANNEL, (data: unknown) => seen.push(data));
		const source = registerPendingChannel(pi, {
			source: "watch",
			runtime: runtime(log),
			pending: owedBurst,
			settle: () => {},
		});

		source.nudge();

		// The drain collects; a source that claimed a turn would be a second owner of it.
		expect(seen).toEqual([{}]);
	});

	test("a source that is not loaded answers nothing rather than throwing", () => {
		const log: string[] = [];
		const { pi } = createFakePi();
		registerPendingChannel(pi, { source: "job", runtime: runtime(log), pending: owedBurst, settle: () => {} });

		expect(collect(pi)).toEqual([]);
	});

	test("a payload without a door is not an answer, and costs nothing", async () => {
		const log: string[] = [];
		const { pi } = createFakePi();
		registerPendingChannel(pi, { source: "job", runtime: runtime(log), pending: owedBurst, settle: () => {} });
		await emit(pi, "session_start", {}, ctx);

		expect(() => pi.events.emit("my-pi-agent/pending-collect", {})).not.toThrow();
		expect(() => pi.events.emit("my-pi-agent/pending-settle", null)).not.toThrow();
	});
});
