/**
 * The escape boundary's regression suite: JS literals/identifiers and attribute serialization.
 */

import { describe, expect, test } from "bun:test";
import { jsIdentifier, jsString } from "./escape.ts";
import { attributes } from "./html.ts";

describe("jsString", () => {
	test("quotes a value and escapes a script-closing < plus line separators", () => {
		expect(jsString('a"b\\c\n</script>')).toBe('"a\\"b\\\\c\\n\\u003c/script>"');
		expect(jsString("a\u2028b\u2029c")).toBe('"a\\u2028b\\u2029c"');
	});
});

describe("jsIdentifier", () => {
	test("accepts a property name and refuses anything that could leave the identifier slot", () => {
		expect(jsIdentifier("bfKeys")).toBe("bfKeys");
		expect(() => jsIdentifier("bf-keys")).toThrow("not a JavaScript identifier");
		expect(() => jsIdentifier("a.b")).toThrow("not a JavaScript identifier");
	});
});

describe("attributes", () => {
	test("renders defined values escaped, omits undefined, and refuses a key outside the grammar", () => {
		expect(
			attributes([
				["data-note", 'a"b'],
				["hidden", undefined],
				["title", "<x>"],
			]),
		).toBe(' data-note="a&quot;b" title="&lt;x&gt;"');
		expect(() => attributes([["on click", "x"]])).toThrow("not an HTML attribute name");
	});
});
