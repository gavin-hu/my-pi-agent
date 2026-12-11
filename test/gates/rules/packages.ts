/**
 * What a package may hold, and what it may reach.
 *
 * Three rules, all about the same mistake: a package that carries a copy of the library instead of
 * importing it, a package that imports a sibling it never declared, and a manifest that names an entry
 * the tree does not hold. The first is what a split looks like when it is done by copying; the second
 * is what it looks like when it is done by hand and the manifest is forgotten; the third is a rename
 * that missed one line.
 *
 * The rules read the tree, not the checkout, so a fixture can hold four files and still be a repository
 * that publishes two packages.
 */

import type { PackageManifest } from "../../helpers/packages.ts";
import { edgesOf, insideOf, join as joinPath, packagesOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A module two packages both hold: its package-relative path, and who holds it. */
function vendored(tree: Tree): string[] {
	const held = new Map<string, string[]>();
	for (const pkg of packagesOf(tree)) {
		const prefix = pkg.root === "" ? "" : `${pkg.root}/`;
		for (const path of tree.paths()) {
			if (prefix !== "" && !path.startsWith(prefix)) continue;
			if (!path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
			// A package's own doubles are its own business; a copy of the library's modules is not.
			if (insideOf(tree, path).startsWith("fixtures/")) continue;
			const inside = insideOf(tree, path);
			const owners = held.get(inside) ?? [];
			if (!owners.includes(pkg.name)) owners.push(pkg.name);
			held.set(inside, owners);
		}
	}
	return [...held.entries()]
		.filter(([, owners]) => owners.length > 1)
		.map(
			([inside, owners]) => `${inside}: held by ${owners.join(", ")} — a facet imports the library, never copies it`,
		);
}

/** The package a specifier names, or nothing when it names a host package or a path. */
function namedPackage(specifier: string, names: readonly string[]): string | undefined {
	let found: string | undefined;
	for (const name of names) {
		if (name === "") continue;
		if (specifier !== name && !specifier.startsWith(`${name}/`)) continue;
		if (found === undefined || name.length > found.length) found = name;
	}
	return found;
}

/** Every edge a package makes into a package it does not declare, and every undeclared one it does. */
function undeclared(tree: Tree): string[] {
	const packages = packagesOf(tree);
	const names = packages.map((pkg) => pkg.name);
	const problems: string[] = [];
	for (const pkg of packages) {
		const prefix = pkg.root === "" ? "" : `${pkg.root}/`;
		const declared = new Set(pkg.dependencies);
		for (const path of tree.paths()) {
			if (prefix !== "" && !path.startsWith(prefix)) continue;
			if (!path.endsWith(".ts")) continue;
			for (const edge of edgesOf(tree, path)) {
				const target = namedPackage(edge.specifier, names);
				if (target === undefined || target === pkg.name || declared.has(target)) continue;
				problems.push(
					`${path}:${edge.line}: imports ${target}, which ${pkg.name === "" ? "its manifest" : pkg.name} does not declare in dependencies`,
				);
			}
		}
	}
	return problems;
}

/** Whether a manifest's entry is the tree's to answer for: a dependency's own files live outside it. */
function isOwned(entry: string): boolean {
	return !entry.startsWith("node_modules/");
}

/** Every declared entry that no file answers for. */
function missingEntries(tree: Tree): string[] {
	const problems: string[] = [];
	for (const pkg of packagesOf(tree)) {
		for (const entry of pkg.entries) {
			const path = joinPath(pkg.root, entry);
			if (!isOwned(path)) continue;
			if (tree.text(path) !== undefined) continue;
			problems.push(`${path}: declared by ${pkg.name || "the root manifest"} and not in the tree`);
		}
	}
	return problems;
}

export const packages: Law = {
	id: "packages",
	why: "no module is held by two packages, every cross-package import is declared in the importer's dependencies, and every declared entry exists",
	check(tree: Tree): string[] {
		const problems = [...vendored(tree), ...undeclared(tree), ...missingEntries(tree)];
		const seen: readonly PackageManifest[] = packagesOf(tree);
		if (seen.length === 0) problems.push("no package was found, so every rule above is vacuous");
		return problems;
	},
	broken(tree: Tree): Tree {
		// A facet that shipped its own copy of one library module: the split done by copying.
		return withFiles(tree, {
			"packages/pi-bytefly-code/package.json": JSON.stringify({
				name: "@gavin-hu/pi-bytefly-code",
				dependencies: { "@gavin-hu/pi-bytefly": "1" },
			}),
			"packages/pi-bytefly-code/lib/base/text.ts": tree.text("lib/base/text.ts") ?? "export const text = 1;\n",
		});
	},
};
