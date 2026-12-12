import { afterAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir, withAgentDir } from "../../../../../test/helpers/env.ts";
import { writeConfig } from "../../../../../test/helpers/fixtures/footer.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import {
	DEFAULT_BYTEFLY_CONFIG,
	DEFAULT_RATES,
	DEFAULT_RATES_USD,
	loadByteflyConfig,
	normalizeByteflyConfig,
	PRICE_VERIFIED_AT,
} from "./price/config.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

function writeProjectConfig(cwd: string, price: Record<string, unknown>): void {
	writeConfig(join(cwd, ".pi"), "bytefly.json", { price });
}

describe("price config", () => {
	test("returns the base for a missing object", () => {
		expect(normalizeByteflyConfig(undefined, DEFAULT_BYTEFLY_CONFIG)).toEqual(DEFAULT_BYTEFLY_CONFIG);
	});

	test("yields the defaults for garbage instead of throwing", () => {
		expect(normalizeByteflyConfig({ currency: "¥", rates: [], peak: 7 }, DEFAULT_BYTEFLY_CONFIG)).toEqual(
			DEFAULT_BYTEFLY_CONFIG,
		);
		expect(
			normalizeByteflyConfig(
				{ currency: { decimals: "x" }, rates: { "a/b": "cheap" }, peak: { timezone: [], windows: "all" } },
				DEFAULT_BYTEFLY_CONFIG,
			),
		).toEqual(DEFAULT_BYTEFLY_CONFIG);
	});

	test("ignores unknown keys", () => {
		expect(normalizeByteflyConfig({ bar: { width: 12 } }, DEFAULT_BYTEFLY_CONFIG)).toEqual(DEFAULT_BYTEFLY_CONFIG);
	});

	test("reads and clamps the currency precision", () => {
		expect(normalizeByteflyConfig({ currency: { decimals: 9 } }, DEFAULT_BYTEFLY_CONFIG).currency).toEqual({
			code: "CNY",
			decimals: 4,
		});
		expect(normalizeByteflyConfig({ currency: { decimals: -1 } }, DEFAULT_BYTEFLY_CONFIG).currency).toEqual({
			code: "CNY",
			decimals: 0,
		});
	});

	test("switches the algorithm with the currency code and supplies its defaults", () => {
		expect(normalizeByteflyConfig({ currency: { code: "usd" } }, DEFAULT_BYTEFLY_CONFIG).currency).toEqual({
			code: "USD",
			decimals: 3,
		});
		expect(normalizeByteflyConfig({ currency: { code: "USD", decimals: 2 } }, DEFAULT_BYTEFLY_CONFIG).currency).toEqual(
			{ code: "USD", decimals: 2 },
		);
		expect(normalizeByteflyConfig({ currency: { code: "EUR" } }, DEFAULT_BYTEFLY_CONFIG).currency.code).toBe("CNY");
	});

	test("a project currency code supplies the new currency's precision", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		writeProjectConfig(cwd, { currency: { code: "USD" } });
		await withAgentDir((agentDir) => {
			writeConfig(agentDir, "bytefly.json", { price: { currency: { decimals: 0 } } });
			expect(loadByteflyConfig(cwd).currency).toEqual({ code: "USD", decimals: 3 });
		}, "bytefly-price-agent-");
	});

	test("keeps the fractional rates and clamps the bounds", () => {
		const normalized = normalizeByteflyConfig(
			{ rates: { "a/b": { input: 0.006, output: -5, offPeakMultiplier: 2 } } },
			DEFAULT_BYTEFLY_CONFIG,
		);
		expect(normalized.rates["a/b"]).toEqual({
			input: 0.006,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			offPeakMultiplier: 1,
		});
	});

	test("drops a rate entry that states no rate at all", () => {
		expect(normalizeByteflyConfig({ rates: { "a/b": {}, "c/d": 5 } }, DEFAULT_BYTEFLY_CONFIG).rates).toEqual(
			DEFAULT_RATES,
		);
	});

	test("replaces a built-in rate without disturbing the others", () => {
		const normalized = normalizeByteflyConfig(
			{ rates: { "deepseek/deepseek-flash": { input: 1 } } },
			DEFAULT_BYTEFLY_CONFIG,
		);
		expect(normalized.rates["deepseek/deepseek-flash"]?.input).toBe(1);
		expect(normalized.rates["deepseek/deepseek-flash"]?.output).toBe(0);
		expect(normalized.rates["deepseek/deepseek-v4-pro"]).toEqual(DEFAULT_RATES["deepseek/deepseek-v4-pro"]);
	});

	test("drops a schedule stated in an unknown zone", () => {
		const normalized = normalizeByteflyConfig(
			{ peak: { timezone: "Mars/Olympus", windows: [{ from: "09:00", to: "12:00" }] } },
			DEFAULT_BYTEFLY_CONFIG,
		);
		expect(normalized.peak).toEqual({ timezone: "Asia/Shanghai", windows: [] });
	});

	test("keeps only the well-formed windows", () => {
		const normalized = normalizeByteflyConfig(
			{
				peak: {
					timezone: "Asia/Shanghai",
					windows: [{ from: "09:00", to: "12:00" }, { from: "9:5", to: "12:00" }, "nope"],
				},
			},
			DEFAULT_BYTEFLY_CONFIG,
		);
		expect(normalized.peak.timezone).toBe("Asia/Shanghai");
		expect(normalized.peak.windows).toEqual([{ days: [1, 2, 3, 4, 5, 6, 7], from: 540, to: 720 }]);
	});

	test("prices DeepSeek in yuan with no file at all", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		await withAgentDir(() => {
			const loaded = loadByteflyConfig(cwd);
			expect(loaded.currency).toEqual({ code: "CNY", decimals: 2 });
			expect(loaded.rates["deepseek/deepseek-flash"]).toEqual(DEFAULT_RATES["deepseek/deepseek-flash"]);
			expect(loaded.peak.timezone).toBe("Asia/Shanghai");
			expect(loaded.peak.windows).toHaveLength(2);
		}, "bytefly-price-agent-");
	});

	test("layers the global file, then the project file over it", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		writeProjectConfig(cwd, { currency: {} });
		await withAgentDir((agentDir) => {
			writeConfig(agentDir, "bytefly.json", { price: { currency: { decimals: 3 } } });
			expect(loadByteflyConfig(cwd).currency).toEqual({ code: "CNY", decimals: 3 });
		}, "bytefly-price-agent-");
	});

	test("merges rates key by key, the project file replacing a shared key", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		writeProjectConfig(cwd, { rates: { shared: { input: 1 }, "only-project": { input: 3 } } });
		await withAgentDir((agentDir) => {
			writeConfig(agentDir, "bytefly.json", {
				price: { rates: { shared: { input: 2, output: 5 }, "only-global": { input: 7 } } },
			});
			const loaded = loadByteflyConfig(cwd);
			expect(loaded.rates.shared).toEqual({
				input: 1,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				offPeakMultiplier: 1,
			});
			expect(loaded.rates["only-global"]?.input).toBe(7);
			expect(loaded.rates["only-project"]?.input).toBe(3);
		}, "bytefly-price-agent-");
	});

	test("keeps the global windows when a project file only overrides the zone", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		writeProjectConfig(cwd, { peak: { timezone: "UTC" } });
		await withAgentDir((agentDir) => {
			writeConfig(agentDir, "bytefly.json", {
				price: { peak: { timezone: "Asia/Shanghai", windows: [{ from: "09:00", to: "12:00" }] } },
			});
			const loaded = loadByteflyConfig(cwd);
			expect(loaded.peak.timezone).toBe("UTC");
			expect(loaded.peak.windows).toHaveLength(1);
		}, "bytefly-price-agent-");
	});

	test("replaces the windows when a project file states them", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		writeProjectConfig(cwd, { peak: { windows: [{ from: "09:00", to: "12:00" }] } });
		await withAgentDir((agentDir) => {
			writeConfig(agentDir, "bytefly.json", {
				price: { peak: { timezone: "UTC", windows: [{ from: "10:00", to: "11:00" }] } },
			});
			expect(loadByteflyConfig(cwd).peak.windows).toEqual([{ days: [1, 2, 3, 4, 5, 6, 7], from: 540, to: 720 }]);
		}, "bytefly-price-agent-");
	});

	test("ignores a malformed file", async () => {
		const cwd = scratchDir(temps, "bytefly-price-cwd-");
		writeConfig(join(cwd, ".pi"), "bytefly.json", { price: {} });
		writeFileSync(join(cwd, ".pi", "bytefly.json"), "{ not json");
		await withAgentDir(() => {
			expect(loadByteflyConfig(cwd)).toEqual(DEFAULT_BYTEFLY_CONFIG);
		}, "bytefly-price-agent-");
	});

	test("a USD document gets the dollar table without stating one", () => {
		const usd = normalizeByteflyConfig({ currency: { code: "USD" } }, DEFAULT_BYTEFLY_CONFIG);
		expect(usd.rates["deepseek/deepseek-flash"]?.input).toBe(0.3);
		expect(usd.rates["deepseek/deepseek-v4-pro"]?.output).toBe(3.96);
		expect(usd.currency.decimals).toBe(3);
		expect(DEFAULT_RATES_USD["deepseek/deepseek-flash"]?.output).toBe(1.2);
	});

	test("switching the code does not reinterpret a hand-written table", () => {
		const cny = normalizeByteflyConfig({ rates: { "acme/model": { input: 7, output: 7 } } }, DEFAULT_BYTEFLY_CONFIG);
		const usd = normalizeByteflyConfig({ currency: { code: "USD" } }, cny);

		expect(usd.rates["acme/model"]).toBeUndefined();
		expect(usd.rates["deepseek/deepseek-flash"]?.input).toBe(0.3);
	});

	test("rates stated with the code merge over that currency's table", () => {
		const usd = normalizeByteflyConfig(
			{ currency: { code: "USD" }, rates: { "deepseek/deepseek-flash": { output: 9 } } },
			DEFAULT_BYTEFLY_CONFIG,
		);

		expect(usd.rates["deepseek/deepseek-flash"]?.output).toBe(9);
		expect(usd.rates["deepseek/deepseek-flash"]?.input).toBe(0);
		expect(usd.rates["deepseek/deepseek-v4-pro"]?.input).toBe(1.32);
	});

	test("pins a real calendar date for the checked tariff", () => {
		expect(PRICE_VERIFIED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		const [year, month, day] = PRICE_VERIFIED_AT.split("-").map(Number) as [number, number, number];
		const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
		const lengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
		expect(month).toBeGreaterThanOrEqual(1);
		expect(month).toBeLessThanOrEqual(12);
		expect(day).toBeGreaterThanOrEqual(1);
		expect(day).toBeLessThanOrEqual(lengths[month - 1] as number);
	});
});
