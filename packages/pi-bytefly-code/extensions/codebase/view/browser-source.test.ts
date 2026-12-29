import { describe, expect, test } from "bun:test";
import { browserSource, composeClient } from "./browser-source.ts";

describe("the client composer", () => {
	test("fills every named slot and leaves no unfilled hole", () => {
		expect(composeClient("a __A__ b __A__ c __B__", { __A__: "1", __B__: "2" })).toBe("a 1 b 1 c 2");
	});

	test("refuses a leftover slot or a fill the template does not carry", () => {
		expect(() => composeClient("a __A__ __B__", { __A__: "1" })).toThrow("left __B__ unfilled");
		expect(() => composeClient("a __A__", { __A__: "1", __B__: "2" })).toThrow("no __B__ slot");
		expect(() => composeClient("a __A__", { A: "1" })).toThrow("not a __TOKEN__ name");
	});

	test("refuses a transpiled namespace read in the composed source", () => {
		expect(() => composeClient("var x = __A__;", { __A__: "_state.byId(doc)" })).toThrow(
			"transpiled namespace reference",
		);
	});

	test("allows a transform's own optional-chain temporary", () => {
		expect(composeClient("var x = __A__;", { __A__: "_nodes$index.textContent" })).toContain(
			"_nodes$index.textContent",
		);
	});

	test("reads browser source on demand and caches the same text", () => {
		const first = browserSource("browse-landing.js");
		expect(browserSource("browse-landing.js")).toBe(first);
		expect(first).toContain("__HREFS__");
	});
});
