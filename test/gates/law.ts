/**
 * One package-level law: what it forbids, how it reads a tree, and the tree it must refuse.
 *
 * The last field is the whole idea. A gate's weakest form is a case that asserts an empty list on a
 * tree that happens to be clean — nobody has seen it fail, so nobody knows it can. A law carries its
 * own violation instead, built from the same `Tree` interface the real tree answers, so
 * `laws.test.ts` can hand it both and check the two directions for every law at once.
 */

import type { Tree } from "./tree.ts";

/** One law: an id, the sentence a refusal prints, a pure check, and the tree that must trip it. */
export interface Law {
	/** The stable id a failure names, and the key `test/gates/` files are found by. */
	readonly id: string;
	/** The rule, in one line, as a reader would state it. */
	readonly why: string;
	/** Every violation in the tree it is handed, in its own words; empty when the tree holds none. */
	check(tree: Tree): string[];
	/** The same tree with the one thing this law forbids put back, so the law is shown biting. */
	broken(tree: Tree): Tree;
}
