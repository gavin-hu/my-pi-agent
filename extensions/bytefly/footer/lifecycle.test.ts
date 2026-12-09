import { describe, expect, test } from "bun:test";
import { NOTICE_TYPE } from "../../../lib/host/notice.ts";
import { emit } from "../../../test/helpers/fakes.ts";
import { settleRead, usdPrice, withRegisteredFooter } from "../../../test/helpers/fixtures/footer.ts";
import { createDelegationLedger, MAX_DELEGATION_RECORDS } from "./delegation.ts";
import { NAMED_MODELS, unpricedBody, unpricedNotice } from "./unpriced.ts";

/** An assistant call the built-in CNY table prices, so nothing is left unpriced. */
function deepseekCall(): unknown {
	return {
		type: "message",
		timestamp: "2026-01-05T03:00:00.000Z",
		message: {
			role: "assistant",
			provider: "deepseek",
			model: "deepseek-flash",
			usage: { input: 1_000, output: 0, cacheRead: 0, cacheWrite: 0, cost: { total: 0.01 } },
		},
	};
}

describe("delegation ledger", () => {
	const event = (over: Record<string, unknown> = {}) => ({
		agent: "explorer",
		provider: "anthropic",
		model: "opus-4.5",
		input: 1000,
		output: 200,
		cacheRead: 50,
		cacheWrite: 0,
		recordedCost: 0.02,
		at: 1_700_000_000_000,
		exitCode: 0,
		...over,
	});

	test("keeps the pricing inputs of each finished run", () => {
		const ledger = createDelegationLedger();
		ledger.note(event());

		expect(ledger.runs()).toBe(1);
		expect(ledger.records()).toEqual([
			{
				provider: "anthropic",
				model: "opus-4.5",
				input: 1000,
				output: 200,
				cacheRead: 50,
				cacheWrite: 0,
				recordedCost: 0.02,
				at: 1_700_000_000_000,
				isAssistant: true,
			},
		]);
	});

	test("advances the version on every noted run, so a reader can re-price", () => {
		const ledger = createDelegationLedger();
		expect(ledger.version()).toBe(0);
		ledger.note(event());
		ledger.note(event());
		expect(ledger.version()).toBe(2);
	});

	test("ignores a payload it cannot price", () => {
		const ledger = createDelegationLedger();
		for (const bad of [null, undefined, "event", 42, {}, { agent: "  " }, { agent: "explorer", input: "many" }]) {
			ledger.note(bad);
		}
		expect(ledger.runs()).toBe(0);
		expect(ledger.records()).toEqual([]);
		expect(ledger.version()).toBe(0);
	});

	test("keeps counting past the retention window and keeps the newest runs", () => {
		const ledger = createDelegationLedger();
		for (let index = 0; index < MAX_DELEGATION_RECORDS + 5; index++) ledger.note(event({ input: index }));

		expect(ledger.runs()).toBe(MAX_DELEGATION_RECORDS + 5);
		const records = ledger.records();
		expect(records).toHaveLength(MAX_DELEGATION_RECORDS);
		expect(records[0]?.input).toBe(5);
		expect(records.at(-1)?.input).toBe(MAX_DELEGATION_RECORDS + 4);
	});

	test("keeps a null provider, model, or timestamp as null, not invented", () => {
		const ledger = createDelegationLedger();
		ledger.note(event({ provider: null, model: null, at: null }));
		expect(ledger.records()[0]).toMatchObject({ provider: null, model: null, at: null });
	});

	test("reset forgets everything", () => {
		const ledger = createDelegationLedger();
		ledger.note(event());
		ledger.reset();
		expect(ledger.runs()).toBe(0);
		expect(ledger.records()).toEqual([]);
		expect(ledger.version()).toBe(0);
	});
});

