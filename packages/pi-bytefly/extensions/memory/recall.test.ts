import { describe, expect, test } from "bun:test";
import { buildInjection, injectionPlan, MEMORY_CONTEXT_MARKER } from "./recall.ts";
import type { MemoryNote } from "./types.ts";

/** The moment every recall case reads ages and expiries against. */
const NOW = Date.parse("2026-12-04T12:00:00.000Z");

/** A note with the fields recall reads, so a case states only what it cares about. */
function note(text: string, over: Partial<MemoryNote> = {}): MemoryNote {
	return { text, ...over };
}

/** The body for a store at a cap, which is what most cases assert against. */
function body(entries: { project: MemoryNote[]; global: MemoryNote[] }, maxBytes = 8192, now = NOW): string {
	return buildInjection(entries, { maxBytes, now }) ?? "";
}

describe("injection body", () => {
	test("returns undefined when nothing is stored", () => {
		expect(buildInjection({ project: [], global: [] }, { maxBytes: 8192, now: NOW })).toBeUndefined();
	});

	test("lists the project then global sections under the marker", () => {
		const text = body({ project: [note("p1")], global: [note("g1")] });
		expect(text.startsWith(MEMORY_CONTEXT_MARKER)).toBe(true);
		expect(text).toContain("project:\n- p1");
		expect(text).toContain("global:\n- g1");
		expect(text.indexOf("project:")).toBeLessThan(text.indexOf("global:"));
	});

	test("omits an empty project section, as for an untrusted project", () => {
		const text = body({ project: [], global: [note("g1")] });
		expect(text).not.toContain("project:");
		expect(text).toContain("global:\n- g1");
	});

	test("shows a handle, an author and an age, and labels a policy and a status", () => {
		const text = body({
			project: [
				note("landing is a merge", { id: "9f04d1", kind: "policy", by: "gavin" }),
				note("run tests with bun", { id: "a1b2c3", by: "jack", at: "2026-12-01T12:00:00.000Z" }),
				note("bar is at 599", { id: "77be02", kind: "status", expires: "2026-12-10T12:00:00.000Z" }),
			],
			global: [],
		});

		expect(text).toContain("- [9f04d1] landing is a merge · (policy) · gavin");
		expect(text).toContain("- [a1b2c3] run tests with bun · jack · 3d");
		expect(text).toContain("- [77be02] bar is at 599 · (status) · expires in 6d");
	});

	test("shows the key on a fact without a kind label", () => {
		const text = body({ project: [note("bar is at 599", { id: "77be02", key: "bar-margin" })], global: [] });
		expect(text).toContain("- [77be02] bar is at 599 · key: bar-margin");
	});
});

describe("recall order", () => {
	test("emits every policy before every fact, and every fact before every status", () => {
		const text = body({
			project: [
				note("a status", { kind: "status", expires: "2026-12-20T00:00:00.000Z" }),
				note("a fact", { at: "2026-12-01T00:00:00.000Z" }),
				note("a policy", { kind: "policy" }),
			],
			global: [],
		});
		const lines = text.split("\n").filter((line) => line.startsWith("- "));
		expect(lines).toEqual(["- a policy · (policy)", "- a fact · 3d", "- a status · (status) · expires in 16d"]);
	});

	test("orders policies by belief, facts newest first, statuses by what expires first", () => {
		const text = body({
			project: [
				note("p-z", { kind: "policy", key: "z" }),
				note("p-a", { kind: "policy", key: "a" }),
				note("old fact", { at: "2026-10-01T00:00:00.000Z" }),
				note("new fact", { at: "2026-12-01T00:00:00.000Z" }),
				note("later", { kind: "status", expires: "2026-12-30T00:00:00.000Z" }),
				note("sooner", { kind: "status", expires: "2026-12-10T00:00:00.000Z" }),
			],
			global: [],
		});
		const lines = text.split("\n").filter((line) => line.startsWith("- "));
		expect(lines).toEqual([
			"- p-a · (policy) · key: a",
			"- p-z · (policy) · key: z",
			"- new fact · 3d",
			"- old fact · 2mo",
			"- sooner · (status) · expires in 6d",
			"- later · (status) · expires in 26d",
		]);
	});
});

