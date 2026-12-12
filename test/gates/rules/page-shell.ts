/**
 * The shell's zones belong to the shell.
 *
 * Three pages used to re-declare them in their own layer: the collapse's summary rule (because the
 * components layer beats the shell's copy), the sidebar's pinning, and a body grid with a third
 * track. Each was a page paying for a kit rule, and each was invisible to every suite — a page's
 * rule looks like any other in a stylesheet it ships.
 *
 * So this reads the pages' own sheets for a **rule** that selects the shell: a class followed by a
 * block, a comma, a descendant space or a part. Markup is not a rule — `class="bf-app__group"` names
 * a zone the frame emits and passes in, and a client may query one — so the lookahead is what tells
 * the two apart. Comments are stripped first: prose may cite a selector, a sheet may not write it.
 */

import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A selector naming the shell: `.bf-app__*` or the collapse's `.bf-panel__summary`, then a rule. */
const SHELL_SELECTOR = /\.bf-(?:app__[a-z0-9-]+|panel__summary)(?=[\s,{:]|$)/;

/** One module's text without its comments, so a citation in prose is not a declaration. */
function withoutComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^[\t ]*\/\/.*$/gm, " ");
}

/** The page sources: everything under `extensions/` that a page ships as code. */
function pageSources(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => insideOf(tree, path).startsWith("extensions/"))
		.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"));
}

export const pageShell: Law = {
	id: "page-shell",
	why: "a page owns its rows and its content: the shell's zones, its pinning and its collapse's summary are the kit's",
	check(tree: Tree): string[] {
		const pages = pageSources(tree);
		// A page that re-states the shell is found by reading pages; an empty walk would say it found none.
		const floor = pages.length <= 100 ? [`${pages.length} page sources; the walk stopped resolving`] : [];
		return [
			...floor,
			...pages
				.filter((path) => SHELL_SELECTOR.test(withoutComments(tree.text(path) ?? "")))
				.map(
					(path) =>
						`${path}: states a rule for the shell; a page keeps its rows and its content, and the frame keeps .bf-app__* and the collapse's summary`,
				),
		];
	},
	broken(tree: Tree): Tree {
		// A page stylesheet reaching into the shell's body: the three patches this law replaced.
		return withFiles(tree, {
			"extensions/example/view/styles.ts":
				"export const CSS = `.bf-app__body{grid-template-columns:260px minmax(0,1fr) 260px}`;\n",
		});
	},
};