describe("the unpriced notice", () => {
	const models = [
		{ key: "openrouter/anthropic/claude-fable-5", records: 2 },
		{ key: "openai/gpt-5", records: 1 },
	];

	test("names the models, counts the records, and offers both fixes", () => {
		const notice = unpricedNotice(models);
		expect(notice.content).toContain("3 records have no rate");
		expect(notice.content).toContain("openrouter/anthropic/claude-fable-5, openai/gpt-5");
		expect(notice.content).toContain("USD");
		expect(notice.content).toContain("price.rates");
		// The transcript card carries one item per model, with its record count.
		expect(notice.details.items).toEqual([
			{ label: "openrouter/anthropic/claude-fable-5", detail: "2 records" },
			{ label: "openai/gpt-5", detail: "1 record" },
		]);
	});

	test("counts what it does not name", () => {
		const many = Array.from({ length: NAMED_MODELS + 2 }, (_, index) => ({ key: `p/m${index}`, records: 1 }));
		expect(unpricedNotice(many).content).toContain(`+2 more`);
		expect(unpricedNotice(many).details.items).toHaveLength(NAMED_MODELS);
	});

	test("says one record in the singular, and the body leads with the first key", () => {
		expect(unpricedNotice([{ key: "a/b", records: 1 }]).content).toContain("1 record has");
		expect(unpricedBody(models)).toBe(
			"3 records with no rate · openrouter/anthropic/claude-fable-5 · use USD or add price.rates",
		);
	});
});

describe("registerFooter lifecycle", () => {
	test("installs the footer on session start and clears it on shutdown in tui mode", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			expect(h.footers).toHaveLength(1);

			await h.stop();
			expect(h.footers.at(-1)).toBeUndefined();
		});
	});

	test("installs nothing outside tui mode", async () => {
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.footers).toEqual([]);
				await h.stop();
				expect(h.footers).toEqual([]);
			},
			{ mode: "print" },
		);
	});

	test("re-installs the footer when the session tree changes", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			await h.tree();
			expect(h.footers).toHaveLength(2);
		});
	});

	test("prices a finished child run in the footer roll-up", async () => {
		const price = { rates: { "anthropic/opus-4.5": { input: 2 } } };
		await withRegisteredFooter(price, async (h) => {
			await h.start();
			h.subagent({
				agent: "explorer",
				provider: "anthropic",
				model: "opus-4.5",
				input: 1_000_000,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				recordedCost: 0,
				at: null,
				exitCode: 0,
			});

			expect(h.render().join("\n")).toContain("↳1 · ¥2.00");
		});
	});

	test("forgets the child ledger at a new session start", async () => {
		const price = { rates: { "anthropic/opus-4.5": { input: 2 } } };
		await withRegisteredFooter(price, async (h) => {
			await h.start();
			h.subagent({
				agent: "explorer",
				provider: "anthropic",
				model: "opus-4.5",
				input: 1_000_000,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				recordedCost: 0,
				at: null,
				exitCode: 0,
			});
			expect(h.render().join("\n")).toContain("↳1");

			await h.start();
			expect(h.render().join("\n")).not.toContain("↳");
		});
	});
});

describe("registerFooter unpriced records", () => {
	test("names the records CNY could not price, once, with both fixes", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			h.render();
			await h.settle();

			expect(h.messages).toHaveLength(1);
			const notice = h.messages[0]?.message;
			expect(notice.customType).toBe(NOTICE_TYPE);
			expect(notice.details.title).toBe("Records with no rate");
			expect(notice.details.severity).toBe("info");
			// The model, not a bare count: the key is what a reader acts on.
			expect(notice.details.items).toEqual([{ label: "anthropic/opus-4.5", detail: "1 record" }]);
			expect(notice.content).toContain("price.currency.code");
			expect(notice.content).toContain("price.rates");
			expect(h.bodies).toEqual(["1 record with no rate · anthropic/opus-4.5 · use USD or add price.rates"]);
		});
	});

	test("stays silent after the first notice, including across a session-tree change", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			h.render();
			await h.settle();
			await h.tree();
			h.render();
			await h.settle();

			expect(h.messages).toHaveLength(1);
			expect(h.bodies).toHaveLength(1);
		});
	});

	test("warns again in a new session", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			h.render();
			await h.settle();
			await h.start();
			h.render();
			await h.settle();

			expect(h.messages).toHaveLength(2);
		});
	});

	test("stays silent when every record is priced: DeepSeek in CNY, anything in USD", async () => {
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				h.render();
				await h.settle();
				expect(h.messages).toEqual([]);
			},
			{ entries: [deepseekCall()] },
		);

		// USD adds Pi's recorded amount for any model, so nothing is unpriced.
		await withRegisteredFooter(usdPrice(), async (h) => {
			await h.start();
			h.render();
			await h.settle();
			expect(h.messages).toEqual([]);
		});
	});

	test("checks nothing before a frame has priced the session", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			await h.settle();
			expect(h.messages).toEqual([]);
		});
	});
});