describe("the policy reserve", () => {
	test("never drops a policy for the budget, even with no room for anything else", () => {
		const facts = Array.from({ length: 40 }, (_, index) =>
			note(`fact ${index} ${"x".repeat(40)}`, { at: "2026-12-01T00:00:00.000Z" }),
		);
		const plan = injectionPlan(
			{ project: [...facts, note("landing is a merge", { kind: "policy" })], global: [] },
			{ maxBytes: 512, now: NOW },
		);

		expect(plan?.lines).toContain("- landing is a merge · (policy)");
		expect(plan?.overBudget).toBe(false);
		expect(plan?.omitted.project).toBeGreaterThan(0);
	});

	test("says the policy block alone is past the cap rather than hiding a policy", () => {
		const policies = Array.from({ length: 12 }, (_, index) =>
			note(`policy ${index} ${"x".repeat(60)}`, { kind: "policy" }),
		);
		const plan = injectionPlan({ project: [...policies, note("a fact")], global: [] }, { maxBytes: 512, now: NOW });

		expect(plan?.overBudget).toBe(true);
		expect(plan?.lines?.filter((line) => line.startsWith("- policy")).length).toBe(12);
		expect(plan?.lines.join("\n")).toMatch(/the header and policy block alone is \d+ B, past the 512 B cap/);
	});

	test("a body that fits its cap with its policies stays inside it", () => {
		const entries = Array.from({ length: 200 }, (_, index) =>
			note(`note ${index} ${"x".repeat(40)}`, { at: "2026-12-01T00:00:00.000Z" }),
		);
		const text = body({ project: entries, global: [] }, 1024);
		expect(Buffer.byteLength(text, "utf-8")).toBeLessThanOrEqual(1024);
	});

	test("an over-budget policy block still names the oldest omitted notes", () => {
		const policies = Array.from({ length: 12 }, (_, index) =>
			note(`policy ${index} ${"x".repeat(60)}`, { kind: "policy" }),
		);
		const facts = [
			note("old fact", { at: "2026-10-01T00:00:00.000Z" }),
			note("new fact", { at: "2026-12-01T00:00:00.000Z" }),
		];
		const plan = injectionPlan({ project: [...policies, ...facts], global: [] }, { maxBytes: 512, now: NOW });

		expect(plan?.overBudget).toBe(true);
		expect(plan?.omitted.project).toBe(2);
		expect(plan?.lines.join("\n")).toContain('- 2 notes not shown: "old fact"');
	});

	test("the body stays inside its cap with an expired tail and changed beliefs", () => {
		const entries = Array.from({ length: 20 }, (_, index) =>
			note(`note ${index} ${"x".repeat(50)}`, { at: `2026-11-${String(index + 1).padStart(2, "0")}T00:00:00.000Z` }),
		);
		entries.push(note("stale", { kind: "status", expires: "2026-12-01T00:00:00.000Z" }));
		const changes = [
			{ key: "a", by: "jack", at: "2026-12-04T11:00:00.000Z" },
			{ key: "b", at: "2026-12-04T10:00:00.000Z" },
		];
		const text = buildInjection({ project: entries, global: [] }, { maxBytes: 512, now: NOW, changes }) ?? "";
		expect(Buffer.byteLength(text, "utf-8")).toBeLessThanOrEqual(512);
		expect(text).toContain("expired");
		expect(text).toContain("changed since this session loaded");
	});

	test("a policy block under the cap is not reported as past it", () => {
		const plan = injectionPlan(
			{
				project: [
					note("landing is a merge", { kind: "policy" }),
					...Array.from({ length: 20 }, (_, index) => note(`fact ${index} ${"x".repeat(50)}`)),
				],
				global: [],
			},
			{ maxBytes: 512, now: NOW },
		);
		expect(plan?.overBudget).toBe(false);
		expect(plan?.lines.join("\n")).not.toContain("past the 512 B cap");
		expect(plan?.omitted.project).toBeGreaterThan(0);
	});
});

