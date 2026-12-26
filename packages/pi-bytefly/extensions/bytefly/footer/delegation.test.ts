/**
 * The child-run ledger: which bus payloads become priced records, the count
 * that outlives the retained window, and the version a frame memoizes on.
 */

import { describe, expect, test } from "bun:test";
import { createDelegationLedger, MAX_DELEGATION_RECORDS } from "./delegation.ts";

function finished(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		agent: "worker",
		provider: "p",
		model: "m",
		input: 100,
		output: 20,
		cacheRead: 30,
		cacheWrite: 0,
		recordedCost: 0.01,
		at: 1_700_000_000_000,
		exitCode: 0,
		...overrides,
	};
}

describe("createDelegationLedger", () => {
	test("notes a finished child run as a priced record", () => {
		const ledger = createDelegationLedger();
		ledger.note(finished());
		expect(ledger.runs()).toBe(1);
		expect(ledger.version()).toBe(1);
		expect(ledger.records()).toEqual([
			{
				provider: "p",
				model: "m",
				input: 100,
				output: 20,
				cacheRead: 30,
				cacheWrite: 0,
				recordedCost: 0.01,
				at: 1_700_000_000_000,
				isAssistant: true,
			},
		]);
	});

	test("refuses a malformed payload whole rather than counting a zero", () => {
		const ledger = createDelegationLedger();
		for (const bad of [
			null,
			{},
			finished({ agent: "  " }),
			finished({ input: -1 }),
			finished({ output: "10" }),
			finished({ cacheRead: undefined }),
			finished({ recordedCost: Number.NaN }),
		]) {
			ledger.note(bad);
		}
		expect(ledger.runs()).toBe(0);
		expect(ledger.version()).toBe(0);
		expect(ledger.records()).toEqual([]);
	});

	test("treats an absent provider, model and time as nulls, not as a refusal", () => {
		const ledger = createDelegationLedger();
		ledger.note(finished({ provider: null, model: null, at: null }));
		ledger.note(finished({ provider: 42 }));
		expect(ledger.records()[0]).toMatchObject({ provider: null, model: null, at: null });
		expect(ledger.records()[1]).toMatchObject({ provider: null });
		expect(ledger.runs()).toBe(2);
	});

	test("keeps the last window of records while the run count keeps counting", () => {
		const ledger = createDelegationLedger();
		for (let index = 1; index <= MAX_DELEGATION_RECORDS + 5; index++) {
			ledger.note(finished({ provider: `p${index}` }));
		}
		expect(ledger.runs()).toBe(MAX_DELEGATION_RECORDS + 5);
		const records = ledger.records();
		expect(records).toHaveLength(MAX_DELEGATION_RECORDS);
		expect(records[0]?.provider).toBe("p6");
		expect(records.at(-1)?.provider).toBe(`p${MAX_DELEGATION_RECORDS + 5}`);
	});

	test("reset forgets the count, the records and the version", () => {
		const ledger = createDelegationLedger();
		ledger.note(finished());
		ledger.reset();
		expect(ledger.runs()).toBe(0);
		expect(ledger.version()).toBe(0);
		expect(ledger.records()).toEqual([]);
	});
});
