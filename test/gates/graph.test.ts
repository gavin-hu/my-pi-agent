/**
 * The graph seam's own cases: without them the seam is proved only by the laws that already worked.
 *
 * `test/gates/graph.ts` reads a `Tree` where `test/helpers/graph.ts` reads the disk, and the two answer
 * different questions on purpose: placement counts every edge (a deferred `import()` and an `import
 * type` included), while a cost counts only what loads a value when the module registers. Both
 * behaviours are asserted here, on fixtures, so a converted law's green cannot stand in for them.
 */

import { describe, expect, test } from "bun:test";
import { edgesOf, entriesOf, join, reach, resolveSpecifier } from "./graph.ts";
import { treeOf } from "./tree.ts";

/** A tree with one module importing three ways, and a type-only import that must not load. */
const TREE = treeOf({
	"extensions/a/index.ts": [
		'import { one } from "./one.ts";',
		'import type { Shape } from "./shape.ts";',
		'import { two } from "./two.ts";',
		'export const load = async (): Promise<unknown> => await import("./three.ts");',
	].join("\n"),
	"extensions/a/one.ts": 'export { two } from "./two.ts";\nexport const one = 1;\n',
	"extensions/a/two.ts": "export const two = 2;\n",
	"extensions/a/three.ts": "export const three = 3;\n",
	"extensions/a/shape.ts": "export interface Shape {\n\tkind: string;\n}\n",
});

describe("edges", () => {
	test("reads a static import, a type-only import and a dynamic one, and says which loads a value", () => {
		const edges = edgesOf(TREE, "extensions/a/index.ts");
		expect(edges.map((edge) => `${edge.specifier}:${edge.loadsValue}`)).toEqual([
			"./one.ts:true",
			"./shape.ts:false",
			"./two.ts:true",
			"./three.ts:true",
		]);
	});

	test("a static-only read drops the type-only import and the deferred load", () => {
		expect(edgesOf(TREE, "extensions/a/index.ts", true).map((edge) => edge.specifier)).toEqual([
			"./one.ts",
			"./two.ts",
		]);
	});

	test("a file the tree does not hold has no edges, rather than an error", () => {
		expect(edgesOf(TREE, "extensions/a/absent.ts")).toEqual([]);
	});
});

describe("resolution", () => {
	test("finds a module with its extension, without it, or as a directory's index", () => {
		expect(resolveSpecifier(TREE, "extensions/a/index.ts", "./one.ts")).toBe("extensions/a/one.ts");
		expect(resolveSpecifier(TREE, "extensions/a/index.ts", "./one")).toBe("extensions/a/one.ts");
		expect(resolveSpecifier(treeOf({ "lib/dir/index.ts": "export const x = 1;\n" }), "lib/user.ts", "./dir")).toBe(
			"lib/dir/index.ts",
		);
	});

	test("a package name and a missing file both answer nothing", () => {
		expect(resolveSpecifier(TREE, "extensions/a/index.ts", "node:path")).toBeUndefined();
		expect(resolveSpecifier(TREE, "extensions/a/index.ts", "./absent.ts")).toBeUndefined();
	});

	test("folds a parent step, and never leaves the root", () => {
		expect(join("extensions/a", "../a/one.ts")).toBe("extensions/a/one.ts");
		expect(join("", "../lib/x.ts")).toBe("lib/x.ts");
	});
});

describe("reach", () => {
	test("counts what loads when the module registers, and both halves when it is placement", () => {
		// Placement: everything the file depends on, the deferred and type-only edges included.
		expect([...reach(TREE, "extensions/a/index.ts")].sort()).toEqual([
			"extensions/a/index.ts",
			"extensions/a/one.ts",
			"extensions/a/shape.ts",
			"extensions/a/three.ts",
			"extensions/a/two.ts",
		]);
		// Cost: what an entry evaluates at registration, so no deferred load and no type-only import.
		expect([...reach(TREE, "extensions/a/index.ts", true)].sort()).toEqual([
			"extensions/a/index.ts",
			"extensions/a/one.ts",
			"extensions/a/two.ts",
		]);
	});

	test("names the entries the tree holds, and only those", () => {
		expect(entriesOf(TREE)).toEqual(["extensions/a/index.ts"]);
		expect(entriesOf(treeOf({ "extensions/a/view/face.ts": "export const face = 1;\n" }))).toEqual([]);
	});
});
