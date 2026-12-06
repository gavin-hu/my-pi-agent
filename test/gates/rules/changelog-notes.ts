/**
 * The changelog file's own two facts.
 *
 * The release derives the window from the cards a range landed (the script's own cases live beside
 * it, in `scripts/changelog.test.ts`); what the *file* may never carry is this law's half: no bullet
 * names a card, because a public list that did would render a link to a record nobody outside this
 * machine can open, and every window still reads as a release window with something to say.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The file every release rewrites, and no branch edits. */
const CHANGELOG = "CHANGELOG.md";

export const changelogNotes: Law = {
	id: "changelog-notes",
	why: "the changelog names no card, and every window it holds carries at least one bullet",
	check(tree: Tree): string[] {
		const text = tree.text(CHANGELOG);
		if (text === undefined) return [`${CHANGELOG}: the file is gone`];
		const problems: string[] = [];
		const named = text.match(/\(#\d+\)/g) ?? [];
		if (named.length > 0) {
			problems.push(
				`${CHANGELOG}: names ${named.length} card${named.length === 1 ? "" : "s"} (${named.join(", ")}); a reader outside this machine cannot open one`,
			);
		}
		const windows = text.split(/^## \[/m).slice(1);
		if (windows.length <= 1) problems.push(`${CHANGELOG}: reads as ${windows.length} window, not a history`);
		for (const window of windows) {
			const title = window.split("\n", 1)[0] ?? "";
			// A release commit moves every bullet under its dated heading and leaves `[Unreleased]`
			// in place and empty, which is the tree a publish checks out: that one window may hold
			// nothing, and every dated one still has to say something.
			if (title.startsWith("Unreleased]")) continue;
			if (!window.split("\n").some((line) => line.startsWith("- "))) {
				problems.push(`${CHANGELOG}: the window starting "${title}" carries no bullet`);
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A bullet that names its card: the link a public page must not render.
		const text = tree.text(CHANGELOG) ?? "";
		return withFiles(tree, { [CHANGELOG]: text.replace("- ", "- `board`: a line (#1256)\n\n- ") });
	},
};
