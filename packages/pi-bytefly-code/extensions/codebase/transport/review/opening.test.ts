import { describe, expect, test } from "bun:test";
import type { BaseOutcome, ReviewReader } from "../../diff/read.ts";
import { MAX_BASE_LENGTH, NO_COMPARISON } from "../../diff/scope.ts";
import type { ReviewCurrent } from "./current.ts";
import { resolveOpening } from "./opening.ts";

function current(baseRef: BaseOutcome, calls: string[] = []): ReviewCurrent {
	const reader: ReviewReader = {
		baseRef: async () => {
			calls.push("base");
			return baseRef;
		},
		text: async () => ({ kind: "failed", message: "unused" }),
		snapshot: async () => ({ kind: "failed", message: "unused" }),
	};
	return {
		place: () => ({ root: "/tmp/repo", repo: "repo" }),
		reader: () => reader,
		page: () => undefined,
		snapshotOf: async () => ({ kind: "failed", message: "unused" }),
		pruneMarks: async () => undefined,
		snapshot: async () => ({ kind: "failed", message: "unused" }),
		openPage: async (scope, preset) => ({
			scope,
			...(preset === undefined ? {} : { preset }),
			token: "tok",
		}),
	};
}

describe("the shared opening resolver", () => {
	test("a bare ask is the whole change against the default branch", async () => {
		const calls: string[] = [];
		const resolved = await resolveOpening(current({ kind: "ref", ref: "main" }, calls), {});
		expect(resolved).toEqual({
			kind: "scope",
			scope: { from: { kind: "rev", ref: "main" }, to: { kind: "tree" } },
			preset: "change",
		});
		expect(calls).toEqual(["base"]);
	});

	test("a pair is honoured as typed and needs no default branch", async () => {
		const calls: string[] = [];
		const resolved = await resolveOpening(current({ kind: "ref", ref: "main" }, calls), {
			from: "HEAD~2",
			to: "index",
		});
		expect(resolved).toEqual({
			kind: "scope",
			scope: { from: { kind: "rev", ref: "HEAD~2" }, to: { kind: "index" } },
		});
		expect(calls).toEqual([]);
	});

	test("a preset that names both sides opens without a detectable base and never asks for one", async () => {
		const cases = [
			["worktree", { from: { kind: "index" }, to: { kind: "tree" } }],
			["staged", { from: { kind: "rev", ref: "HEAD" }, to: { kind: "index" } }],
			["uncommitted", { from: { kind: "rev", ref: "HEAD" }, to: { kind: "tree" } }],
			["last", { from: { kind: "rev", ref: "HEAD^" }, to: { kind: "rev", ref: "HEAD" } }],
		] as const;
		for (const [preset, scope] of cases) {
			const calls: string[] = [];
			const resolved = await resolveOpening(current({ kind: "failed", message: "no base" }, calls), { scope: preset });
			expect(resolved).toEqual({ kind: "scope", scope, preset });
			expect(calls).toEqual([]);
		}
	});

	test("change and branch still refuse when the base cannot be resolved, and so does an open left side", async () => {
		const missing = current({ kind: "failed", message: "no base" });
		expect(await resolveOpening(missing, { scope: "change" })).toEqual({ kind: "refused", reason: "no base" });
		expect(await resolveOpening(missing, { scope: "branch" })).toEqual({ kind: "refused", reason: "no base" });
		expect(await resolveOpening(missing, { to: "HEAD" })).toEqual({ kind: "refused", reason: "no base" });
	});

	test("a typed pair names a base-free preset without asking for the base", async () => {
		const calls: string[] = [];
		const resolved = await resolveOpening(current({ kind: "failed", message: "no base" }, calls), {
			from: "HEAD^",
			to: "HEAD",
		});
		expect(resolved).toEqual({
			kind: "scope",
			scope: { from: { kind: "rev", ref: "HEAD^" }, to: { kind: "rev", ref: "HEAD" } },
			preset: "last",
		});
		expect(calls).toEqual([]);
	});

	test("refuses an unknown word, a long side, a missing base and equal sides in one vocabulary", async () => {
		const ready = current({ kind: "ref", ref: "main" });
		expect(await resolveOpening(ready, { scope: "everything" })).toEqual({
			kind: "refused",
			reason: '"everything" is not a comparison this page offers',
		});
		expect(await resolveOpening(ready, { from: "x".repeat(MAX_BASE_LENGTH + 1) })).toEqual({
			kind: "refused",
			reason: `a side is ${MAX_BASE_LENGTH + 1} characters; the longest accepted is ${MAX_BASE_LENGTH}`,
		});
		expect(await resolveOpening(current({ kind: "failed", message: "no base" }), {})).toEqual({
			kind: "refused",
			reason: "no base",
		});
		expect(await resolveOpening(ready, { from: "HEAD", to: "HEAD" })).toEqual({
			kind: "refused",
			reason: NO_COMPARISON,
		});
	});
});
