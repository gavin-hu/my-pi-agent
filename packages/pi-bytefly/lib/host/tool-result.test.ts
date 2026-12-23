import { describe, expect, test } from "bun:test";
import { errorResult, mirrorOf, mirrorResult, textResult, toolError } from "./tool-result.ts";

describe("tool failure helpers", () => {
	test("errorResult mirrors structuredContent when one is given", () => {
		const result = errorResult("status", 'no job "j9".', { action: "status", error: 'no job "j9".' });
		expect(result.isError).toBe(true);
		expect(result.details).toEqual({ action: "status", error: 'no job "j9".' });
		expect(result.structuredContent).toEqual({ action: "status", error: 'no job "j9".' });
	});

	test("errorResult omits structuredContent when the tool declares no mirror", () => {
		const result = errorResult("start", "missing command");
		expect(result.isError).toBe(true);
		expect("structuredContent" in result).toBe(false);
	});

	test("toolError carries the same optional mirror", () => {
		const details = { action: "list", error: "refused" };
		const result = toolError("refused", details, { ...details, list: [] });
		expect(result.structuredContent).toEqual({ action: "list", error: "refused", list: [] });
	});
});

describe("result mirrors", () => {
	test("mirrorOf drops undefined fields and keeps nested records and arrays", () => {
		expect(mirrorOf({ action: "list", me: { label: "card" }, card: undefined, cards: [{ id: "4" }] })).toEqual({
			action: "list",
			me: { label: "card" },
			cards: [{ id: "4" }],
		});
	});

	test("mirrorOf normalizes non-finite numbers to null, the way JSON does", () => {
		expect(mirrorOf({ at: Number.POSITIVE_INFINITY, ok: false })).toEqual({ at: null, ok: false });
	});

	test("mirrorResult attaches the mirror and keeps the error flag on a refusal", () => {
		const result = mirrorResult(toolError("refused", { action: "sweep", error: "refused" }));
		expect(result).toMatchObject({ isError: true, structuredContent: { action: "sweep", error: "refused" } });
	});

	test("mirrorResult fills error from the text when a failure carries none in details", () => {
		const failure = { ...textResult("Error: refused", { action: "list" }), isError: true as const };
		expect(mirrorResult(failure).structuredContent).toEqual({ action: "list", error: "Error: refused" });
	});
});
