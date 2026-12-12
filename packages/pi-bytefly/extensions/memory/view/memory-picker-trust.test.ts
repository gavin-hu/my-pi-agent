/**
 * Who a picker may touch: an untrusted project is read-only, and the screen says so.
 *
 * Its own suite because these cases are about the trust gate rather than about rendering one list:
 * what is hidden, what a write targets, and which scopes the strip is allowed to offer.
 */

import { describe, expect, test } from "bun:test";
import { pickerOver } from "../../../../../test/helpers/fixtures/memory.ts";

describe("MemoryPickerComponent trust", () => {
	test("hides project notes and targets global when untrusted", () => {
		const h = pickerOver({ project: ["secret"], global: ["ok"], trusted: false });

		expect(h.text()).not.toContain("secret");
		expect(h.text()).toContain("ok");
		expect(h.text()).toContain("project untrusted");
	});

	test("adds to global when untrusted", () => {
		const h = pickerOver({ trusted: false });

		h.input("a");

		expect(h.text()).toContain("Add global");
	});

	test("offers no Project tab untrusted, and names the store it cannot read", () => {
		const h = pickerOver({ project: ["secret"], global: ["ok"], trusted: false });

		// The tab is absent rather than disabled: a scope that lands on a list it cannot fill is one
		// more way to say nothing. The reason it is missing is not a scope either, so the rule above
		// the strip says it — where a narrow row drops the sentence whole instead of dropping it
		// before it drops a count.
		const [rule] = h.text().split("\n");
		expect(rule).toContain("Memory · All");
		expect(rule).toContain("project untrusted");
		expect(h.text()).toContain("All 1 · Global 1");
		expect(h.text()).not.toContain("Project 1");
		h.input("\t");
		expect(h.text()).toContain("Memory · Global");
		expect(h.text()).toContain("❯ ok");
		expect(h.text()).not.toContain("secret");
		h.input("\t");
		expect(h.text()).toContain("Memory · All");
	});
});
