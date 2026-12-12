/**
 * A view describes its screen instead of drawing its own frame.
 *
 * A screen's spacing, height and closing rule have one author. A view that calls the frame's own
 * arithmetic keeps a second copy of it, which is how six screens came to hold 5, 6 and 7 rows for one
 * frame. `placeScreen` takes the screen as data instead.
 */

import { insideOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A call that draws a screen's chrome — the frame's own arithmetic, rules and footer. */
const FRAME_CALL = /\b(?:screenFrame|frameRows|screenFooter|plainRule|titleRule)\s*\(/;

/**
 * The view files that still assemble their own frame. The list may only shrink: a file that hands its
 * screen to `placeScreen` deletes its row here, and a new one is refused rather than added.
 */
const HAND_ROLLED_FRAME: readonly string[] = [
	"extensions/memory/view/memory-picker.ts",
	"extensions/question/view/question-screen.ts",
	"extensions/wechat/view/login-screen.ts",
	"extensions/wechat/view/status-screen.ts",
];

export const tuiFrameCall: Law = {
	id: "tui-frame-call",
	why: "a view hands its screen to `placeScreen` instead of drawing the frame's own arithmetic",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const rolling = new Set<string>();
		// The rows are package-relative, and the extension that holds one may be in any package.
		for (const path of tree.paths()) {
			if (!path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
			const row = insideOf(tree, path);
			if (!row.startsWith("extensions/") || !row.includes("/view/")) continue;
			if (!FRAME_CALL.test(tree.text(path) ?? "")) continue;
			if (HAND_ROLLED_FRAME.includes(row)) {
				rolling.add(row);
				continue;
			}
			problems.push(`${row}: draws its own frame; hand the screen to placeScreen`);
		}
		// The list is a debt, so a row whose file stopped drawing its frame must go with the fix.
		for (const path of HAND_ROLLED_FRAME) {
			if (!rolling.has(path)) {
				problems.push(`${path}: no longer draws a frame; drop its row from HAND_ROLLED_FRAME`);
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A view that assembles the frame itself: the second copy the rule refuses.
		return withFiles(tree, {
			"extensions/a/view/screen.ts": "export const rows = screenFrame({ title: 'a', body: [] });\n",
		});
	},
};
