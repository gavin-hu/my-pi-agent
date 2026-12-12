/**
 * The load a channel starts, and who waits instead.
 *
 * `registerPendingChannel` starts a runtime's scan and returns, so the reload is not
 * spent on records nobody has read yet. The other half is the contract these cases
 * hold: the listeners are armed when the scan lands, and no answer is given from a
 * table that is still being read.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { registerPendingChannel } from "./pending-source.ts";
import { createFakePi, emit } from "../../../../test/helpers/fakes.ts";
import { collectBursts as collect, heldGate, pendingBurst } from "../../../../test/helpers/pending.ts";
import { waitFor } from "../../../../test/helpers/process.ts";

const ctx = {} as ExtensionContext;

/** The commands these sources register; the load ordering is what these cases are about. */
const BUS_EXPAND = "`team read`";
const JOB_EXPAND = "`job logs <id>`";
const WATCH_EXPAND = "`watch matches <id>`";

describe("the load a channel starts", () => {
	test("the session start returns while the load is landing, and the answer waits for it", async () => {
		const log: string[] = [];
		const { pi } = createFakePi();
		const scan = heldGate();
		registerPendingChannel(pi, {
			source: "session-bus",
			expand: BUS_EXPAND,
			runtime: {
				load: async () => {
					await scan.landed;
					log.push("load");
				},
				shutdown: async () => {
					log.push("shutdown");
				},
			},
			pending: () => pendingBurst(),
			settle: () => {},
		});

		await emit(pi, "session_start", {}, ctx);
		// The reload was not spent on the scan.
		expect(log).toEqual([]);
		// And the drain gets nothing from a table still being read.
		expect(collect(pi)).toEqual([]);

		scan.release();
		await scan.landed;
		await Promise.resolve();

		expect(log).toEqual(["load"]);
		expect(collect(pi)).toHaveLength(1);
	});

	test("a failed scan arms anyway, so a source is not muted for the session", async () => {
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "session-bus",
			expand: BUS_EXPAND,
			runtime: {
				load: async () => {
					throw new Error("the store is unreadable");
				},
				shutdown: async () => {},
			},
			pending: () => pendingBurst(),
			settle: () => {},
		});

		await emit(pi, "session_start", {}, ctx);
		await Promise.resolve();

		expect(collect(pi)).toHaveLength(1);
	});

	test("a shutdown releases the listeners without waiting, and a late load arms nothing", async () => {
		const log: string[] = [];
		const { pi } = createFakePi();
		const scan = heldGate();
		registerPendingChannel(pi, {
			source: "job",
			expand: JOB_EXPAND,
			runtime: {
				load: async () => {
					await scan.landed;
					log.push("load");
				},
				shutdown: async () => {
					log.push("shutdown");
				},
			},
			pending: () => pendingBurst(),
			settle: () => {},
		});

		await emit(pi, "session_start", {}, ctx);
		await emit(pi, "session_shutdown", { type: "session_shutdown", reason: "quit" }, ctx);
		// The listeners are gone now, not once the scan lands: the host was not made to wait.
		expect(collect(pi)).toEqual([]);
		scan.release();
		await scan.landed;
		await waitFor(() => log.includes("shutdown"));
		// A load that lands after its session ended arms nothing.
		expect(collect(pi)).toEqual([]);
	});

	test("a repaint never starts a load", async () => {
		const paints: string[] = [];
		const { pi } = createFakePi();
		registerPendingChannel(pi, {
			source: "watch",
			expand: WATCH_EXPAND,
			runtime: {
				load: async () => {},
				setStatus: () => paints.push("paint"),
				shutdown: async () => {},
			},
			pending: () => pendingBurst(),
			settle: () => {},
		});

		await emit(pi, "session_tree", {}, ctx);

		expect(paints).toEqual(["paint"]);
	});
});
