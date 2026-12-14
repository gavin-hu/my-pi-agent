/**
 * The two loops every law answers, and the three facts that keep the list honest.
 *
 * A law is not tested one at a time here: the list is. Every law is handed the repository and must
 * answer nothing, and handed its own broken tree and must answer something — so the case nobody wrote
 * is the case that cannot be skipped. The three structural facts cover what the loops cannot: ids are
 * unique and sorted, every module under `rules/` is in the registry, and the ceiling of contracts that
 * are still not laws is exactly the tree's root contracts minus this registry's own suites.
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { filesIn, relative, repo } from "../helpers/scan.ts";
import { NOT_YET_LAWS } from "./migration.ts";
import { LAWS } from "./registry.ts";
import { realTree, rootSuites } from "./tree.ts";

/**
 * The root suite ids this registry declares: the seam's cases, the laws' suite, the gates' own
 * support suites, and the ratchet's cases.
 */
const OWN: readonly string[] = [
	"gates/graph",
	"gates/laws",
	"gates/markdown",
	"helpers/palette-contrast",
	"helpers/ratchet",
];

/** Every law module under `rules/`, as the id it must carry: the file's own name without `.ts`. */
function ruleFiles(): string[] {
	const dir = join(repo, "test", "gates", "rules");
	if (!existsSync(dir)) return [];
	const prefix = "test/gates/rules/";
	return filesIn(dir)
		.map((file) => relative(file))
		.filter((file) => file.startsWith(prefix) && file.endsWith(".ts") && !file.endsWith(".test.ts"))
		.map((file) => file.slice(prefix.length, -".ts".length))
		.sort();
}

/** The repository, read once for the whole file: one walk, one text cache, whichever law asks. */
const REPO = realTree();

describe("the laws", () => {
	// One case per law per direction, generated from the registry: a law cannot be written and left
	// out, and a slow law is timed on its own rather than inside one long loop.
	for (const law of LAWS) {
		test(`${law.id} answers the real tree`, () => {
			expect(law.check(REPO), `${law.id}: ${law.why}`).toEqual([]);
		});

		test(`${law.id} answers its own broken tree, so the bite is not voluntary`, () => {
			expect(law.check(law.broken(REPO)).length, `${law.id} does not bite`).toBeGreaterThan(0);
		});
	}

	test("the ids are unique and sorted, and every law is an export of its own file", () => {
		const ids = LAWS.map((law) => law.id);
		expect([...ids].sort(), "sort the registry by id").toEqual(ids);
		expect(new Set(ids).size, "two laws share an id").toBe(ids.length);
		expect(
			LAWS.every((law) => law.why.trim() !== ""),
			"a law states its rule",
		).toBe(true);
	});

	test("every module under rules/ is in the registry, and every law has one", () => {
		// A law written and not listed would never be run; a listed law with no module is a typo.
		expect([...ruleFiles()].sort()).toEqual([...new Set(LAWS.map((law) => law.id))].sort());
	});

	test("the ceiling is the tree's root contracts minus this registry's own suites, and every row has a reason", () => {
		// The migration's whole value: a contract leaves the pending list only by being named here with
		// its reason, so a gate is never dropped by silence.
		const ids = rootSuites(REPO).map((path) => path.slice("test/".length, -".test.ts".length));
		const pending = ids.filter((id) => !OWN.includes(id));
		expect(NOT_YET_LAWS.map((row) => row.id)).toEqual([...pending].sort());
		expect(
			NOT_YET_LAWS.filter((row) => row.why.trim() === ""),
			"a row without a reason is an omission in a table of decisions",
		).toEqual([]);
		expect(ids.length, "the contracts are still measured").toBeGreaterThan(30);
	});
});
