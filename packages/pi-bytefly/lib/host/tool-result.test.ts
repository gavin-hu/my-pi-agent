import { describe, expect, test } from "bun:test";
import { errorResult, toolError } from "./tool-result.ts";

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
