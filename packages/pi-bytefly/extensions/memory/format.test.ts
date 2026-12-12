import { describe, expect, test } from "bun:test";
import {
	formatCallText,
	formatListing,
	formatResultText,
	groupDigits,
	mutationNotice,
	noteProblemText,
} from "./format.ts";
import { notesOf } from "../../../../test/helpers/fixtures/memory.ts";
import type { MemoryDetails } from "./types.ts";

function details(over: Partial<MemoryDetails> = {}): MemoryDetails {
	return { action: "list", scope: "project", project: [], global: [], changed: false, ...over };
}

/** A fixed instant, so ages and expiries do not depend on when the suite runs. */
const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);

/** The listing's defaults: recall on, a trusted project, a fixed clock. */
function listingOptions(over: Partial<Parameters<typeof formatListing>[1]> = {}) {
	return { now: NOW, inject: true, trusted: true, ...over };
}

describe("memory text", () => {
	test("formatCallText names the action, scope, and note", () => {
		expect(formatCallText({ action: "add", scope: "global", note: "x" })).toBe("→ add (global): x");
		expect(formatCallText({ action: "update", scope: "global", text: "a", to: "b" })).toBe("→ update (global): a → b");
		expect(formatCallText({ action: "list" })).toBe("→ list");
		expect(formatCallText({ action: "merge", scope: "project", first: "a", second: "b", merged: "ab" })).toBe(
			"→ merge (project): a + b → ab",
		);
		expect(formatCallText({ action: "merge", first: "a" })).toBe("→ merge (project): a");
		expect(formatCallText({ action: "merge" })).toBe("→ merge (project)");
	});

	test("formatCallText leaves out a note that has not arrived yet", () => {
		expect(formatCallText({}, false)).toBe("→ …");
		expect(formatCallText({ action: "add" }, false)).toBe("→ add (project)");
		expect(formatCallText({ action: "add" })).toBe("→ add (project)");
		expect(formatCallText({ action: "update", text: "a" })).toBe("→ update (project): a");
		expect(formatCallText({})).toBe("");
	});

	test("formatResultText confirms a write without repeating the note or a count", () => {
		const added = formatResultText(details({ action: "add", changed: true, entry: "x", project: ["x"] }));
		// Every write confirms itself in one line: the counts are a stat nobody acts on, and the
		// next `list` is where a count is read.
		expect(added).toBe("Added to project memory");
		expect(formatResultText(details({ action: "add", changed: true, entry: "x", id: "a1b2c3" }))).toBe(
			"Added to project memory [a1b2c3]",
		);
		expect(formatResultText(details({ action: "add", changed: false, entry: "x" }))).toContain(
			"Already in project memory",
		);
		expect(formatResultText(details({ action: "add", changed: false, entry: "use tabs", existing: "Use tabs" }))).toBe(
			"Already in project memory (near-duplicate): Use tabs",
		);
		expect(formatResultText(details({ action: "add", changed: false, entry: "x", existing: "x" }))).toBe(
			"Already in project memory: x",
		);
		expect(
			formatResultText(details({ action: "merge", changed: true, entry: "a", second: "b", project: ["ab"] })),
		).toBe("Merged 2 project notes");
		expect(formatResultText(details({ action: "forget", changed: true, entry: "x" }))).toBe(
			"Removed from project memory",
		);
	});

	test("formatResultText says which value a keyed add replaced", () => {
		const text = formatResultText(
			details({
				action: "add",
				changed: true,
				entry: "measure at the tip",
				id: "9f04d1",
				key: "bar-margin",
				superseded: { id: "9f04d1", key: "bar-margin", text: "trim 2 lines", by: "jack" },
			}),
		);
		expect(text).toBe('Superseded project memory "bar-margin" [9f04d1]\nReplaced (jack): trim 2 lines');
	});

	test("formatResultText reports update and a no-op update", () => {
		expect(formatResultText(details({ action: "update", changed: true, entry: "a", to: "b", project: ["b"] }))).toBe(
			"Updated project memory",
		);
		expect(formatResultText(details({ action: "update", changed: false, entry: "a", to: "a" }))).toContain(
			"Already set in project memory: a",
		);
	});

	test("formatResultText lists both scopes", () => {
		const text = formatResultText(details({ action: "list", project: ["p"], global: ["g"] }));
		expect(text).toContain("project (1):");
		expect(text).toContain("global (1):");
	});

	test("formatResultText caps a collapsed list and expands all of it", () => {
		const many = Array.from({ length: 14 }, (_, index) => `note ${index}`);
		const collapsed = formatResultText(details({ action: "list", project: many }));
		expect(collapsed).toContain("- (+2 more)");
		const expanded = formatResultText(details({ action: "list", project: many }), true);
		expect(expanded).not.toContain("more)");
		expect(expanded).toContain("- note 13");
	});

	test("formatResultText surfaces an error", () => {
		expect(formatResultText(details({ error: "boom" }))).toBe("Error: boom");
	});

	test("formatListing reports an empty store", () => {
		expect(formatListing({ project: [], global: [] }, listingOptions())).toBe("No durable memory stored yet.");
	});

	test("formatListing puts every note in recall's order, kind first, with its handle", () => {
		const project = [
			{ text: "a status", kind: "status" as const },
			{ text: "a fact" },
			{ text: "a policy", kind: "policy" as const, id: "9f04d1" },
		];
		expect(formatListing({ project, global: notesOf(["g"]) }, listingOptions())).toBe(
			[
				"Memory",
				"  project",
				"    policy a policy  [9f04d1]",
				"    fact   a fact",
				"    status a status · no expiry",
				"  global",
				"    fact   g",
			].join("\n"),
		);
	});

	test("formatListing names what recall would not carry, and whether recall is even on", () => {
		const entries = { project: notesOf(["p"]), global: notesOf(["g"]) };
		const plan = {
			lines: [],
			omitted: { project: 1, global: 1 },
			expired: { project: 0, global: 1 },
			policyBytes: 0,
			overBudget: false,
		};
		expect(formatListing(entries, listingOptions({ plan }))).toContain(
			"2 notes over the cap, not recalled · 1 expired",
		);
		expect(formatListing(entries, listingOptions({ inject: false }))).toContain("recall is off (memory.inject)");
	});

	test("formatListing says an unreadable project is unavailable, not empty", () => {
		expect(formatListing({ project: [], global: [] }, listingOptions({ trusted: false }))).toBe(
			"No global memory stored yet. Project memory is unavailable for an untrusted project.",
		);
		expect(formatListing({ project: notesOf(["p"]), global: notesOf(["g"]) }, listingOptions({ trusted: false }))).toBe(
			["Memory", "  global", "    fact   g", "— project memory is unavailable for an untrusted project"].join("\n"),
		);
	});

	test("mutationNotice reports what the store did, not what the screen tried", () => {
		expect(mutationNotice("merge", true, "project")).toBe("Merged 2 project notes.");
		expect(mutationNotice("merge", false, "project")).toBe("Those notes are no longer both here.");
		expect(mutationNotice("update", true, "global")).toBe("Updated global note.");
		expect(mutationNotice("update", false, "global")).toBe("That note is no longer here.");
		expect(mutationNotice("forget", true, "project")).toBe("Forgot project note.");
		expect(mutationNotice("forget", false, "project")).toBe("That note was already gone.");
	});
});

describe("over-cap notes", () => {
	const problem = { line: 12, length: 1539, note: { text: "x".repeat(1539) } };

	test("groups a count the way the evidence wrote it", () => {
		expect(groupDigits(1539)).toBe("1,539");
		expect(groupDigits(500)).toBe("500");
		expect(groupDigits(262144)).toBe("262,144");
	});

	test("names the store, the line, the length and the cap in one warning sentence", () => {
		expect(noteProblemText("project", problem, 500)).toBe(
			"project line 12 is 1,539 characters; the limit is 500 — shorten it in /memory",
		);
	});
});
