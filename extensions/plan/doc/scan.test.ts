/**
 * The one scanner: fences, headings, sections, items and attributes, each rule once.
 *
 * The cases that matter here are the ones the five modules disagreed about — a fence's length,
 * where a section ends, what a list item is, what a trailing attribute is — because those are
 * the places a fold can look green and read two ways.
 */

import { describe, expect, test } from "bun:test";
import {
	attributeOf,
	consideredOf,
	itemsOf,
	lineAttributeOf,
	normalizeHeadingText,
	scanDoc,
	sectionText,
	sectionKeys,
	sectionRange,
} from "./scan.ts";

describe("the fence rule", () => {
	test("closes only on a run as long as its opener, so an inner fence stays inside", () => {
		const plan = ["````markdown", "```ts", "# not a heading", "```", "````", "## After"].join("\n");

		// The inner three-backtick fence does not close the four-backtick one, so the heading
		// between them is content, and only the heading after the block is a heading.
		expect(scanDoc(plan).headings.map((heading) => heading.title)).toEqual(["After"]);
	});

	test("closes a fence that is longer than its opener", () => {
		expect(scanDoc(["```", "text", "`````", "## After"].join("\n")).headings).toHaveLength(1);
	});

	test("keeps a heading inside a fence out of the outline", () => {
		expect(
			scanDoc(["# Plan", "```sh", "# comment", "```", "## After"].join("\n")).headings.map((h) => h.title),
		).toEqual(["Plan", "After"]);
	});
});

describe("the sections", () => {
	const plan = [
		"# Title",
		"",
		"before",
		"## Goal & Non-Goals",
		"it lands",
		"### Details",
		"deep",
		"## Context & Reference Patterns",
		"why",
	].join("\n");

	test("splits at any heading, with the preamble first only when it says something", () => {
		const scan = scanDoc(plan).sections;

		expect(scan.map((section) => section.title)).toEqual([
			"Title",
			"Goal & Non-Goals",
			"Details",
			"Context & Reference Patterns",
		]);
	});

	test("drops an empty preamble", () => {
		expect(scanDoc(["# Title", "## Goal & Non-Goals", "it lands"].join("\n")).sections.map((s) => s.title)).toEqual([
			"Title",
			"Goal & Non-Goals",
		]);
	});

	test("ends a prose section at the next heading of any level", () => {
		expect(sectionText(plan, "Goal & Non-Goals")).toBe("it lands");
	});

	test("reads through a deeper heading when the caller asks for it, which is the step list's rule", () => {
		expect(sectionText(plan, "Goal & Non-Goals", { throughDeeper: true })).toBe("it lands\n### Details\ndeep");
		expect(sectionRange(plan, "Title", { throughDeeper: true })).toEqual({ start: 0, end: plan.split("\n").length });
	});

	test("matches a title the way every reader does, markup and case ignored", () => {
		const marked = ["## **Outcome**", "it lands"].join("\n");

		expect(sectionText(marked, "outcome")).toBe("it lands");
		expect(sectionText(marked, "Nothing")).toBeUndefined();
	});

	test("keys a repeated heading by which occurrence it is", () => {
		const repeated = scanDoc(["## Notes", "a", "## Notes", "b"].join("\n")).sections;

		expect(sectionKeys(repeated)).toEqual(["0\u0000Notes", "1\u0000Notes"]);
	});
});

