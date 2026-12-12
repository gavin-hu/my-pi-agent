import { describe, expect, test } from "bun:test";
import { zeroUsage } from "@gavin-hu/pi-bytefly/lib/host/usage.ts";
import { usageEntry } from "../../../../../test/helpers/fixtures/footer.ts";
import { usageRecords } from "./collect/entries.ts";

describe("usage records", () => {
	const ACTIVE = { provider: "anthropic", model: "opus-4.5" };
	const assistant = (usage: unknown) => ({
		type: "message",
		timestamp: "2026-01-05T03:00:00.000Z",
		message: { role: "assistant", provider: "anthropic", model: "opus-4.5", usage },
	});
	const toolResult = (usage: unknown, timestamp: number) => ({
		type: "message",
		message: { role: "toolResult", usage, timestamp },
	});

	test("starts every accumulation from zeroed totals the pricer then extends", () => {
		// `lib/usage.ts` keeps the five counters; the priced extras belong to the pricer,
		// so a caller that only wants totals is not handed a list it cannot fill.
		expect(zeroUsage()).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
	});

	test("reads every usage source", () => {
		const entries = [
			assistant(usageEntry(100, 50, 100, 0, 0.01)),
			{
				type: "usage",
				provider: "deepseek",
				model: "deepseek-flash",
				usage: usageEntry(10, 5, 0, 20, 0.02),
				timestamp: "2026-01-05T04:00:00.000Z",
			},
			toolResult(usageEntry(1, 1, 0, 0, 0.001), 1_700_000_000_000),
			{ type: "compaction", usage: usageEntry(2, 2, 0, 0, 0.003), timestamp: "2026-01-05T05:00:00.000Z" },
			{ type: "branch_summary", usage: usageEntry(3, 3, 0, 0, 0.004), timestamp: "2026-01-05T06:00:00.000Z" },
			{ type: "message", message: { role: "user" } },
		];

		const { records } = usageRecords(entries, ACTIVE);

		expect(records).toHaveLength(5);
		expect(records[0]).toMatchObject({ input: 100, output: 50, cacheRead: 100, recordedCost: 0.01, isAssistant: true });
		expect(records[1]).toMatchObject({
			provider: "deepseek",
			model: "deepseek-flash",
			cacheWrite: 20,
			recordedCost: 0.02,
		});
		expect(records[2]).toMatchObject({ cacheWrite: 0, at: 1_700_000_000_000 });
		expect(records[3]).toMatchObject({ input: 2, output: 2 });
		expect(records[4]).toMatchObject({ input: 3, output: 3 });
	});

	test("keeps the latest assistant cache hit rate", () => {
		expect(
			usageRecords([assistant(usageEntry(100, 50, 100, 0, 0.01)), assistant(usageEntry(100, 10, 300, 0, 0.02))], ACTIVE)
				.cacheHitRate,
		).toBeCloseTo(75);
		expect(
			usageRecords([assistant(usageEntry(100, 50, 100, 0, 0.01)), assistant(usageEntry(100, 10, 0, 0, 0.02))], ACTIVE)
				.cacheHitRate,
		).toBe(0);
		expect(
			usageRecords([assistant(usageEntry(100, 50, 100, 0, 0.01)), assistant(usageEntry(0, 10, 0, 0, 0.02))], ACTIVE)
				.cacheHitRate,
		).toBeNull();
	});

	test("inherits the model in effect for an entry that does not name one", () => {
		const entries = [
			{ type: "model_change", provider: "deepseek", modelId: "deepseek-flash" },
			toolResult(usageEntry(1, 1, 0, 0, 0), 1),
		];

		expect(usageRecords(entries, ACTIVE).records[0]).toMatchObject({ provider: "deepseek", model: "deepseek-flash" });
	});

	test("lets an assistant call move the model in effect", () => {
		const entries = [assistant(usageEntry(1, 1, 0, 0, 0)), toolResult(usageEntry(1, 1, 0, 0, 0), 1)];
		const records = usageRecords(entries, { provider: "deepseek", model: "deepseek-flash" }).records;

		expect(records[1]).toMatchObject({ provider: "anthropic", model: "opus-4.5" });
	});

	test("prefers an entry's own model over the model in effect", () => {
		const entries = [
			{ type: "model_change", provider: "deepseek", modelId: "deepseek-flash" },
			assistant(usageEntry(1, 1, 0, 0, 0)),
		];

		expect(usageRecords(entries, undefined).records[0]).toMatchObject({ provider: "anthropic", model: "opus-4.5" });
	});

	test("falls back to the active model, and to none when the session has none", () => {
		const entry = { type: "compaction", usage: usageEntry(1, 1, 0, 0, 0), timestamp: "2026-01-05T05:00:00.000Z" };

		expect(usageRecords([entry], ACTIVE).records[0]).toMatchObject({ provider: "anthropic", model: "opus-4.5" });
		expect(usageRecords([entry], undefined).records[0]).toMatchObject({ provider: null, model: null });
	});

	test("prefers the entry timestamp and falls back to the message one", () => {
		const iso = usageRecords(
			[{ type: "usage", usage: usageEntry(1, 1, 0, 0, 0), timestamp: "2026-01-05T03:00:00.000Z" }],
			undefined,
		);
		const ms = usageRecords([toolResult(usageEntry(1, 1, 0, 0, 0), 1_700_000_000_000)], undefined);
		const undated = usageRecords(
			[{ type: "compaction", usage: usageEntry(1, 1, 0, 0, 0), timestamp: "not-a-date" }],
			undefined,
		);

		expect(iso.records[0]?.at).toBe(Date.parse("2026-01-05T03:00:00.000Z"));
		expect(ms.records[0]?.at).toBe(1_700_000_000_000);
		expect(undated.records[0]?.at).toBeNull();
	});

	test("is empty for no entries", () => {
		expect(usageRecords([], ACTIVE)).toEqual({ records: [], cacheHitRate: null });
	});
});
