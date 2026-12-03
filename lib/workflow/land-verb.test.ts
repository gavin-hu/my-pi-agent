/**
 * The landing verb's staleness guard: the files this process imported, against the files on disk.
 *
 * The defect it answers is a landing that ran the verb its process loaded before board code merged —
 * once in a refusal that misled, once in a merge subject nobody can repair. A suite of its own
 * because the fingerprint is the one refusal `fakeGit` cannot drive: the seam sits beside the script,
 * and the argv order a stale process must stop at is read here too.
 */

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { lastSegment } from "../core/path.ts";
import {
	BASE,
	BRANCH,
	cleanLanding,
	landingFor,
	landingWith,
	LIB_CARD,
	MERGE,
	REVIEWED,
} from "../../test/helpers/land-git.ts";
import { IMPORTED_LAND_FINGERPRINT, VERB_SOURCES } from "./land-verb.ts";

/** The sentence a refusal answers with, for the two cases that assert its words. */
function errorOf(result: { error: string } | object): string {
	return "error" in result ? result.error : "";
}

describe("the landing's order and its argv", () => {
	// Here rather than in `extensions/board/land.test.ts`, which sits under its 400-line bar: the order
	// is the verb's own fact, and the suite that drives the staleness guard is the one that reads it.
	test("lands a reviewed card: fetch, equality, the branch's tip, the merge and the proof", async () => {
		const { git, answer } = landingWith(cleanLanding());
		const result = await answer;
		if ("error" in result) throw new Error(result.error);
		expect(result.merge).toBe(MERGE);
		// The push is owed rather than made: the answer names the ref a person publishes.
		expect(result.owed).toBe("origin main");
		expect(result.rows).toEqual([{ path: "extensions/board/lead-gate.test.ts", added: 59, deleted: 0 }]);
		expect(git.calls.map((args) => args[0])).toEqual([
			"fetch",
			"rev-parse",
			"status",
			"rev-parse",
			"rev-parse",
			"rev-parse",
			"merge",
			"rev-parse",
			"merge-base",
			"diff",
		]);
		// The merge is the card's subject over the tree the review named, and nothing else: no `add`, no
		// `commit`, and no file written between the two.
		expect(git.argv("merge")).toEqual([
			["merge", "--no-ff", "-m", "merge(board): land is a reviewed card's verb, not a mode exit (#856)", REVIEWED],
		]);
		expect(git.argv("add")).toEqual([]);
		expect(git.argv("commit")).toEqual([]);
		// The proof reads the merge against the commit it started from, and no remote write follows it.
		expect(git.argv("diff")).toEqual([["diff", "--numstat", BASE, MERGE]]);
		expect(git.argv("push")).toEqual([]);
	});
});

describe("the landing verb's fingerprint", () => {
	test("is the files that decide a landing, and every one is what a refusal names", () => {
		// One file is not the judgement: this one decides the merge, `suite-declarations.ts` decides what
		// the merge may delete, `land-subject.ts` spells the subject it is given, and `land-verb.ts` — last,
		// because it spells this list — would let a tree weaken the guard itself and land unexamined.
		expect(VERB_SOURCES.map((path) => lastSegment(path))).toEqual([
			"land.ts",
			"suite-declarations.ts",
			"land-subject.ts",
			"land-verb.ts",
		]);
		// The digest is over *every* read, built here from the files rather than taken from the constant: a
		// guard that hashed one of them would pass a stale reader, which is the half-fix this replaces.
		const expected = createHash("sha256");
		for (const path of VERB_SOURCES) expected.update(readFileSync(path));
		expect(IMPORTED_LAND_FINGERPRINT).toBe(expected.digest("hex"));
	});

	test("refuses a verb that moved since this process imported it, before any merge", async () => {
		const { git, answer } = landingWith(cleanLanding(), () => "moved");
		const result = await answer;
		expect(errorOf(result)).toContain("changed since this process imported them");
		// Every source, because one digest cannot say which of them moved: naming one would be a guess.
		expect(errorOf(result)).toContain("land.ts");
		expect(errorOf(result)).toContain("suite-declarations.ts");
		// The order is the promise: every refusal a holder can act on has already spoken — the tree's tip
		// is the last read — and nothing is merged by a process whose rule is stale.
		expect(git.calls.map((args) => args[0])).toEqual([
			"fetch",
			"rev-parse",
			"status",
			"rev-parse",
			"rev-parse",
			"rev-parse",
		]);
		expect(git.argv("merge")).toEqual([]);
		expect(git.argv("push")).toEqual([]);
	});

	test("refuses a verb it could not read, rather than passing it as unchanged", async () => {
		const { git, answer } = landingWith(cleanLanding(), () => undefined);
		const result = await answer;
		expect(errorOf(result)).toContain("could not read the landing verb's own files");
		expect(errorOf(result)).toContain("land.ts");
		expect(errorOf(result)).toContain("suite-declarations.ts");
		expect(git.argv("merge")).toEqual([]);
	});

	test("lands sources the process still holds, and a moved branch keeps its own refusal", async () => {
		const unchanged = await landingWith(cleanLanding(), () => IMPORTED_LAND_FINGERPRINT).answer;
		expect(unchanged).toMatchObject({ merge: MERGE });
		// The branch-tip refusal runs first, so a stale process cannot mask the remedy a holder has:
		// here the seam says "moved" and the answer is still "review it again".
		const moved = await landingWith(
			cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } }),
			() => "moved",
		).answer;
		expect(errorOf(moved)).toContain("the branch moved past the sign");
	});
});

describe("the scope a card names", () => {
	test("a card whose work is all `lib/` refuses before any git runs, naming the retitle", async () => {
		// #1028's landing, one door earlier: the area rung would answer `lib`, which is a module, and a
		// landed subject cannot be repaired — so nothing is fetched or merged.
		const { git, answer } = landingFor(LIB_CARD, cleanLanding());
		const result = await answer;
		expect(errorOf(result)).toContain("this card names no surface");
		expect(errorOf(result)).toContain("Retitle it");
		expect(errorOf(result)).toContain("`lib`");
		expect(git.calls).toEqual([]);
	});

	test("the same card with its surface in the title lands, under that scope", async () => {
		// The remedy the refusal prints, taken: `#868`'s rung names the surface, so the area rung is
		// never the answer.
		const title = "session-bus: a roster read of its own record";
		const { answer } = landingFor({ ...LIB_CARD, title }, cleanLanding());
		expect(await answer).toMatchObject({ subject: `merge(session-bus): a roster read of its own record (#857)` });
	});
});
