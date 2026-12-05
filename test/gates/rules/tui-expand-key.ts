/**
 * An extension binds the expand affordance to the shared keybinding id.
 *
 * Two spellings are refused: Pi's raw id, which skips the kit's export, and a literal `Ctrl+O`,
 * which ignores a rebound keybinding. The one place the id belongs is
 * `lib/surface/tui/glyphs.ts`'s `EXPAND_KEYBINDING`, drawn through `keyText`.
 */

import type { Law } from "../law.ts";
import { EXTENSION_ROOTS, sourcePaths, type Tree, withFiles } from "../tree.ts";

/** The raw expand keybinding id; import `EXPAND_KEYBINDING` from `lib/surface/tui/glyphs.ts`. */
const RAW_EXPAND_KEY = /"app\.tools\.expand"/;

/** A literal expand key, which ignores a rebound keybinding. */
const LITERAL_EXPAND_KEY = /Ctrl\+O|ctrl\+o/;

export const tuiExpandKey: Law = {
	id: "tui-expand-key",
	why: "an extension names the expand affordance through `EXPAND_KEYBINDING`, never a raw id or a literal key",
	check(tree: Tree): string[] {
		const offenders: string[] = [];
		for (const path of sourcePaths(tree, EXTENSION_ROOTS)) {
			(tree.text(path) ?? "").split("\n").forEach((line, index) => {
				if (RAW_EXPAND_KEY.test(line)) {
					offenders.push(`${path}:${index + 1}: import EXPAND_KEYBINDING from lib/surface/tui/glyphs.ts`);
				}
				if (LITERAL_EXPAND_KEY.test(line)) {
					offenders.push(`${path}:${index + 1}: use keyText(EXPAND_KEYBINDING), not a literal key`);
				}
			});
		}
		return offenders;
	},
	broken(tree: Tree): Tree {
		return withFiles(tree, {
			"extensions/a/tool.ts": 'export const hint = "app.tools.expand";\n',
		});
	},
};
