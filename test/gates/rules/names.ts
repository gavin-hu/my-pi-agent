/**
 * A directory is a subject, never a residue.
 *
 * `domain/`, `core/`, `shared/`, `helpers/` and their kin are names by exclusion: they say what a
 * folder is *not* — not the view, not the platform, not this one — so anything could land in them and
 * a reader learns nothing from the path. The ladder in `test/layering.test.ts` is only legible because
 * every segment of it is a thing, so this law holds the other half of that: the banned words, over the
 * one tree where the naming is a contract rather than a choice.
 *
 * The scope is `lib/`'s directories **below its root**: `lib/` itself is the name of the library and
 * `test/helpers/` is a `layout` tier, so neither is a residue, and an extension's own directories are
 * its own business. A residue name arriving under `extensions/` is a rename on that extension's card.
 */

import type { Law } from "../law.ts";
import { insideOf } from "../graph.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The words a directory may not carry: each describes what a folder is not. */
const BANNED: readonly string[] = [
	"domain",
	"core",
	"common",
	"shared",
	"utils",
	"helpers",
	"misc",
	"internal",
	"lib",
	"model",
];

/** Every directory below a package's `lib/`, by the repository path that carries it. */
function directories(tree: Tree): { path: string; name: string }[] {
	const found: { path: string; name: string }[] = [];
	for (const file of tree.paths()) {
		// Read as the owning package spells it, so `lib/base/x.ts` and `packages/pi-bytefly/lib/base/x.ts`
		// are one answer and the repository prefix is put back on the path a reader sees.
		const inside = insideOf(tree, file);
		const parts = inside.split("/");
		if (parts[0] !== "lib") continue;
		const prefix = file.slice(0, file.length - inside.length);
		// `lib` is the root and the last segment is the file: what is left is a directory, in order.
		for (let index = 1; index < parts.length - 1; index += 1) {
			const name = parts[index];
			if (name === undefined) continue;
			found.push({ path: `${prefix}${parts.slice(0, index + 1).join("/")}`, name });
		}
	}
	return found;
}

export const names: Law = {
	id: "names",
	why: "a directory below `lib/` names a subject, never a residue like `domain/`, `core/` or `shared/`",
	check(tree: Tree): string[] {
		const seen = directories(tree);
		if (seen.length <= 20) return [`${seen.length} directories under lib/; the walk stopped resolving`];
		const banned = new Set(BANNED);
		const offenders = new Map<string, string>();
		for (const { path: dir, name } of seen) {
			if (banned.has(name) && !offenders.has(dir)) offenders.set(dir, name);
		}
		return [...offenders].map(
			([dir, name]) => `${dir}: \`${name}\` is a residue — name the subject the folder holds, not what it is not`,
		);
	},
	broken(tree: Tree): Tree {
		// A folder named by exclusion, one level under a layer that has real subjects beside it.
		return withFiles(tree, { "lib/surface/domain/thing.ts": "export const thing = 1;\n" });
	},
};
