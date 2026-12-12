/**
 * What a browser suite is allowed to wait on, and which suites the layer declares.
 *
 * A page closed behind a network wait is a page whose readiness nobody named. `networkidle` is the one
 * spelling that looks like a condition and is a clock: Playwright resolves it after five hundred
 * milliseconds in which the page made no request, whatever the document is doing. The scan reads the
 * AST rather than the text, because a string in a comment or an assertion is not a wait, and it covers
 * `test/helpers/` as well as the suites — one floor lived in a helper, so five files paid it without
 * naming it once.
 *
 * The second half is the layer itself: `test/helpers/browser-suites.ts` must name every extension
 * suite that boots a browser and only those. There is no tier under it — a gate that ran four suites
 * and ignored forty-three could be green while the layer was red, which is the trade this card took
 * away.
 */

import ts from "typescript";
import { BROWSER_SUITES } from "../../helpers/browser-suites.ts";
import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The roots whose sources the wait scan covers. */
const SCANNED_ROOTS = ["extensions/", "lib/", "scripts/", "test/"] as const;

/**
 * The files that may still carry a floor, and the card that owes its conversion.
 *
 * A whole-file entry rather than a line: the five waits in that file are one card's work, and a line
 * number would be rewritten by the first edit above it.
 */
const NETWORKIDLE_EXCEPTIONS: readonly { path: string; why: string }[] = [
	{
		path: "extensions/codebase/view/review/interaction.test.ts",
		why: "#885 (sam) holds this file; its five waits convert with that card, and this entry goes then",
	},
];

/** The message one offending wait reports. */
function networkidleOffence(path: string, line: number, form: string): string {
	return `${path}:${line}: waits on \`${form}\` — that is Playwright's idle floor, not the page's readiness; wait on the condition the assertion reads (\`load\` plus the page's own first paint)`;
}

/** Whether an object-literal key is the name given. */
function isKeyed(name: ts.PropertyName, wanted: string): boolean {
	if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text === wanted;
	return false;
}

/** Every network-idle wait in one source, except the files the exception list names. */
function networkidleProblems(path: string, text: string): string[] {
	if (NETWORKIDLE_EXCEPTIONS.some((entry) => entry.path === path)) return [];
	const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (
			ts.isPropertyAssignment(node) &&
			isKeyed(node.name, "waitUntil") &&
			ts.isStringLiteral(node.initializer) &&
			node.initializer.text === "networkidle"
		) {
			const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
			found.push(networkidleOffence(path, line + 1, "networkidle"));
		}
		if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			node.expression.name.text === "waitForLoadState"
		) {
			const state = node.arguments[0];
			if (state !== undefined && ts.isStringLiteral(state) && state.text === "networkidle") {
				const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
				found.push(networkidleOffence(path, line + 1, "waitForLoadState('networkidle')"));
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

/** Every source the wait scan reads: the suites, and the helpers that wait for them. */
function guardedSources(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => {
			const row = insideOf(tree, path);
			return SCANNED_ROOTS.some((root) => row.startsWith(root));
		})
		.filter((path) => path.endsWith(".test.ts") || path.startsWith("test/helpers/"))
		.filter((path) => path.endsWith(".ts"));
}

/** One boot helper's import, as a suite that drives Chrome reaches it. */
const BOOT_IMPORT = /test\/helpers\/(?:browser|board-browser|plan-browser|review-browser)\.ts/;

/** The extension suites that import a boot helper, sorted. */
function bootingSuites(tree: Tree): string[] {
	return guardedSources(tree)
		.filter((path) => insideOf(tree, path).startsWith("extensions/") && path.endsWith(".test.ts"))
		.filter((path) => BOOT_IMPORT.test(tree.text(path) ?? ""))
		.sort();
}

export const browserBudget: Law = {
	id: "browser-budget",
	why: "no suite or helper waits on Playwright's idle floor, and the browser layer names every suite that boots a browser and only those",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const sources = guardedSources(tree);
		// A walk that found nothing would make the scan below vacuous.
		if (sources.length === 0) problems.push("no suite or helper was found, so the wait scan proves nothing");
		// Reported by the row inside its package, so a suite that moves between packages keeps its entry.
		const full = new Map(sources.map((path) => [insideOf(tree, path), path]));
		for (const [row, path] of full) problems.push(...networkidleProblems(row, tree.text(path) ?? ""));

		// A file-level pin is a promise too: once the card lands, the entry has to go with the floor.
		for (const entry of NETWORKIDLE_EXCEPTIONS) {
			const path = full.get(entry.path);
			if (path === undefined || !(tree.text(path) ?? "").includes("networkidle")) {
				problems.push(`${entry.path}: no networkidle left; drop the entry with the card it names`);
			}
		}
		if (NETWORKIDLE_EXCEPTIONS.length !== 1) {
			problems.push(
				`${NETWORKIDLE_EXCEPTIONS.length} idle-wait exceptions: a second entry is a second card that never landed`,
			);
		}

		const declared = [...BROWSER_SUITES].sort();
		const booting = bootingSuites(tree);
		const missing = booting.filter((path) => !declared.includes(path));
		const stale = declared.filter((path) => !booting.includes(path));
		for (const path of missing)
			problems.push(
				`${path}: a browser suite missing from test/helpers/browser-suites.ts — declare it, so the hook rule covers it`,
			);
		for (const path of stale)
			problems.push(`${path}: declared as a browser suite but imports no boot helper — drop the entry or the import`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// One suite waiting on Playwright's idle floor: the clock that looks like a readiness condition.
		return withFiles(tree, {
			"test/idle-probe.test.ts": 'await page.goto(url, { waitUntil: "networkidle" });\n',
		});
	},
};
