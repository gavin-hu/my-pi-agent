import { describe, expect, test } from "bun:test";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { emit, makeFakePi } from "../../../../../test/helpers/fakes.ts";
import { WORKING_CONFIG } from "./config.ts";
import { formatElapsed, workingLine } from "./format.ts";
import { registerWorkingTimer } from "./register.ts";

/**
 * The working line's message recorder plus a scheduler a test advances by hand.
 * The real timer is the one seam the suite never uses.
 */
function workingHarness(clock = makeClock()) {
	const messages: Array<string | undefined> = [];
	const ctx = {
		mode: "tui",
		ui: { setWorkingMessage: (message?: string) => messages.push(message) },
	};
	let tick: (() => void) | undefined;
	let intervalMs: number | undefined;
	let cancelled = false;
	const deps = {
		now: () => clock.now(),
		schedule: (fn: () => void, ms: number) => {
			tick = fn;
			intervalMs = ms;
			return () => {
				cancelled = true;
			};
		},
	};
	const { pi } = makeFakePi();
	registerWorkingTimer(pi, deps);
	return {
		pi,
		ctx,
		messages,
		clock,
		advance(ms: number) {
			clock.advance(ms);
			tick?.();
		},
		cancelled: () => cancelled,
		intervalMs: () => intervalMs,
	};
}

describe("formatElapsed", () => {
	test("reads sub-second and invalid input as 0s", () => {
		for (const value of [0, 999, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(formatElapsed(value), String(value)).toBe("0s");
		}
	});

	test("counts whole seconds under a minute", () => {
		expect(formatElapsed(1000)).toBe("1s");
		expect(formatElapsed(42_400)).toBe("42s");
		expect(formatElapsed(59_900)).toBe("59s");
	});

	test("pads seconds and minutes past their first unit", () => {
		expect(formatElapsed(60_000)).toBe("1m00s");
		expect(formatElapsed(65_000)).toBe("1m05s");
		expect(formatElapsed(3_600_000)).toBe("1h00m");
		expect(formatElapsed(3_930_000)).toBe("1h05m");
	});
});

describe("workingLine", () => {
	test("is one word and one clock, with no tool count", () => {
		// The count the line used to carry is gone with its columns (#1769): a number a reader
		// cannot act on, on the row a border status now shares.
		expect(workingLine(4000)).toBe("working · 4s");
		expect(workingLine(65_000)).toBe("working · 1m05s");
	});
});

describe("registerWorkingTimer", () => {
	test("counts elapsed seconds while the working line is up", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, h.ctx);
		expect(h.messages.at(-1)).toBe("working · 0s");

		h.advance(1000);
		expect(h.messages.at(-1)).toBe("working · 1s");
		h.advance(2000);
		expect(h.messages.at(-1)).toBe("working · 3s");
	});

	test("keeps one count across later turns of the same run", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, h.ctx);
		h.advance(5000);
		await emit(h.pi, "turn_start", {}, h.ctx);

		expect(h.messages.at(-1)).toBe("working · 5s");
	});

	test("starts a new run from zero after the previous one ends", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, h.ctx);
		h.advance(5000);
		await emit(h.pi, "agent_end", {}, h.ctx);
		await emit(h.pi, "turn_start", {}, h.ctx);

		expect(h.messages.at(-1)).toBe("working · 0s");
	});

	test("cancels the tick and gives the working message back when the run ends", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, h.ctx);
		await emit(h.pi, "agent_end", {}, h.ctx);

		expect(h.messages.at(-1)).toBeUndefined();
		expect(h.cancelled()).toBe(true);
	});

	test("does the same on shutdown", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, h.ctx);
		await emit(h.pi, "session_shutdown", {}, h.ctx);

		expect(h.messages.at(-1)).toBeUndefined();
		expect(h.cancelled()).toBe(true);
	});

	test("does nothing outside interactive mode", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, { ...h.ctx, mode: "print" });

		expect(h.messages).toHaveLength(0);
	});

	test("schedules the tick at the configured interval", async () => {
		const h = workingHarness();
		await emit(h.pi, "turn_start", {}, h.ctx);

		expect(h.intervalMs()).toBe(WORKING_CONFIG.intervalMs);
	});
});
