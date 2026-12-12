/**
 * Every relative doc link resolves inside the repository, anchor included.
 *
 * A contributor follows every one of these links and renders every one of these anchors on GitHub,
 * and no compiler reads them: a renamed heading, a moved file, or an escape above the root is
 * invisible until a reader hits it. The rule itself is `test/gates/markdown.ts`'s `resolveDocLink`,
 * which the landing door reads too — one rule, not a second copy here.
 */

import { anchorsIn, linksIn, resolveDocLink } from "../markdown.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** Every Markdown page the tree holds, except the changelog: a released entry describes the tree as it was. */
function docs(tree: Tree): string[] {
	return tree.paths().filter((path) => path.endsWith(".md") && path !== "CHANGELOG.md");
}

export const docLinks: Law = {
	id: "doc-links",
	why: "every relative doc link resolves to a file, and every anchor to a heading in it",
	check(tree: Tree): string[] {
		const offenders: string[] = [];
		for (const page of docs(tree)) {
			// A root doc links from the repository's own directory, which has no name to slice off.
			const slash = page.lastIndexOf("/");
			const dir = slash === -1 ? "" : page.slice(0, slash);
			for (const link of linksIn(tree.text(page) ?? "")) {
				const inside = resolveDocLink(dir, link.target);
				const relative = link.target.startsWith("./") || link.target.startsWith("../");
				if (relative && inside === undefined) {
					offenders.push(`${page}: ${link.link} (outside the repository)`);
					continue;
				}
				if (!relative && link.target !== "") continue;
				const target = link.target === "" ? page : (inside ?? "");
				// A tree holds files, so a directory is the paths under it: a page may link to a folder.
				const text = tree.text(target);
				const folder = target.endsWith("/") ? target.slice(0, -1) : target;
				if (text === undefined && !tree.paths().some((path) => path.startsWith(`${folder}/`))) {
					offenders.push(`${page}: ${link.link} (no such path)`);
					continue;
				}
				if (link.anchor !== "" && (text === undefined || !anchorsIn(text).has(link.anchor))) {
					offenders.push(`${page}: ${link.link} (no such anchor)`);
				}
			}
		}
		return offenders;
	},
	broken(tree: Tree): Tree {
		// A page that links to a file nobody wrote: the failure a moved module leaves behind.
		return withFiles(tree, { "docs/gap.md": "See [the helper](./nowhere.ts) for the rule.\n" });
	},
};
