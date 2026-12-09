/**
 * The test a document names is one the tree holds.
 *
 * The laws moved out of `test/*.test.ts` into `test/gates/rules/<id>.ts`, and the citations moved on
 * their own schedule: 58 of them named a file that no longer existed, and no gate could see it —
 * `doc-links` reads Markdown *links*, and a backticked path in a comment is not a link. A reader who
 * followed one landed on nothing.
 *
 * Two claims, because the rotation had two halves. Every `test/<name>.test.ts` that a document or a
 * source comment names exists; and `test/README.md` — the inventory a session reads before it looks
 * at the tree — names every contract `ROOT_SUITES` declares, and no root contract nowhere. A listed
 * suite that is gone and a contract that is unlisted are the same failure in opposite directions:
 * the inventory stops being the place the next session finds the contract.
 *
 * A Markdown page is read whole. A TypeScript file is read for its **comments** only, because a path
 * in a comment is a claim about this tree and a path in a string literal is a sample: a case's
 * fixture card (`test/a.test.ts`), an expected sentence the board prints about another repository
 * (`no test/module-sizes.test.ts in this repo`), a tutorial's example. Reading the literal would
 * make the law demand those files exist, which is the one thing they must never do.
 *
 * Five surfaces are exempt, each because its test names are samples rather than claims:
 * `CHANGELOG.md` is history and a released bullet is not a promise about today; `docs/tutorials/`
 * shows a card the reader is about to create; `scripts/screens/fixtures/` renders a transcript that
 * quotes text as it stood; and `test/gates/` and `test/ledger/` hold the fixtures and rows the laws
 * read, where `test/orphan.test.ts` and `test/gone.test.ts` are the trees a law must refuse.
 */

import { declaredRootSuites } from "../../suite-manifest.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** How prose and comments spell a citation: a repo-relative test path, never a link. */
const CITED = /\btest\/[A-Za-z0-9_/-]+\.test\.ts\b/g;

/** Where a test name is a sample rather than a claim about this tree. */
const EXEMPT: readonly string[] = [
	"CHANGELOG.md",
	"docs/tutorials/",
	"scripts/screens/fixtures/",
	"test/gates/",
	"test/ledger/",
];

/** The inventory the second direction is measured on. */
const INVENTORY = "test/README.md";

/** The files whose test names are claims: the Markdown and TypeScript that is not a fixture. */
function claims(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.endsWith(".md") || path.endsWith(".ts"))
		.filter((path) => !EXEMPT.some((prefix) => path === prefix || path.startsWith(prefix)));
}

/** The index just past the literal opening at `start`, escapes honoured; a line breaks a stray quote. */
function pastLiteral(source: string, start: number): number {
	const quote = source[start] as string;
	let index = start + 1;
	while (index < source.length) {
		const char = source[index] as string;
		if (char === "\\") {
			index += 2;
			continue;
		}
		if (char === quote) return index + 1;
		// A quote that never closes is a regex or a typo, not a literal this reader should swallow.
		if (quote !== "`" && char === "\n") return index;
		index += 1;
	}
	return source.length;
}

/**
 * One TypeScript file's comments, joined — the half of it that makes claims.
 *
 * `//` and `/* … *​/` are the two shapes a comment takes, and both are prose: a path inside one is
 * backticked, which is how this repository writes a citation. Everything outside them that opens a
 * quote is a literal, and `//` inside a literal is not a comment.
 */
function commentsIn(source: string): string {
	const found: string[] = [];
	let index = 0;
	while (index < source.length) {
		const char = source[index] as string;
		const next = source[index + 1];
		if (char === "/" && next === "/") {
			const end = source.indexOf("\n", index);
			found.push(source.slice(index, end < 0 ? undefined : end));
			index = end < 0 ? source.length : end;
			continue;
		}
		if (char === "/" && next === "*") {
			const end = source.indexOf("*/", index + 2);
			found.push(source.slice(index, end < 0 ? undefined : end + 2));
			index = end < 0 ? source.length : end + 2;
			continue;
		}
		index = char === '"' || char === "'" || char === "`" ? pastLiteral(source, index) : index + 1;
	}
	return found.join("\n");
}

/** Every distinct test path one text cites, in the order it first appears. */
function citedIn(text: string): string[] {
	return [...new Set([...text.matchAll(CITED)].map((match) => match[0]))];
}

export const testDocs: Law = {
	id: "test-docs",
	why: "every test a document or a source comment names exists, and test/README.md lists every root contract the manifest declares",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		for (const path of claims(tree)) {
			const text = tree.text(path) ?? "";
			const prose = path.endsWith(".ts") ? commentsIn(text) : text;
			const missing = citedIn(prose).filter((cited) => tree.text(cited) === undefined);
			if (missing.length > 0) {
				problems.push(
					`${path}: cites ${missing.join(", ")}, which the tree does not hold — name the law under test/gates/rules/, or drop the citation`,
				);
			}
		}

		const inventory = tree.text(INVENTORY);
		if (inventory === undefined) {
			problems.push(`${INVENTORY}: the test tree's inventory is gone`);
			return problems;
		}
		const declared = declaredRootSuites();
		const unlisted = declared.filter((path) => !inventory.includes(path));
		const retired = citedIn(inventory).filter((cited) => tree.text(cited) !== undefined && !declared.includes(cited));
		if (unlisted.length > 0) {
			problems.push(`${INVENTORY}: list the contract, so a reader can find it (${unlisted.join(", ")})`);
		}
		if (retired.length > 0) {
			problems.push(
				`${INVENTORY}: the tree holds no root contract there, so name it or drop it (${retired.join(", ")})`,
			);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// The citation the migration actually left: a line pointing at a suite that became a law,
		// which is the one thing this rule exists to catch.
		return withFiles(tree, {
			[INVENTORY]: `${tree.text(INVENTORY) ?? ""}\n\`test/suite-sizes.test.ts\` names every height.\n`,
		});
	},
};
