/**
 * A page read has one home, and this is what says which.
 *
 * `test/helpers/dom.ts` declared the sliver a predicate may touch and said "here and nowhere else",
 * and nothing enforced it — so the two suites that needed a box forked their own shape
 * (`SubjectSpan`, `Range`, `Box`) and the palette inlined two casts of one element. The invariant
 * was prose, and prose does not fail a pull request.
 *
 * The unit a read is now written in is the read: one function per question, in
 * `test/helpers/dom/reads/`, with serializable arguments and a plain value back. Two agents adding a
 * question contend on nothing, which is the reason the shared *shape* was the wrong unit.
 *
 * Three forms are a read and must come from there:
 *
 * - `$eval` and `$$eval`, whose whole purpose is to hand a predicate into the page.
 * - `evaluate` whose callback touches the document. A bare `evaluate` is not caught, because the
 *   common one is an **action** — `page.evaluate(() => window.bfPalette.open())` — and a rule that
 *   could not tell an action from a read would push commands into a directory of measurements.
 * - `waitForFunction` is deliberately not one: its predicate is a condition a wait consumes, and
 *   `browser-budget` is the law that owns what a case may wait on.
 *
 * `PENDING` is the ceiling, at the granularity the migration happens: a root whose files still read
 * the page is named with the reason, a root that has moved must be clean, and an entry with nothing
 * left to fix fails as stale. So the list may only fall, and a fourth extension that starts reading
 * the page directly is refused until someone names it.
 */

import ts from "typescript";
import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The one place a read may be written. */
const READS_HOME = "test/helpers/dom/reads/";

/** Where a read may be written, and so where one must not be. */
const SCANNED_ROOTS = ["extensions/", "test/helpers/"] as const;

/** The document members that make an `evaluate` callback a read rather than a command. */
const READS_MEMBERS = ["querySelector", "querySelectorAll", "activeElement", "createRange", "getBoundingClientRect"];

/**
 * The roots that still read the page directly, and the card that owes each one.
 *
 * A root rather than a file, because that is how the work is cut: a helper and the suites that read
 * through it move in one change, so naming the files separately would be a list that grows as the
 * migration shrinks. Every entry is one card, and an entry with no offending file left is a card
 * that landed.
 */
const PENDING: readonly { root: string; why: string }[] = [
	{
		root: "extensions/team/",
		why: "its 21 suites read through `test/helpers/board-dom.ts`, whose three reads move with them in one change",
	},
	{
		root: "extensions/codebase/view/review/",
		why: "its 10 suites read through `test/helpers/review-browser.ts`, whose `ReviewDom` is a view of globalThis by design and needs its own read shapes",
	},
	{
		root: "extensions/plan/",
		why: "its 14 suites read through `test/helpers/plan-browser.ts`, which re-exports the one shape they share",
	},
	{
		root: "test/helpers/",
		why: "the three helpers the unmigrated extensions read through; the reads' own home is exempt, and these go with the roots that caused them",
	},
];

/** Whether one call expression is a page read the law cares about. */
function isRead(node: ts.CallExpression, source: ts.SourceFile): boolean {
	if (!ts.isPropertyAccessExpression(node.expression)) return false;
	const name = node.expression.name.text;
	if (name === "$eval" || name === "$$eval") return true;
	if (name !== "evaluate") return false;
	const body = node.arguments[0];
	if (body === undefined) return false;
	const text = body.getText(source);
	return READS_MEMBERS.some((member) => text.includes(member));
}

/** Every offending call in one file, as `path:line` messages. */
function problemsIn(path: string, text: string): string[] {
	const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node) && isRead(node, source)) {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
			found.push(
				`${path}:${line + 1}: a page read written here — put the question in \`${READS_HOME}\` as one function and call it, so two agents never contend on one shape`,
			);
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}

/** Every file the law reads: the suites, the helpers, and the reads' own home left out. */
function scanned(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => {
			const row = insideOf(tree, path);
			return SCANNED_ROOTS.some((root) => row.startsWith(root));
		})
		.filter((path) => path.endsWith(".ts"))
		.filter((path) => !path.startsWith(READS_HOME))
		.sort();
}

/** Whether a scanned file's root is one the migration has not reached: the rows name a package-relative row. */
function pendingRootOf(tree: Tree, path: string): string | undefined {
	const row = insideOf(tree, path);
	return PENDING.find((entry) => row.startsWith(entry.root))?.root;
}

export const domReads: Law = {
	id: "dom-reads",
	why: "a page read is a function in test/helpers/dom/reads/, so no two suites fork the DOM shape to ask a new question",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const paths = scanned(tree);
		// A walk that found nothing would make the scan below vacuous.
		if (paths.length === 0) problems.push("no suite or helper was found, so the read scan proves nothing");

		const offending = new Set<string>();
		for (const path of paths) {
			const found = problemsIn(path, tree.text(path) ?? "");
			if (found.length === 0) continue;
			const pending = pendingRootOf(tree, path);
			if (pending === undefined) {
				problems.push(...found);
				continue;
			}
			offending.add(pending);
		}

		// The ceiling: a root with nothing left to fix is a card that landed, and its entry goes.
		for (const entry of PENDING) {
			if (offending.has(entry.root)) continue;
			problems.push(
				`${entry.root}: no page read is written there any more — drop the row, so the list is what is left rather than what was`,
			);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// One suite reading a box for itself, which is the fork this law exists to refuse.
		return withFiles(tree, {
			"extensions/codebase/view/browse/inline-read.test.ts":
				'const box = await page.$eval(".bf-context--subject", (node) => node.getBoundingClientRect());\n',
		});
	},
};
