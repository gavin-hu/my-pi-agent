import { describe, expect, test } from "bun:test";
import { DEFAULT_BYTEFLY_CONFIG, normalizeByteflyConfig } from "./price/config.ts";
import { createPricer } from "./price/price.ts";
import { createRateLookup } from "./price/rates.ts";
import type { ByteflyConfig, ModelRates } from "./price/types.ts";
import type { UsageRecord } from "./types.ts";

const config = (overrides: Partial<ByteflyConfig> = {}): ByteflyConfig => ({
	...DEFAULT_BYTEFLY_CONFIG,
	...overrides,
});

const usdConfig = (overrides: Partial<ByteflyConfig> = {}): ByteflyConfig => ({
	...normalizeByteflyConfig({ currency: { code: "USD" } }, DEFAULT_BYTEFLY_CONFIG),
	...overrides,
});

const rate = { input: 2, output: 8, cacheRead: 0.04, cacheWrite: 0, offPeakMultiplier: 0.5 };

/** A DeepSeek flash config: ¥2 / ¥8 per million, half price off-peak. */
const deepseek = (overrides: Partial<ByteflyConfig> = {}): ByteflyConfig =>
	config({
		currency: { code: "CNY", decimals: 2 },
		rates: { "deepseek/deepseek-flash": rate },
		peak: { timezone: "Asia/Shanghai", windows: [{ days: [1, 2, 3, 4, 5], from: 540, to: 720 }] },
		...overrides,
	});

/** 2026-01-05 is a Monday; 03:00 UTC is 11:00 in Asia/Shanghai. */
const MONDAY_PEAK = Date.UTC(2026, 0, 5, 3);
/** 13:00 UTC is 21:00 in Asia/Shanghai, outside every window. */
const MONDAY_OFF_PEAK = Date.UTC(2026, 0, 5, 13);

const record = (overrides: Partial<UsageRecord> = {}): UsageRecord => ({
	provider: "deepseek",
	model: "deepseek-flash",
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	recordedCost: 0,
	at: null,
	isAssistant: false,
	...overrides,
});

describe("rate lookup", () => {
	const oneRate = (input: number): ModelRates => ({
		input,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		offPeakMultiplier: 1,
	});
	const find = (
		rates: Readonly<Record<string, ModelRates>>,
		provider: string | null,
		model: string | null,
	): ModelRates | undefined => createRateLookup(rates)(provider, model);

	test("prefers the most specific key", () => {
		const exact = oneRate(1);
		expect(
			find(
				{ "deepseek/deepseek-flash": exact, "*/deepseek-flash": oneRate(2), "deepseek/*": oneRate(3), "*": oneRate(4) },
				"deepseek",
				"deepseek-flash",
			),
		).toBe(exact);
	});

	test("falls back through the wildcard levels in order", () => {
		expect(
			find({ "*/deepseek-flash": oneRate(2), "deepseek/*": oneRate(3) }, "deepseek", "deepseek-flash")?.input,
		).toBe(2);
		expect(find({ "deepseek/*": oneRate(3), "*": oneRate(4) }, "deepseek", "other")?.input).toBe(3);
		expect(find({ "*": oneRate(4) }, "anything", "any")?.input).toBe(4);
	});

	test("matches a prefix pattern only below an exact one", () => {
		expect(find({ "*/gpt-*": oneRate(9) }, "openai", "gpt-5")?.input).toBe(9);
		expect(find({ "*/gpt-5": oneRate(1), "*/gpt-*": oneRate(9) }, "openai", "gpt-5")?.input).toBe(1);
	});

	test("splits a key at its first slash, so a model id may contain one", () => {
		expect(
			find({ "openrouter/anthropic/claude-fable-5": oneRate(7) }, "openrouter", "anthropic/claude-fable-5")?.input,
		).toBe(7);
		expect(find({ "*/anthropic/*": oneRate(8) }, "openrouter", "anthropic/claude-fable-5")?.input).toBe(8);
		expect(find({ "*/anthropic/claude-*": oneRate(9) }, "openrouter", "anthropic/claude-fable-5")?.input).toBe(9);
	});

	test("uses the catch-all for a record that names no model", () => {
		expect(find({ "deepseek/*": oneRate(3), "*": oneRate(4) }, null, null)?.input).toBe(4);
	});

	test("returns undefined when nothing matches and rejects a bare key", () => {
		expect(find({ "anthropic/opus-4.5": oneRate(1) }, "deepseek", "deepseek-flash")).toBeUndefined();
		expect(find({}, "deepseek", "deepseek-flash")).toBeUndefined();
		expect(find({ deepseek: oneRate(1) }, "deepseek", "deepseek-flash")).toBeUndefined();
	});

	test("remembers the last match without leaking it to another record", () => {
		const lookup = createRateLookup({ "deepseek/*": oneRate(3), "openai/*": oneRate(5) });
		expect(lookup("deepseek", "deepseek-flash")?.input).toBe(3);
		expect(lookup("deepseek", "deepseek-flash")?.input).toBe(3);
		expect(lookup("openai", "gpt-5")?.input).toBe(5);
		expect(lookup("deepseek", "deepseek-v4-pro")?.input).toBe(3);
	});
});

