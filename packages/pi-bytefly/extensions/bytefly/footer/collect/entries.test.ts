/**
 * The session-entry walk behind the price: which entries carry usage, which model
 * they are attributed to, and the cache hit rate the latest assistant call sets.
 */

import { describe, expect, test } from "bun:test";
import { cacheHitRateOf, usageRecords } from "./entries.ts";

describe("cacheHitRateOf", () => {
	test("answers null for an empty prompt and the share otherwise", () => {
		expect(cacheHitRateOf(0, 0, 0)).toBeNull();
		expect(cacheHitRateOf(50, 50, 0)).toBe(50);
		expect(cacheHitRateOf(100, 50, 50)).toBe(25);
	});
});

describe("usageRecords", () => {
	test("an assistant call names its model and sets the rate; later records inherit it", () => {
		const entries = [
			{
				type: "message",
				message: {
					role: "assistant",
					provider: "p",
					model: "m",
					usage: { input: 100, output: 20, cacheRead: 100, cacheWrite: 0 },
					timestamp: 1_700_000_000_000,
				},
			},
			{
				type: "message",
				message: { role: "toolResult", usage: { input: 10, output: 0, cacheRead: 0, cacheWrite: 0 } },
			},
			{ type: "message", message: { role: "user", content: "hi" } },
		];
		const scanned = usageRecords(entries, undefined);
		expect(scanned.records).toHaveLength(2);
		expect(scanned.records[0]).toMatchObject({
			provider: "p",
			model: "m",
			input: 100,
			output: 20,
			cacheRead: 100,
			isAssistant: true,
			at: 1_700_000_000_000,
			recordedCost: 0,
		});
		expect(scanned.records[1]).toMatchObject({ provider: "p", model: "m", input: 10, isAssistant: false });
		expect(scanned.cacheHitRate).toBe(50);
	});

	test("a model_change entry moves the model and a usage entry reads its own", () => {
		const entries = [
			{ type: "model_change", provider: "q", modelId: "n2" },
			{ type: "usage", usage: { input: 5, output: 1 } },
			{ type: "usage", provider: "r", model: "n3", usage: { input: 7, output: 0 } },
		];
		const scanned = usageRecords(entries, { provider: "p", model: "m" });
		expect(scanned.records.map((record) => [record.provider, record.model])).toEqual([
			["q", "n2"],
			["r", "n3"],
		]);
		expect(scanned.records.every((record) => record.isAssistant === false)).toBe(true);
		expect(scanned.cacheHitRate).toBeNull();
	});

	test("an entry that names no model falls back to the active one", () => {
		const scanned = usageRecords(
			[{ type: "usage", usage: { input: 3, output: 0 } }],
			{ provider: "p", model: "m" },
		);
		expect(scanned.records[0]).toMatchObject({ provider: "p", model: "m" });
		expect(usageRecords([{ type: "usage", usage: { input: 3 } }], undefined).records[0]).toMatchObject({
			provider: null,
			model: null,
		});
	});

	test("compaction and branch summaries count while an entry without usage does not", () => {
		const scanned = usageRecords(
			[
				{ type: "compaction", usage: { input: 4, output: 2 } },
				{ type: "branch_summary", usage: { input: 1, output: 1 } },
				{ type: "branch_summary" },
				{ type: "message", message: { role: "assistant" } },
			],
			undefined,
		);
		expect(scanned.records).toHaveLength(2);
		expect(scanned.records[0]).toMatchObject({ input: 4, output: 2, isAssistant: false });
	});

	test("timestamps read an ISO string or the message's epoch number and never guess", () => {
		const iso = "2024-01-02T03:04:05.000Z";
		const scanned = usageRecords(
			[
				{ type: "usage", usage: { input: 1 }, timestamp: iso },
				{ type: "message", message: { role: "assistant", usage: { input: 1 }, timestamp: 12345 } },
				{ type: "usage", usage: { input: 1 } },
				{ type: "usage", usage: { input: 1 }, timestamp: "not a date" },
			],
			undefined,
		);
		expect(scanned.records.map((record) => record.at)).toEqual([Date.parse(iso), 12345, null, null]);
	});
});
