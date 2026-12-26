/**
 * The notice for records nothing could price: one sentence naming the keys, the
 * one-line OS body, and the count wording the report shares.
 */

import { describe, expect, test } from "bun:test";
import { NAMED_MODELS, recordsText, unpricedBody, unpricedNotice } from "./unpriced.ts";
import type { UnpricedModel } from "./types.ts";

function model(key: string, records: number): UnpricedModel {
	return { key, records };
}

describe("recordsText", () => {
	test("is singular for one and plural otherwise", () => {
		expect(recordsText(1)).toBe("1 record");
		expect(recordsText(0)).toBe("0 records");
		expect(recordsText(3)).toBe("3 records");
	});
});

describe("unpricedNotice", () => {
	test("names the keys, the count and both fixes", () => {
		const notice = unpricedNotice([model("a/b", 2), model("c/d", 1)]);
		expect(notice.display).toBe(true);
		expect(notice.details.title).toBe("Records with no rate");
		expect(notice.content).toContain("3 records have no rate, so they are not in this total: a/b, c/d.");
		expect(notice.content).toContain("Switch `price.currency.code` to USD");
		expect(notice.content).toContain("add `price.rates` entries for those keys.");
		expect((notice.details.items ?? []).map((row) => [row.label, row.detail])).toEqual([
			["a/b", "2 records"],
			["c/d", "1 record"],
		]);
	});

	test("says one record in the singular", () => {
		const notice = unpricedNotice([model("a/b", 1)]);
		expect(notice.content).toContain("1 record has no rate, so it is not in this total: a/b.");
	});

	test("names the first keys and counts the rest", () => {
		const models = Array.from({ length: NAMED_MODELS + 2 }, (_, index) => model(`m${index}/x`, 1));
		const notice = unpricedNotice(models);
		expect(notice.content).toContain(`m0/x, m1/x, m2/x +2 more`);
		expect(notice.details.items).toHaveLength(NAMED_MODELS);
	});
});

describe("unpricedBody", () => {
	test("carries the count, the first key and the fix on one line", () => {
		expect(unpricedBody([model("a/b", 2), model("c/d", 1)])).toBe(
			"3 records with no rate · a/b · use USD or add price.rates",
		);
		expect(unpricedBody([model("a/b", 1)])).toBe("1 record with no rate · a/b · use USD or add price.rates");
	});
});
