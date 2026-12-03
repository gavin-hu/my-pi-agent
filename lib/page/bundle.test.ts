/**
 * The graph's own refusals, on fragments written for the case.
 *
 * Each failure below is one a page could ship with: a helper no fragment binds, a name two
 * fragments bind, a token nothing spells, or two fragments that wait on each other. The real
 * pages' own bundles are built and run in `bundle-pages.test.ts`; these cases hold the instrument,
 * so a refusal that stopped biting is caught before a page's tree has to disagree with it.
 */

import { describe, expect, test } from "bun:test";
import { bundle, type Fragment } from "./bundle.ts";

/** A fragment with nothing spliced into it. */
function piece(name: string, provides: string[], needs?: string[]): Fragment {
	return { name, provides, needs, source: `function ${name}() {}` };
}

describe("the fragments a page's script is built from", () => {
	test("emit a fragment after the fragment that binds what it needs", () => {
		const script = bundle([piece("second", ["second"], ["first"]), piece("first", ["first"])]);
		expect(script).toBe("function first() {}\nfunction second() {}");
	});

	test("keep the order they were declared in when no need joins them", () => {
		const script = bundle([piece("a", ["a"]), piece("b", ["b"]), piece("c", ["c"])]);
		expect(script).toBe("function a() {}\nfunction b() {}\nfunction c() {}");
	});

	test("splice a nested fragment into its host, and count its names as the host's scope", () => {
		const script = bundle([
			{
				name: "render",
				provides: [],
				needs: ["el"],
				source: "function render() {\n__RUNTIME__\n  return el();\n}",
			},
			{ name: "runtime", provides: ["el"], source: "  function el() {}", into: { host: "render", at: "__RUNTIME__" } },
		]);
		expect(script).toBe("function render() {\n  function el() {}\n  return el();\n}");
	});

	test("splice a body literally, so the four forms `.replace` reads are the body's own text", () => {
		// A body crosses as a value: without a function replacement a `$&` would be expanded
		// into the token the body was meant to replace.
		const script = bundle([
			{ name: "host", provides: [], needs: ["rule"], source: "function host() { __RULE__ }" },
			{
				name: "rule",
				provides: ["rule"],
				source: 'function rule() { return "a $& b"; }',
				into: { host: "host", at: "__RULE__" },
			},
		]);
		expect(script).toContain('return "a $& b";');
		expect(script).not.toContain("__RULE__");
	});

	test("refuse two fragments that bind one name", () => {
		expect(() => bundle([piece("a", ["el"]), piece("b", ["el"])])).toThrow("a and b both bind `el`");
	});

	test("refuse a need no fragment in the fragment's scope binds", () => {
		// A top-level fragment cannot read a body spliced into another fragment's function: the
		// name is bound inside that closure, and the call site is outside it.
		const apiece: Fragment = {
			name: "page",
			provides: [],
			needs: ["el"],
			source: "function page() {}",
		};
		expect(() => bundle([apiece, piece("elsewhere", ["el"])])).not.toThrow();
		expect(() =>
			bundle([
				apiece,
				{ name: "inner", provides: ["el"], source: "function el() {}", into: { host: "other", at: "__X__" } },
				{ name: "other", provides: [], source: "__X__" },
			]),
		).toThrow("page needs `el`, and no fragment in its scope binds it");
	});

	test("refuse a fragment spliced into a name that is not a fragment", () => {
		expect(() => bundle([{ name: "inner", provides: [], source: "x", into: { host: "absent", at: "__X__" } }])).toThrow(
			"inner is spliced into `absent`, which is not a fragment",
		);
	});

	test("refuse a fragment spliced into a fragment that is itself spliced", () => {
		expect(() =>
			bundle([
				{ name: "host", provides: [], source: "__Y__" },
				{ name: "inner", provides: [], source: "__X__", into: { host: "host", at: "__Y__" } },
				{ name: "deep", provides: [], source: "x", into: { host: "inner", at: "__X__" } },
			]),
		).toThrow("deep is spliced into inner, which is itself spliced");
	});

	test("refuse a token the host does not spell, and two fragments at one token", () => {
		expect(() =>
			bundle([
				{ name: "host", provides: [], source: "function host() {}" },
				{ name: "inner", provides: [], source: "x", into: { host: "host", at: "__X__" } },
			]),
		).toThrow("inner is spliced at `__X__`, and host does not spell it");
		expect(() =>
			bundle([
				{ name: "host", provides: [], source: "__X__" },
				{ name: "one", provides: [], source: "1", into: { host: "host", at: "__X__" } },
				{ name: "two", provides: [], source: "2", into: { host: "host", at: "__X__" } },
			]),
		).toThrow("one and two are both spliced at `__X__`");
	});

	test("refuse two fragments that wait on each other", () => {
		expect(() => bundle([piece("a", ["a"], ["b"]), piece("b", ["b"], ["a"])])).toThrow(
			"the fragments wait on each other",
		);
	});

	test("refuse a hole nothing filled, and serve the token spelled inside a word", () => {
		// The token a page actually shipped: the body was spliced and the placeholder it belonged
		// in was not, so the script parsed and threw where it was read.
		expect(() => bundle([{ name: "render", provides: [], source: "var runtime = __RUNTIME__;" }])).toThrow(
			"render still spells `__RUNTIME__`",
		);
		// The one spelling the scan has to leave alone: `__proto__` is a property, not a hole.
		expect(bundle([{ name: "table", provides: [], source: "var x = { __proto__: null };" }])).toBe(
			"var x = { __proto__: null };",
		);
	});
});