describe("pricer", () => {
	test("prices a covered model from the dollar table, at peak and off-peak", () => {
		const price = createPricer(usdConfig());
		const peak = price([record({ input: 1_000_000, output: 1_000_000, at: MONDAY_PEAK })]);
		const offPeak = price([record({ input: 1_000_000, output: 1_000_000, at: MONDAY_OFF_PEAK })]);

		expect(peak.cost).toBeCloseTo(1.5);
		expect(offPeak.cost).toBeCloseTo(0.75);
	});

	test("prices the pro model from the dollar table", () => {
		const totals = createPricer(usdConfig())([
			record({ model: "deepseek-v4-pro", input: 1_000_000, output: 1_000_000, at: MONDAY_PEAK }),
		]);
		expect(totals.cost).toBeCloseTo(5.28);
	});

	test("falls back to Pi's recorded dollars for an uncovered model, and only in USD", () => {
		const usd = createPricer(usdConfig())([
			record({ provider: "other", model: "unpriced", recordedCost: 0.4 }),
			record({ input: 1_000_000, recordedCost: 0.25, at: MONDAY_PEAK }),
		]);
		expect(usd.cost).toBeCloseTo(0.4 + 0.3);
		expect(usd.input).toBe(1_000_000);
		expect(createPricer(deepseek())([record({ provider: "other", model: "unpriced", recordedCost: 0.4 })]).cost).toBe(
			0,
		);
	});

	test("bills each token class at its own rate", () => {
		const price = createPricer(
			config({
				rates: { "*": { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, offPeakMultiplier: 1 } },
				peak: { timezone: "UTC", windows: [] },
			}),
		);
		expect(
			price([record({ input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 })]).cost,
		).toBeCloseTo(10);
	});

	test("matches the published DeepSeek example, peak and off-peak", () => {
		const price = createPricer(deepseek());
		const tokens = { input: 1_000_000, output: 1_000_000 };
		expect(price([record({ ...tokens, at: MONDAY_PEAK })]).cost).toBeCloseTo(10);
		expect(price([record({ ...tokens, at: MONDAY_OFF_PEAK })]).cost).toBeCloseTo(5);
	});

	test("prices an undated record at peak and keeps a flat rate flat", () => {
		expect(createPricer(deepseek())([record({ input: 1_000_000 })]).cost).toBeCloseTo(2);
		const flat = config({
			rates: { "deepseek/deepseek-flash": rate },
			peak: { timezone: "UTC", windows: [] },
		});
		expect(createPricer(flat)([record({ input: 1_000_000, at: MONDAY_OFF_PEAK })]).cost).toBeCloseTo(2);
	});

	test("prices DeepSeek and its pro model from the built-in table with no config file", () => {
		const price = createPricer(config());
		const tokens = { input: 1_000_000, output: 1_000_000 };
		expect(price([record({ ...tokens, at: MONDAY_PEAK })]).cost).toBeCloseTo(10);
		expect(price([record({ ...tokens, at: MONDAY_OFF_PEAK })]).cost).toBeCloseTo(5);
		expect(price([record({ input: 1_000_000, cacheRead: 1_000_000, at: MONDAY_PEAK })]).cost).toBeCloseTo(2.04);
		expect(
			price([record({ model: "deepseek-v4-pro", input: 1_000_000, output: 1_000_000, at: MONDAY_PEAK })]).cost,
		).toBeCloseTo(36);
	});

	test("leaves a model with no matching rate out of the total", () => {
		expect(createPricer(config())([record({ provider: "openai", model: "gpt-5", recordedCost: 0.31 })]).cost).toBe(0);
	});

	test("counts the records CNY could not rate, and prices nothing for them", () => {
		const totals = createPricer(config())([
			record({ provider: "anthropic", model: "claude-sonnet-5", recordedCost: 0.42 }),
			record({ input: 1_000_000, at: MONDAY_PEAK }),
		]);
		expect(totals.cost).toBeCloseTo(2);
		expect(totals.unpriced).toBe(1);
	});

	test("names the model behind each unpriced record, as the key that would price it", () => {
		const totals = createPricer(config())([
			record({ provider: "openrouter", model: "anthropic/claude-fable-5", recordedCost: 0.2 }),
			record({ provider: "openrouter", model: "anthropic/claude-fable-5", recordedCost: 0.2 }),
			record({ provider: "openai", model: "gpt-5", recordedCost: 0.3 }),
			// A record the history does not name a side for is priced by a wildcard key.
			record({ provider: null, model: null, recordedCost: 0.1 }),
		]);
		// Most records first, then by key, so a report names the model that costs the most.
		expect(totals.unpricedModels).toEqual([
			{ key: "openrouter/anthropic/claude-fable-5", records: 2 },
			{ key: "*/*", records: 1 },
			{ key: "openai/gpt-5", records: 1 },
		]);
		// The count is the list's sum, so the two can never disagree.
		expect(totals.unpriced).toBe(4);
	});

	test("does not name a model Pi's own amount priced, and does name one it recorded as zero", () => {
		// USD has a fallback, so a priced record is not unpriced; a zero is what Pi records
		// for a model it cannot price, and then nothing priced this record.
		const priced = createPricer(usdConfig())([
			record({ provider: "anthropic", model: "claude-sonnet-5", recordedCost: 0.4 }),
		]);
		expect(priced.unpricedModels).toEqual([]);
		const silent = createPricer(usdConfig())([record({ provider: "local", model: "llama-4", recordedCost: 0 })]);
		expect(silent.unpricedModels).toEqual([{ key: "local/llama-4", records: 1 }]);
		expect(silent.unpriced).toBe(1);
	});

	test("counts nothing when a rate matched, a rate is explicit, or USD falls back", () => {
		expect(createPricer(config())([record({ input: 1_000_000 })]).unpriced).toBe(0);
		const free = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, offPeakMultiplier: 1 };
		expect(createPricer(config({ rates: { "*": free } }))([record({ recordedCost: 5 })]).unpriced).toBe(0);
		// USD adds Pi's recorded amount instead, so the record is priced.
		expect(
			createPricer(usdConfig())([record({ provider: "anthropic", model: "claude-sonnet-5", recordedCost: 0.4 })])
				.unpriced,
		).toBe(0);
	});

	test("honours an explicit zero rate over the recorded cost", () => {
		const free = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, offPeakMultiplier: 1 };
		expect(createPricer(config({ rates: { "*": free } }))([record({ recordedCost: 5 })]).cost).toBe(0);
	});

	test("totals the tokens alongside the cost, including unmatched records", () => {
		const price = createPricer(deepseek());
		const totals = price([
			record({ input: 1_000_000, at: MONDAY_PEAK }),
			record({ provider: "openai", model: "gpt-5", input: 10, output: 5, recordedCost: 0.5 }),
		]);
		expect(totals.input).toBe(1_000_010);
		expect(totals.output).toBe(5);
		expect(totals.cost).toBeCloseTo(2);
	});

	test("totals each token class", () => {
		const totals = createPricer(deepseek())([
			record({ input: 100, output: 50, cacheRead: 25, cacheWrite: 5, at: MONDAY_PEAK }),
		]);
		expect(totals).toMatchObject({ input: 100, output: 50, cacheRead: 25, cacheWrite: 5 });
	});
});
