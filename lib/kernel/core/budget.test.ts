/**
 * The call budget: one deadline, every stage, and the stage it lost to.
 *
 * Every case waits real time, because the thing under test is a wall clock; the
 * timers are the production ones, since a test-injected timer would not prove the
 * deadline is cleared or that a late settle is swallowed.
 */

import { describe, expect, test } from "bun:test";
import { settle } from "../../../test/helpers/process.ts";

/** The window a spent deadline is given to show it cannot fire: the clock is the subject here. */
const DEADLINE_PASSED_MS = 20;
import { BudgetExpired, createBudget, withDeadline } from "./budget.ts";

const LIMIT = "web-access.fetch.timeoutMs";

/** A promise that nothing settles, for the dependency that never answers. */
function stalled<T>(): Promise<T> {
	return new Promise<T>(() => undefined);
}

describe("createBudget", () => {
	test("resolves a stage that settles first, and clears its timer", async () => {
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("read");
			expect(await budget.race(Promise.resolve("text"))).toBe("text");
			await settle(DEADLINE_PASSED_MS);
			// The deadline passed with the budget spent and disposed; nothing threw.
			expect(budget.timeline()).toEqual(["read"]);
		} finally {
			budget.dispose();
		}
	});

	test("rejects with the stage, the limit, and the stages behind it", async () => {
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("resolve");
			budget.stage("read");
			const failure = await budget.race(stalled<string>()).catch((error: unknown) => error);
			expect(failure).toBeInstanceOf(BudgetExpired);
			const expired = failure as BudgetExpired;
			expect(expired.stage).toBe("read");
			expect(expired.message).toBe(`Timed out after 5 ms (${LIMIT}) at the "read" stage (after resolve).`);
		} finally {
			budget.dispose();
		}
	});

	test("names no earlier stage when the first one loses", async () => {
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("resolve");
			const failure = (await budget.race(stalled<string>()).catch((error: unknown) => error)) as BudgetExpired;
			expect(failure.message).toBe(`Timed out after 5 ms (${LIMIT}) at the "resolve" stage.`);
		} finally {
			budget.dispose();
		}
	});

	test("lets a caller word its own message", async () => {
		const budget = createBudget({
			timeoutMs: 5,
			message: (stage, timeline) => `gave up at ${stage} of ${timeline.join("/")}`,
		});
		try {
			budget.stage("extract");
			const failure = (await budget.race(stalled<string>()).catch((error: unknown) => error)) as Error;
			expect(failure.message).toBe("gave up at extract of extract");
		} finally {
			budget.dispose();
		}
	});

	test("prefers the turn's abort over an imminent expiry", async () => {
		const controller = new AbortController();
		const budget = createBudget({ timeoutMs: 10_000, signal: controller.signal, limit: LIMIT });
		try {
			budget.stage("read");
			const pending = budget.race(stalled<string>());
			controller.abort(new Error("the user cancelled"));
			await expect(pending).rejects.toThrow("the user cancelled");
		} finally {
			budget.dispose();
		}
	});

	test("aborts at once when the turn is already aborted", async () => {
		const controller = new AbortController();
		controller.abort(new Error("gone"));
		const budget = createBudget({ timeoutMs: 10_000, signal: controller.signal, limit: LIMIT });
		try {
			expect(() => budget.stage("read")).toThrow("gone");
		} finally {
			budget.dispose();
		}
	});

	test("ends the wait on a dependency that never settles", async () => {
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("read");
			await expect(budget.race(stalled<string>())).rejects.toThrow(BudgetExpired);
		} finally {
			budget.dispose();
		}
	});

	test("swallows a result that arrives after expiry", async () => {
		let finish: ((value: string) => void) | undefined;
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("extract");
			const pending = budget.race(
				new Promise<string>((resolve) => {
					finish = resolve;
				}),
			);
			await expect(pending).rejects.toThrow(BudgetExpired);
			finish?.("too late");
			// An unhandled rejection from the abandoned promise would fail the run.
			await settle();
		} finally {
			budget.dispose();
		}
	});

	test("swallows a rejection that arrives after expiry", async () => {
		let fail: ((error: Error) => void) | undefined;
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("extract");
			const pending = budget.race(
				new Promise<string>((_resolve, reject) => {
					fail = reject;
				}),
			);
			await expect(pending).rejects.toThrow(BudgetExpired);
			fail?.(new Error("the parser failed after we gave up"));
			await settle();
		} finally {
			budget.dispose();
		}
	});

	test("refuses a stage that would start under a spent budget", async () => {
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("read");
			await expect(budget.race(stalled<string>())).rejects.toThrow(BudgetExpired);
			expect(() => budget.stage("format")).toThrow(/at the "read" stage/);
			expect(() => budget.check()).toThrow(BudgetExpired);
			// The refused stage is on the timeline, and the failure still names the lost one.
			expect(budget.timeline()).toEqual(["read", "format"]);
		} finally {
			budget.dispose();
		}
	});

	test("stops the composed signal on expiry, so a transport can stop reading", async () => {
		const budget = createBudget({ timeoutMs: 5, limit: LIMIT });
		try {
			budget.stage("read");
			expect(budget.signal.aborted).toBe(false);
			await expect(budget.race(stalled<string>())).rejects.toThrow(BudgetExpired);
			expect(budget.signal.aborted).toBe(true);
		} finally {
			budget.dispose();
		}
	});

	test("dispose cancels a deadline that has not fired", async () => {
		const budget = createBudget({
			timeoutMs: 5,
			limit: LIMIT,
			message: () => "this must not be reached",
		});
		budget.stage("read");
		const pending = budget.race(stalled<string>());
		budget.dispose();
		await settle(DEADLINE_PASSED_MS);
		expect(budget.signal.aborted).toBe(false);
		// The race is still the caller's to end: dispose releases time, it does not fail the call.
		expect(budget.timeline()).toEqual(["read"]);
		void pending.catch(() => undefined);
	});
});

describe("withDeadline", () => {
	const TIMEOUT = "Extraction did not finish within 20 ms (file-read.extractTimeoutMs).";

	test("returns work that finishes first", async () => {
		expect(await withDeadline(async () => "text", { timeoutMs: 1_000, timeoutMessage: TIMEOUT })).toBe("text");
	});

	test("rethrows the work's own error unchanged", async () => {
		const failure = new Error("the parser gave up");
		await expect(
			withDeadline(async () => Promise.reject(failure), { timeoutMs: 1_000, timeoutMessage: TIMEOUT }),
		).rejects.toBe(failure);
	});

	test("rejects with the caller's message once the deadline passes", async () => {
		await expect(
			withDeadline(() => new Promise<string>(() => undefined), { timeoutMs: 5, timeoutMessage: TIMEOUT }),
		).rejects.toThrow(TIMEOUT);
	});

	test("prefers the turn's abort reason over the deadline", async () => {
		const controller = new AbortController();
		const pending = withDeadline(
			() =>
				new Promise<string>((_resolve, reject) => {
					controller.signal.addEventListener("abort", () => reject(controller.signal.reason));
				}),
			{ timeoutMs: 10_000, timeoutMessage: TIMEOUT, signal: controller.signal },
		);
		controller.abort(new Error("the user cancelled"));
		await expect(pending).rejects.toThrow("the user cancelled");
	});
});
