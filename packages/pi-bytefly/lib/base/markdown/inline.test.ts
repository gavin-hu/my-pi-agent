/**
 * The hand-written inline module is outside `pageSource`'s runtime check, so this suite holds it to
 * the same splice boundary: no page hole, and a body that parses as JavaScript.
 */

import { describe, expect, test } from "bun:test";
import { holeIn } from "../page-source.ts";
import { INLINE_MODULE_JS } from "./inline.ts";

describe("INLINE_MODULE_JS", () => {
	test("spells no page hole", () => {
		expect(holeIn(INLINE_MODULE_JS)).toBeUndefined();
	});

	test("has a parseable module body", () => {
		const body = INLINE_MODULE_JS.slice(
			INLINE_MODULE_JS.indexOf("\n\n") + 2,
			INLINE_MODULE_JS.lastIndexOf("\n\nexport { renderInline };"),
		);
		expect(() => new Function(body)).not.toThrow();
	});
});
