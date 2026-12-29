/**
 * The two verb tables: the verbs each tool publishes, the three answers each verb carries — the
 * read/write kind the policy asks about, the state/work effect the todo nudge asks about, and the
 * one-sentence doc and field list the tool publishes — and the answers for a value the tool has not
 * normalized yet.
 *
 * A table is only worth having if its halves cannot disagree, so what is pinned here is the shape:
 * one kind and one effect per verb, `land` and a review's `present` being the two that can change a
 * tree, and an unknown string never counting as either. The refusal sentence that used to be built
 * from `kind` left with plan mode's board judge (#1441, #1447), so nothing here pins its wording.
 */

import { describe, expect, test } from "bun:test";
import { GIT_ACTIONS, GIT_VERBS, isPresentedRun, isReadAction, isWorkAction, normalize, type Verbs } from "./verbs.ts";

/** Base's own table; facet tables are contributed and tested in their packs. */
const TABLES: readonly Verbs<string>[] = [GIT_VERBS];

describe("the verb tables", () => {
	test("classifies every verb it lists, and lists nothing it does not classify", () => {
		for (const verbs of TABLES) {
			expect(Object.keys(verbs.kind).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.effect).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.docs).sort()).toEqual([...verbs.actions].sort());
			expect(Object.keys(verbs.fields).sort()).toEqual([...verbs.actions].sort());
			for (const verb of verbs.actions) expect(["read", "write"]).toContain(verbs.kind[verb]);
		}
	});

	test("names the reads each table holds, and admits exactly them", () => {
		for (const verb of GIT_VERBS.actions) {
			expect(isReadAction(GIT_VERBS, verb), verb).toBe(GIT_VERBS.kind[verb] === "read");
		}
	});

	test("answers the depends effect from the result's own sign", () => {
		expect(isPresentedRun({ sign: "review" })).toBe(true);
		expect(isPresentedRun({ sign: "approve" })).toBe(false);
		expect(isPresentedRun(undefined)).toBe(false);
	});

	test("splits the git table into ten reads and eight writes, and counts only the tree writes as work", () => {
		// The one tool whose reads change nothing at all, and whose writes change the tree or a ref: a log
		// that counted as work would make the todo nudge lie, and a commit that did not would hide the work.
		// The two remote writes reach origin, not the working tree.
		const reads = GIT_ACTIONS.filter((verb) => GIT_VERBS.kind[verb] === "read");
		const writes = GIT_ACTIONS.filter((verb) => GIT_VERBS.kind[verb] === "write");
		expect(reads).toHaveLength(10);
		expect(writes).toEqual(["add", "commit", "restore", "merge", "switch", "branch", "fetch", "push"]);
		for (const verb of reads) {
			expect(isReadAction(GIT_VERBS, verb), verb).toBe(true);
			expect(isWorkAction(GIT_VERBS, verb), verb).toBe(false);
		}
		for (const verb of writes) {
			expect(isReadAction(GIT_VERBS, verb), verb).toBe(false);
			expect(isWorkAction(GIT_VERBS, verb), verb).toBe(!(GIT_VERBS.remote ?? []).includes(verb));
		}
	});

	test("answers nothing for a value the tool has not normalized", () => {
		// A call's verb is whatever the model sent, and a result recorded before the fold may carry none:
		// an unknown string is never a read and never work, because the miss is the cheaper failure.
		for (const verbs of TABLES) {
			expect(normalize(verbs, "nonesuch")).toBeUndefined();
			expect(normalize(verbs, undefined)).toBeUndefined();
			expect(isReadAction(verbs, "nonesuch")).toBe(false);
			expect(isWorkAction(verbs, "nonesuch")).toBe(false);
			expect(isWorkAction(verbs, undefined)).toBe(false);
		}
	});
});
