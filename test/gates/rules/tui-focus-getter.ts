/**
 * A component that answers Pi's focus check can be assigned the flag.
 *
 * Pi's `isFocusable` is `"focused" in component`, and TUI then writes `component.focused = true`
 * when focus moves. A read-only accessor under that name crashes the process on the way back to the
 * editor, so declaring it means declaring both halves — or naming the getter for what it returns.
 * The rule behind it is `lib/surface/tui/README.md`, and the modules that carry it are
 * `lib/surface/tui/README.md`.
 */

import type { Law } from "../law.ts";
import { SCANNED_ROOTS, sourcePaths, type Tree, withFiles } from "../tree.ts";

/** A getter named for the flag Pi writes, and the setter that has to come with it. */
const GETTER = /\bget focused\s*\(/;
const SETTER = /\bset focused\s*\(/;

export const tuiFocusGetter: Law = {
	id: "tui-focus-getter",
	why: "a component declares both halves of Pi's `focused` flag, or names its getter for what it returns",
	check(tree: Tree): string[] {
		return sourcePaths(tree, SCANNED_ROOTS)
			.filter((path) => {
				const text = tree.text(path) ?? "";
				return GETTER.test(text) && !SETTER.test(text);
			})
			.map(
				(path) =>
					`${path}: declares a getter-only \`focused\`; Pi assigns that flag, so add a setter or rename the getter`,
			);
	},
	broken(tree: Tree): Tree {
		return withFiles(tree, {
			"extensions/a/component.ts": "export class Row {\n\tget focused(): boolean {\n\t\treturn false;\n\t}\n}\n",
		});
	},
};
