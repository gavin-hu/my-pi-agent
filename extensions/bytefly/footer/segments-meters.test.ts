import { describe, expect, test } from "bun:test";
import { fakeTheme, makeRecordingTheme } from "../../../test/helpers/fakes.ts";
import { fullSnapshot, usageOf } from "../../../test/helpers/fixtures/footer.ts";
import { CONFIG } from "./config.ts";
import {
	cacheSegment,
	contextSegment,
	costSegment,
	delegationSegment,
	modelSegment,
	thinkingSegment,
	tokensSegment,
	windowSegment,
} from "./render/segments.ts";

describe("the state row's meters", () => {
	test("steps the context gauge down through its widths and colors by severity", () => {
		const segment = contextSegment(fullSnapshot(), fakeTheme);
		expect(segment.forms).toHaveLength(4);
		expect(segment.forms[0]).toContain("62%");
		expect(segment.forms[0]).toContain("▰");
		expect(segment.forms[3]).toBe("62%");

		const unknown = contextSegment(
			fullSnapshot({ context: { tokens: null, contextWindow: 200000, percent: null } }),
			fakeTheme,
		);
		expect(unknown.forms).toEqual(["?"]);

		const theme = makeRecordingTheme();
		contextSegment(fullSnapshot({ context: { tokens: 190000, contextWindow: 200000, percent: 95 } }), theme);
		expect(theme.calls).toContainEqual(["error", "95%"]);
	});

	test("gives the meter the one weight above every fact", () => {
		// The ladder is decoration around a number that never drops: `reduceOnce` spends the
		// highest weight first, so this is the one weight above `cache`'s 5.
		expect(contextSegment(fullSnapshot(), fakeTheme).weight).toBe(CONFIG.gaugeShape);
		expect(CONFIG.gaugeShape).toBeGreaterThan(5);
	});

	test("shows the context window only when it is known", () => {
		expect(
			windowSegment(fullSnapshot({ context: { tokens: null, contextWindow: 0, percent: null } }), fakeTheme),
		).toBeNull();
		expect(windowSegment(fullSnapshot(), fakeTheme)?.forms).toEqual(["/200k"]);
	});

	test("shows the session cost in the configured currency", () => {
		expect(costSegment(fullSnapshot({ usage: usageOf() }), fakeTheme)).toBeNull();
		expect(costSegment(fullSnapshot(), fakeTheme)?.forms).toEqual(["$0.31"]);
		expect(costSegment(fullSnapshot({ currency: { code: "CNY", decimals: 2 } }), fakeTheme)?.forms).toEqual(["¥0.31"]);
		// What the session spent is a reading, not a warning: the count of records nothing could
		// price is a separate segment on the identity line, so this one never wears `warn`.
		const theme = makeRecordingTheme();
		costSegment(fullSnapshot(), theme);
		expect(theme.calls).toContainEqual(["muted", "$0.31"]);
	});

	test("rolls up the child runs beside the session cost", () => {
		const zero = usageOf();
		expect(delegationSegment(fullSnapshot(), fakeTheme)).toBeNull();

		const segment = delegationSegment(
			fullSnapshot({
				delegation: { runs: 3, usage: { ...zero, input: 4000, cost: 0.12 } },
				currency: { code: "CNY", decimals: 2 },
			}),
			fakeTheme,
		);
		expect(segment?.forms).toEqual(["↳3 · ¥0.12", "↳ ¥0.12", "↳3", "↳"]);

		const unpriced = delegationSegment(
			fullSnapshot({ delegation: { runs: 2, usage: zero }, currency: { code: "CNY", decimals: 2 } }),
			fakeTheme,
		);
		expect(unpriced?.forms).toEqual(["↳2 · ¥0.00", "↳ ¥0.00", "↳2", "↳"]);
	});

	test("omits zero token directions and the whole meter when empty", () => {
		expect(tokensSegment(fullSnapshot({ usage: usageOf() }), fakeTheme)).toBeNull();
		expect(tokensSegment(fullSnapshot({ usage: usageOf({ input: 42000 }) }), fakeTheme)?.forms).toEqual(["↑42k"]);
	});

	test("shows cache tokens and a hit rate only when something was cached", () => {
		const cached = cacheSegment(
			fullSnapshot({
				usage: usageOf({ cacheRead: 96000 }),
				cacheHitRate: 87,
			}),
			fakeTheme,
		);
		expect(cached?.forms).toEqual(["R96k CH 87%"]);

		const noRate = cacheSegment(
			fullSnapshot({
				usage: usageOf({ cacheRead: 96000 }),
				cacheHitRate: null,
			}),
			fakeTheme,
		);
		expect(noRate?.forms).toEqual(["R96k"]);

		expect(
			cacheSegment(
				fullSnapshot({
					usage: usageOf({ input: 100 }),
					cacheHitRate: 0,
				}),
				fakeTheme,
			),
		).toBeNull();
	});

	test("qualifies the model with its provider only when there are several", () => {
		expect(modelSegment(fullSnapshot({ model: undefined }), fakeTheme).forms).toEqual(["no model"]);
		expect(modelSegment(fullSnapshot({ providerCount: 1 }), fakeTheme).forms).toEqual(["opus-4.5", "opus-4.5"]);
		expect(modelSegment(fullSnapshot({ providerCount: 2 }), fakeTheme).forms).toEqual([
			"(anthropic) opus-4.5",
			"opus-4.5",
		]);
	});

	test("does not repeat a provider its model id already names", () => {
		const deepseek = fullSnapshot({
			providerCount: 2,
			model: { id: "deepseek-v4-pro", provider: "deepseek", reasoning: true },
		});
		expect(modelSegment(deepseek, fakeTheme).forms).toEqual(["deepseek-v4-pro", "deepseek-v4-pro"]);

		// A provider the id does not name still earns its parenthetical.
		const routed = fullSnapshot({
			providerCount: 2,
			model: { id: "gpt-5", provider: "azure", reasoning: true },
		});
		expect(modelSegment(routed, fakeTheme).forms[0]).toBe("(azure) gpt-5");
	});

	test("shows the thinking level for a reasoning model only, as a faint word", () => {
		expect(
			thinkingSegment(fullSnapshot({ model: { id: "gpt-4o", provider: "openai", reasoning: false } }), fakeTheme),
		).toBeNull();

		// A setting beside the model's name, not a scale: one subordinate ink, not seven theme tokens.
		const theme = makeRecordingTheme();
		const off = thinkingSegment(fullSnapshot({ thinkingLevel: null }), theme);
		expect(off?.forms).toEqual(["off"]);
		expect(theme.calls).toContainEqual(["dim", "off"]);

		const high = makeRecordingTheme();
		thinkingSegment(fullSnapshot(), high);
		expect(high.calls).toContainEqual(["dim", "high"]);
	});

	test("colors a missing model as muted and the model as accent", () => {
		const missing = makeRecordingTheme();
		modelSegment(fullSnapshot({ model: undefined }), missing);
		expect(missing.calls).toContainEqual(["muted", "no model"]);

		const model = makeRecordingTheme();
		modelSegment(fullSnapshot(), model);
		expect(model.calls).toContainEqual(["accent", "opus-4.5"]);
	});
});
