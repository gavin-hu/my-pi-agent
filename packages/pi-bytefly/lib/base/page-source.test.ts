/**
 * The splice boundary: a function's body crosses into a page unchanged, and a body that spells a
 * page hole is refused before it is served.
 */

import { describe, expect, test } from "bun:test";
import { fillSource, holeIn, moduleSource, pageSource } from "./page-source.ts";
import { pathRef } from "./text.ts";

/** A function from source, so a case can hold the text form to a hole comment. */
function fromSource(source: string): (...args: never[]) => unknown {
	return new Function(`return (${source});`)() as (...args: never[]) => unknown;
}

describe("pageSource", () => {
	test("returns the function's own source unchanged", () => {
		function answersFor(label: string, roster: readonly { label: string }[]): boolean {
			for (const session of roster) if (session.label.toLowerCase() === label.toLowerCase()) return false;
			return true;
		}
		expect(pageSource(answersFor)).toBe(String(answersFor));
		expect(pageSource(pathRef)).toBe(String(pathRef));
	});

	test("refuses a body that spells a page's hole, in a string and in a comment", () => {
		// A body is text that a host cannot fill, so both forms are refused rather than served as a
		// name the page resolves.
		expect(holeIn("__RUNTIME__")).toBe("__RUNTIME__");
		expect(() => pageSource(fromSource(`function f() { return "__RUNTIME__"; }`))).toThrow(
			"a spliced body may not spell `__RUNTIME__`",
		);
		expect(() => pageSource(fromSource(`function f() {\n// filled as __RUNTIME__\nreturn 1;\n}`))).toThrow(
			"a spliced body may not spell `__RUNTIME__`",
		);
		// The one spelling that is a property and not a hole: a body may keep its null prototype.
		expect(pageSource(fromSource(`function f() { return { __proto__: null }; }`))).toContain("__proto__");
	});
});

describe("fillSource", () => {
	test("inserts a body literally, without interpreting $ replacement patterns", () => {
		let calls = 0;
		const body = () => {
			calls += 1;
		};
		const source = "before __BODY__ after";
		const filled = fillSource(source, [["__BODY__", `const marker = "$&"; ${String(body)}`]]);
		expect(filled).toContain('const marker = "$&";');
		expect(calls).toBe(0);
	});
});

describe("moduleSource", () => {
	test("adds export to a declaration and refuses anything else", () => {
		function answer(): number {
			return 1;
		}
		expect(moduleSource(answer)).toBe(`export ${String(answer)}`);
		const arrow = (): number => 1;
		expect(() => moduleSource(arrow)).toThrow("exports a function declaration");
	});
});
