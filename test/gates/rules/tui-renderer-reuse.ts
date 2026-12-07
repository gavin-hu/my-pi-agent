/**
 * A tool renderer reuses `context.lastComponent` instead of rebuilding a frame.
 *
 * The rule behind it is `lib/surface/tui/README.md`: a frame is expensive, and Pi hands a renderer the
 * component it drew last so an unchanged frame is not rebuilt from scratch. A `renderCall(` /
 * `renderResult(` definition without that reuse is the shape this law refuses.
 */

import type { Law } from "../law.ts";
import { SCANNED_ROOTS, sourcePaths, type Tree, withFiles } from "../tree.ts";

/** A `renderCall(` / `renderResult(` definition at the start of a line. */
const RENDERER_DEF = /^\s*(?:async\s+)?render(?:Call|Result)\s*\(/m;

export const tuiRendererReuse: Law = {
	id: "tui-renderer-reuse",
	why: "a tool renderer reuses `context.lastComponent` rather than rebuilding the frame",
	check(tree: Tree): string[] {
		return sourcePaths(tree, SCANNED_ROOTS)
			.filter((path) => {
				const text = tree.text(path) ?? "";
				return RENDERER_DEF.test(text) && !text.includes("lastComponent");
			})
			.map((path) => `${path}: renderer does not reuse context.lastComponent`);
	},
	broken(tree: Tree): Tree {
		return withFiles(tree, {
			"extensions/a/tool.ts": "export const view = {\n\trenderCall() {\n\t\treturn undefined;\n\t},\n};\n",
		});
	},
};