describe("the list items", () => {
	test("reads a bullet, a number and a checkbox, in the order the plan writes them", () => {
		const items = itemsOf(["", "- one", "2. two", "* [x] three", ""].join("\n"));

		expect(items.map((item) => `${item.text}:${item.status}`)).toEqual([
			"one:pending",
			"two:pending",
			"three:completed",
		]);
	});

	test("folds a deeper line into the item above it, so a wrapped step reads whole", () => {
		const items = itemsOf(["", "- one", "  with its tail", "- two", ""].join("\n"));

		expect(items.map((item) => item.text)).toEqual(["one with its tail", "two"]);
		expect(items[0]?.raw).toBe("one");
	});

	test("ends an item at a blank line, a heading, or a shallow line", () => {
		const items = itemsOf(["", "- one", "", "  not its tail", "", "- two"].join("\n"));

		expect(items.map((item) => item.text)).toEqual(["one", "two"]);
	});

	test("counts a tab as the one character it is, and treats the shallowest level as the list", () => {
		const plan = ["", "\t- tabbed", "- flush", "  - nested"].join("\n");

		// Every item, nested ones included...
		expect(scanDoc(plan).items.map((item) => item.indent)).toEqual([1, 0, 2]);
		// ...and the top level a caller reads as the list.
		expect(itemsOf(plan).map((item) => item.text)).toEqual(["flush"]);
	});

	test("hides a list inside a fence", () => {
		expect(itemsOf(["", "```yaml", "- name: foo", "```", "- real"].join("\n")).map((item) => item.text)).toEqual([
			"real",
		]);
	});

	test("drops an item whose text is only a checkbox and a done marker", () => {
		expect(itemsOf(["", "- [ ] [DONE:2]"].join("\n"))).toEqual([]);
	});

	test("treats either marker as done, and strips both from the text", () => {
		const items = itemsOf(["", "- [x] shipped", "- [ ] done [DONE:1]", "- plain"].join("\n"));

		expect(items.map((item) => `${item.text}:${item.status}`)).toEqual([
			"shipped:completed",
			"done:completed",
			"plain:pending",
		]);
	});
});

describe("a trailing attribute", () => {
	test("reads a command, a bare word, and a reason, on any of the three dashes", () => {
		expect(attributeOf("the suite passes — run: `bun test`")).toEqual({
			text: "the suite passes",
			key: "run",
			value: "`bun test`",
		});
		expect(attributeOf("the screen reads well – judged")).toEqual({ text: "the screen reads well", key: "judged" });
		expect(attributeOf("one answer - because two drift")).toEqual({
			text: "one answer",
			key: "because",
			value: "two drift",
		});
	});

	test("says nothing about a line that carries none", () => {
		expect(attributeOf("the suite passes")).toBeUndefined();
	});
});

describe("an attribute that opens its line", () => {
	test("reads a kind line's key and value, with no words before it", () => {
		expect(lineAttributeOf("— keeps: `bun test` · all green → all green")).toEqual({
			text: "",
			key: "keeps",
			value: "`bun test` · all green → all green",
		});
	});

	test("takes any dash a person types", () => {
		expect(lineAttributeOf("- reproduces: it fails now")).toEqual({
			text: "",
			key: "reproduces",
			value: "it fails now",
		});
		expect(lineAttributeOf("— judged")).toEqual({ text: "", key: "judged" });
	});

	test("answers a key whose body is missing with no value, which is not the same as no attribute", () => {
		expect(lineAttributeOf("— keeps:")).toEqual({ text: "", key: "keeps" });
	});

	test("hands a trailing attribute to the reader that already reads it", () => {
		expect(lineAttributeOf("the suite passes — run: `bun test`")).toEqual({
			text: "the suite passes",
			key: "run",
			value: "`bun test`",
		});
	});

	test("says nothing about a line that carries none", () => {
		expect(lineAttributeOf("It still works.")).toBeUndefined();
	});
});

describe("one Considered line", () => {
	test("splits the choice, the alternative and the reason", () => {
		expect(consideredOf("one table over two maps — because two maps drift")).toEqual({
			chose: "one table",
			over: "two maps",
			because: "two maps drift",
		});
		expect(consideredOf("one table — because two maps drift")).toEqual({
			chose: "one table",
			because: "two maps drift",
		});
	});

	test("keeps a line that gives no reason, rather than inventing an empty one", () => {
		expect(consideredOf("one table")).toEqual({ chose: "one table" });
	});
});

describe("a heading's label", () => {
	test("drops inline markup and collapses the spacing", () => {
		expect(normalizeHeadingText("  **Outcome**  and   `Context`  ")).toBe("Outcome and Context");
	});
});