describe("what the cap hid", () => {
	test("counts the omitted notes per store and names the oldest", () => {
		const entries = Array.from({ length: 20 }, (_, index) =>
			note(`note ${index} ${"x".repeat(60)}`, { at: `2026-11-${String(index + 1).padStart(2, "0")}T00:00:00.000Z` }),
		);
		const plan = injectionPlan({ project: entries, global: [] }, { maxBytes: 600, now: NOW });
		const kept = plan?.lines.filter((line) => line.startsWith("- note")) ?? [];

		expect(kept.length).toBeGreaterThan(0);
		expect(kept.length).toBeLessThan(entries.length);
		expect(plan?.omitted.project).toBe(entries.length - kept.length);
		const tail = plan?.lines.at(-1) ?? "";
		expect(tail).toStartWith(`- ${plan?.omitted.project} notes not shown: `);
		// The oldest — the note asserted first — is the one the tail names.
		expect(tail).toContain('"note 0 ');
		expect(tail).toContain("— call list");
	});

	test("clips a name and strips a quote, so the tail stays one line", () => {
		const plan = injectionPlan(
			{
				project: [
					note(`${"a".repeat(60)}`, { at: "2026-01-01T00:00:00.000Z" }),
					note("newest", { at: "2026-12-01T00:00:00.000Z" }),
				],
				global: [],
			},
			{ maxBytes: 300, now: NOW },
		);
		const tail = plan?.lines.at(-1) ?? "";
		expect(tail).toContain("a".repeat(27));
		expect(tail).not.toContain("a".repeat(28));

		const quoted = injectionPlan(
			{
				project: [
					note(`he said "no"\nthen left`, { at: "2026-01-01T00:00:00.000Z" }),
					note("newest", { at: "2026-12-01T00:00:00.000Z" }),
				],
				global: [],
			},
			{ maxBytes: 300, now: NOW },
		);
		const line = quoted?.lines.at(-1) ?? "";
		expect(line).not.toContain("\n");
		expect(line).toContain("he said no then left");
	});
});

describe("expiry", () => {
	test("leaves an expired status out of the block and counts it", () => {
		const plan = injectionPlan(
			{
				project: [
					note("stale", { kind: "status", expires: "2026-12-01T00:00:00.000Z" }),
					note("live fact", { at: "2026-12-01T00:00:00.000Z" }),
				],
				global: [],
			},
			{ maxBytes: 8192, now: NOW },
		);

		// Out of the block as a note, but named in the tail: a status that expired is still news.
		expect(plan?.lines.join("\n")).not.toContain("- stale");
		expect(plan?.expired).toEqual({ project: 1, global: 0 });
		expect(plan?.lines.at(-1)).toBe('- 1 expired: "stale" — no longer recalled');
	});

	test("a store of nothing but expired statuses still says so", () => {
		const text = body({
			project: [note("stale", { kind: "status", expires: "2026-12-01T00:00:00.000Z" })],
			global: [],
		});
		expect(text).toContain("[MEMORY]");
		expect(text).toContain('- 1 expired: "stale" — no longer recalled');
	});
});

describe("what a peer moved", () => {
	test("names the beliefs reasserted since the session loaded, and counts the rest", () => {
		const changes = [
			{ key: "bar-margin", by: "jack", at: "2026-12-04T11:57:00.000Z" },
			{ key: "test-command", by: "gavin", at: "2026-12-04T10:00:00.000Z" },
			{ key: "landing", at: "2026-12-04T09:00:00.000Z" },
			{ key: "seat", by: "mike", at: "2026-12-04T08:00:00.000Z" },
		];
		const text = buildInjection({ project: [note("p1")], global: [] }, { maxBytes: 8192, now: NOW, changes }) ?? "";

		expect(text).toContain(
			"- changed since this session loaded: bar-margin (jack, 3m), test-command (gavin, 2h), landing (3h), +1 more",
		);
	});

	test("says nothing when no belief moved", () => {
		expect(body({ project: [note("p1")], global: [] })).not.toContain("changed since");
	});
});
