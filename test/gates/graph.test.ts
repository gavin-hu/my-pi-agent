/**
 * The graph seam's own cases: without them the seam is proved only by the laws that already worked.
 *
 * `test/gates/graph.ts` reads a `Tree` where `test/helpers/graph.ts` reads the disk, and the two answer
 * different questions on purpose: placement counts every edge (a deferred `import()` and an `import
 * type` included), while a cost counts only what loads a value when the module registers. Both
 * behaviours are asserted here, on fixtures, so a converted law's green cannot stand in for them.
 */

import { describe, expect, test } from "bun:test";
import { entryName } from "../helpers/graph.ts";
import { manifestAt, packageOf, packageRoots, type PackageManifest } from "../helpers/packages.ts";
import { edgesOf, entriesOf, insideOf, join, packageOfPath, packagesOf, reach, resolveSpecifier } from "./graph.ts";
import { kindDirs, sourcePaths, treeOf, withFiles } from "./tree.ts";

/** A tree with one module importing three ways, and a type-only import that must not load. */
const TREE = treeOf({
	"package.json": JSON.stringify({ name: "@gavin-hu/bytefly", pi: { extensions: ["./extensions/a/index.ts"] } }),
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

describe("package specifiers", () => {
	// A tree after the move: one package at the root and one under `packages/`, each naming itself and
	// declaring its own entry, and the facet importing the base by name the way a facet does.
	const PACKAGED = treeOf({
		"package.json": JSON.stringify({ name: "@gavin-hu/bytefly", pi: { extensions: ["./extensions/a/index.ts"] } }),
		"lib/card.ts": "export const card = 1;\n",
		"lib/dir/index.ts": "export const dir = 1;\n",
		"packages/bytefly/package.json": JSON.stringify({
			name: "@gavin-hu/bytefly-board",
			pi: { extensions: ["./extensions/board/index.ts"] },
		}),
		"packages/bytefly/extensions/board/index.ts":
			'import { card } from "@gavin-hu/bytefly/lib/card.ts";\nexport const board = card;\n',
	});

	test("resolves under the package root that declares the name, with extension, without, or as an index", () => {
		expect(resolveSpecifier(PACKAGED, "extensions/a/index.ts", "@gavin-hu/bytefly/lib/card.ts")).toBe("lib/card.ts");
		expect(resolveSpecifier(PACKAGED, "extensions/a/index.ts", "@gavin-hu/bytefly/lib/card")).toBe("lib/card.ts");
		expect(resolveSpecifier(PACKAGED, "extensions/a/index.ts", "@gavin-hu/bytefly/lib/dir")).toBe("lib/dir/index.ts");
	});

	test("follows a package specifier from the entry inside another package", () => {
		const board = "packages/bytefly/extensions/board/index.ts";
		expect(resolveSpecifier(PACKAGED, board, "@gavin-hu/bytefly/lib/card")).toBe("lib/card.ts");
		expect([...reach(PACKAGED, board)].sort()).toEqual(["lib/card.ts", board]);
	});

	test("a package the tree does not hold, a bare package name and an escaping path all answer nothing", () => {
		expect(resolveSpecifier(PACKAGED, "lib/card.ts", "@earendil-works/pi-tui")).toBeUndefined();
		expect(resolveSpecifier(PACKAGED, "lib/card.ts", "typebox")).toBeUndefined();
		expect(resolveSpecifier(PACKAGED, "lib/card.ts", "@gavin-hu/bytefly")).toBeUndefined();
		expect(
			resolveSpecifier(PACKAGED, "lib/card.ts", "@gavin-hu/bytefly/../packages/pi-bytefly/lib/card.ts"),
		).toBeUndefined();
	});

	test("one tree's package roots are not another's", () => {
		const unclaimed = treeOf({ "lib/card.ts": "export const card = 1;\n" });
		expect(resolveSpecifier(PACKAGED, "lib/card.ts", "@gavin-hu/bytefly/lib/card")).toBe("lib/card.ts");
		expect(resolveSpecifier(unclaimed, "lib/card.ts", "@gavin-hu/bytefly/lib/card")).toBeUndefined();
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

	test("names the entries the manifests declare, at whichever depth the package sits", () => {
		expect(entriesOf(TREE)).toEqual(["extensions/a/index.ts"]);
		const moved = withFiles(TREE, {
			"packages/bytefly/package.json": JSON.stringify({
				name: "@gavin-hu/bytefly-board",
				pi: { extensions: ["./extensions/board/index.ts"] },
			}),
			"packages/bytefly/extensions/board/index.ts": "export const board = 1;\n",
		});
		expect(entriesOf(moved)).toEqual(["extensions/a/index.ts", "packages/bytefly/extensions/board/index.ts"]);
	});

	test("a directory with an index that no manifest declares is not an entry", () => {
		const undeclared = treeOf({
			"package.json": JSON.stringify({ name: "@gavin-hu/bytefly", pi: { extensions: ["./extensions/a/index.ts"] } }),
			"extensions/a/index.ts": "export const a = 1;\n",
			"extensions/b/index.ts": "export const b = 1;\n",
		});
		expect(entriesOf(undeclared)).toEqual(["extensions/a/index.ts"]);
	});

	test("an entry's name is the directory that holds it, at whichever depth the package sits", () => {
		expect(entryName("extensions/board/index.ts")).toBe("board");
		expect(entryName("packages/bytefly/extensions/board/index.ts")).toBe("board");
	});

	test("a tree with no manifest, or one that does not parse, answers no entries rather than throwing", () => {
		expect(entriesOf(treeOf({ "extensions/a/index.ts": "export const a = 1;\n" }))).toEqual([]);
		const halfWritten = treeOf({
			"package.json": "{",
			"packages/bytefly/package.json": JSON.stringify({ pi: { extensions: ["./extensions/board/index.ts"] } }),
			"packages/bytefly/extensions/board/index.ts": "export const board = 1;\n",
		});
		expect(entriesOf(halfWritten)).toEqual(["packages/bytefly/extensions/board/index.ts"]);
	});
});

describe("the package manifest", () => {
	// One shape, two readers: a law reads it through `packagesOf`, an on-disk gate through
	// `packageRoots`. The fields are the questions the split's laws ask — what it is called, whether
	// it publishes, what its tarball carries, what it depends on — so a case here is what keeps a
	// fixture and the checkout answering the same question the same way.
	const MANIFEST = JSON.stringify({
		name: "@gavin-hu/pi-bytefly-code",
		private: false,
		pi: { extensions: ["./extensions/codebase/index.ts"] },
		files: ["extensions/**", "!**/*.test.ts"],
		dependencies: { "@gavin-hu/pi-bytefly": "0.35.0" },
	});

	/** One manifest a case can rely on: the parse is exercised by the cases that ask it to fail. */
	function read(source: Record<string, unknown>, root = ""): PackageManifest {
		const manifest = manifestAt(root, JSON.stringify(source));
		if (manifest === undefined) throw new Error("the fixture manifest must parse");
		return manifest;
	}

	test("reads the name, the publication, the entries, the files and the dependencies", () => {
		expect(manifestAt("packages/pi-bytefly-code", MANIFEST)).toEqual({
			root: "packages/pi-bytefly-code",
			name: "@gavin-hu/pi-bytefly-code",
			private: false,
			entries: ["./extensions/codebase/index.ts"],
			files: ["extensions/**", "!**/*.test.ts"],
			dependencies: ["@gavin-hu/pi-bytefly"],
			version: "",
			skills: [],
			themes: [],
			image: "",
			description: "",
			packageManager: "",
			engines: {},
			peerDependencies: {},
			publishConfig: undefined,
		});
	});

	test("answers a manifest it cannot read, or one that names nothing, rather than throwing", () => {
		expect(manifestAt("", undefined)).toBeUndefined();
		expect(manifestAt("", "{")).toBeUndefined();
		expect(manifestAt("", "[]")).toBeUndefined();
		expect(manifestAt("", "{}")).toEqual({
			root: "",
			name: "",
			private: false,
			entries: [],
			files: [],
			dependencies: [],
			version: "",
			skills: [],
			themes: [],
			image: "",
			description: "",
			packageManager: "",
			engines: {},
			peerDependencies: {},
			publishConfig: undefined,
		});
	});

	test("finds every manifest the tree holds, the root one rooted at the empty path", () => {
		const two = treeOf({
			"package.json": JSON.stringify({ name: "@gavin-hu/my-pi-agent", private: true }),
			"packages/pi-bytefly/package.json": JSON.stringify({ name: "@gavin-hu/pi-bytefly" }),
			"packages/absent/readme.md": "no manifest\n",
		});
		expect(packagesOf(two).map((pkg) => `${pkg.root}:${pkg.name}`)).toEqual([
			":@gavin-hu/my-pi-agent",
			"packages/pi-bytefly:@gavin-hu/pi-bytefly",
		]);
	});

	test("the checkout names its packages, and a path belongs to the deepest root that holds it", () => {
		const roots = packageRoots();
		expect(roots[0]?.name).toBe("@gavin-hu/my-pi-agent");
		expect(packageOf("test/helpers/packages.ts", roots)?.name).toBe("@gavin-hu/my-pi-agent");
		// The root package is the catch-all, so "deepest wins" is what a moved module answers with.
		const pair = [
			read({ name: "@gavin-hu/my-pi-agent" }),
			read({ name: "@gavin-hu/pi-bytefly" }, "packages/pi-bytefly"),
		];
		expect(packageOf("packages/pi-bytefly/lib/base/text.ts", pair)?.name).toBe("@gavin-hu/pi-bytefly");
		expect(packageOf("test/helpers/packages.ts", pair)?.name).toBe("@gavin-hu/my-pi-agent");
	});
});

describe("the package roots a law walks", () => {
	// The shape the split arrives in: a root that still names an entry, a base that holds the library, and a
	// facet beside them. Every rule that walks "the extensions" or "the library" reads these rather than a
	// literal, so this is the fixture that proves one rule reads both layouts.
	const TWO = treeOf({
		"package.json": JSON.stringify({ name: "@gavin-hu/my-pi-agent", private: true }),
		"packages/pi-bytefly/package.json": JSON.stringify({ name: "@gavin-hu/pi-bytefly" }),
		"packages/pi-bytefly/extensions/plan/index.ts": "export const plan = 1;\n",
		"packages/pi-bytefly/lib/base/text.ts": "export const text = 1;\n",
		"packages/pi-bytefly/lib/base/text.test.ts": "export {};\n",
		"packages/pi-bytefly-wechat/package.json": JSON.stringify({ name: "@gavin-hu/pi-bytefly-wechat" }),
		"packages/pi-bytefly-wechat/extensions/wechat/index.ts": "export const wechat = 1;\n",
		"extensions/serve/index.ts": "export const serve = 1;\n",
	});

	test("a path is read as the package that holds it spells it", () => {
		expect(insideOf(TWO, "packages/pi-bytefly/lib/base/text.ts")).toBe("lib/base/text.ts");
		expect(insideOf(TWO, "extensions/serve/index.ts")).toBe("extensions/serve/index.ts");
		expect(packageOfPath(TWO, "packages/pi-bytefly/lib/base/text.ts")?.name).toBe("@gavin-hu/pi-bytefly");
		expect(packageOfPath(TWO, "extensions/serve/index.ts")?.name).toBe("@gavin-hu/my-pi-agent");
	});

	test("one kind is found under every package that holds it, and nowhere it is absent", () => {
		expect(kindDirs(TWO, "extensions/")).toEqual([
			"extensions/",
			"packages/pi-bytefly-wechat/extensions/",
			"packages/pi-bytefly/extensions/",
		]);
		expect(kindDirs(TWO, "lib/")).toEqual(["packages/pi-bytefly/lib/"]);
		expect(kindDirs(TWO, "scripts/")).toEqual([]);
	});

	test("a source walk crosses packages, and a suite is never one of its modules", () => {
		expect(sourcePaths(TWO, ["extensions/", "lib/"])).toEqual([
			"extensions/serve/index.ts",
			"packages/pi-bytefly-wechat/extensions/wechat/index.ts",
			"packages/pi-bytefly/extensions/plan/index.ts",
			"packages/pi-bytefly/lib/base/text.ts",
		]);
	});
});
