import { describe, expect, test } from "bun:test";
import { formatResultText } from "./format.ts";
import type { MemoryDetails } from "./schema.ts";

/** An add result with the fields a duplicate branch reads. */
function add(over: Partial<MemoryDetails>): MemoryDetails {
	return {
		action: "add",
		scope: "project",
		project: [],
		global: [],
		changed: false,
		...over,
	};
}

describe("memory add duplicate result", () => {
	test("an exact duplicate names only the scope", () => {
		const stored = "Run the check from the repo root with bun.";
		const text = formatResultText(add({ entry: stored, existing: stored }));
		expect(text).toBe("Already in project memory");
		expect(text).not.toContain(stored);
	});

	test("a near-duplicate keeps its label without echoing the stored note", () => {
		const stored = "Run the check from the repo root with bun.";
		const text = formatResultText(add({ entry: "run the check from the repo root", existing: `[gavin] ${stored}` }));
		expect(text).toBe("Already in project memory (near-duplicate)");
		expect(text).not.toContain(stored);
	});
});
