/**
 * A plan's words, for a digest that must survive progress.
 *
 * These are the exclusions a signature depends on: the ledger, a schema-1 promise block, a checkbox
 * and a `[DONE:n]` marker, and a soft wrap are none of them the author's words; a paragraph break,
 * a fence's indentation and one changed word are.
 */

import { describe, expect, test } from "bun:test";
import { planTextDigest, planWords } from "./text.ts";

describe("planWords", () => {
	test("drops the ledger comment at the end of a stored plan", () => {
		expect(planWords('# Plan\n\nThe words.\n\n<!-- __PLAN_LEDGER__ {"revision":1} -->\n')).toBe("# Plan\n\nThe words.");
	});

	test("keeps prose after an ordinary body comment, stripping only the ledger frame", () => {
		const body = '# Plan\n\n<!-- aside -->\n\nAfter words.\n\n<!-- __PLAN_LEDGER__ {"revision":1} -->\n';
		expect(planWords(body)).toContain("After words.");
	});

	test("drops a schema-1 promise block before the body", () => {
		expect(planWords("---\nrevision: 1\n---\n\n# Plan\n\nBody.\n")).toBe("# Plan\n\nBody.");
	});

	test("drops a checkbox, and keeps a `[DONE:n]` because it is words", () => {
		expect(planWords("- [x] Add the bucket [DONE:1]\n- [ ] Wire it\n")).toBe("- Add the bucket [DONE:1]\n\n- Wire it");
	});

	test("folds a soft wrap but keeps a paragraph break", () => {
		expect(planWords("One sentence\nwrapped here.\n\nAnother.\n")).toBe("One sentence wrapped here.\n\nAnother.");
	});

	test("keeps a fence verbatim, indentation and line breaks included", () => {
		expect(planWords("```text\nif (a) {\n  b();\n}\n```\n")).toBe("```text\nif (a) {\n  b();\n}\n```");
	});
});

describe("planTextDigest", () => {
	test("is the same for a plan and its ticked copy, and different for one edited word", () => {
		const plan = "# Plan\n\n- [ ] One\n- [ ] Two\n";
		expect(planTextDigest(plan)).toBe(planTextDigest("# Plan\n\n- [x] One\n- [x] Two\n"));
		expect(planTextDigest(plan)).not.toBe(planTextDigest("# Plan\n\n- [ ] One\n- [ ] Three\n"));
	});

	test("is short enough for a card and stable across calls", () => {
		expect(planTextDigest("# Plan\n\nBody.\n")).toMatch(/^[0-9a-f]{12}$/);
	});
});
