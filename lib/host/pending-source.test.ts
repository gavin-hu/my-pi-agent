/**
 * The source half of the drain: what one extension answers, and when.
 *
 * What is left here is the part with no other owner — a burst owed, a settle that
 * belongs to one source, and a nudge that asks for a turn rather than claiming one.
 * The load→arm ordering and its edges are `pending-source-load.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { PENDING_NUDGE_CHANNEL, PENDING_SETTLE_CHANNEL, type PendingBurst, type PendingSettleEvent } from "./events.ts";
import { registerPendingChannel, type PendingSourceRuntime } from "./pending-source.ts";
import { createFakePi, emit } from "../../test/helpers/fakes.ts";
import { collectBursts as collect, pendingBurst } from "../../test/helpers/pending.ts";

const ctx = {} as ExtensionContext;

/** The commands these sources register, which is the copy a reader is given. */
const JOB_EXPAND = "`job logs <id>`";
const WATCH_EXPAND = "`watch matches <id>`";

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
			expand: JOB_EXPAND,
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
			expand: JOB_EXPAND,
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
			expand: WATCH_EXPAND,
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
		registerPendingChannel(pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: owedBurst,
			settle: () => {},
		});

		expect(collect(pi)).toEqual([]);
	});

	test("a payload without a door is not an answer, and costs nothing", async () => {
		const log: string[] = [];
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: owedBurst,
			settle: () => {},
		});
		await emit(pi, "session_start", {}, ctx);

		expect(() => pi.events.emit("my-pi-agent/pending-collect", {})).not.toThrow();
		expect(() => pi.events.emit("my-pi-agent/pending-settle", null)).not.toThrow();
	});

	test("the registration's source and command win, so a burst cannot name another channel", async () => {
		const log: string[] = [];
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			// A burst built from what it knows, which is not what it answers on.
			pending: () => pendingBurst({ source: "watch", expand: "`watch matches <id>`" }),
			settle: () => {},
		});
		await emit(pi, "session_start", {}, ctx);

		const [burst] = collect(pi);
		expect(burst?.source).toBe("job");
		expect(burst?.expand).toBe(JOB_EXPAND);
	});

	test("a source that cannot answer says so once an outage, and names itself", async () => {
		const log: string[] = [];
		let broken = true;
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: runtime(log),
			pending: () => {
				if (broken) throw new Error("the store is gone");
				return owedBurst();
			},
			settle: () => {},
		});
		await emit(pi, "session_start", {}, ctx);

		const first = collect(pi);
		expect(first).toHaveLength(1);
		expect(first[0]).toMatchObject({
			source: "job",
			expand: JOB_EXPAND,
			count: 0,
			headline: "could not report what it owes",
			ids: [],
			rows: [{ label: "reporting failed", detail: "the store is gone", severity: "bad" }],
			wake: false,
		});
		// One line an outage, not one a turn: a source that already said so stays quiet.
		expect(collect(pi)).toEqual([]);

		broken = false;
		expect(collect(pi)).toEqual([{ ...owedBurst(), source: "job", expand: JOB_EXPAND }]);
		// An outage after a working answer is a new one, and says so again.
		broken = true;
		expect(collect(pi)[0]?.count).toBe(0);
	});
});
