/**
 * What a package owns, and what it may borrow.
 *
 * A package is meant to be extractable: its sources, its suites beside them, its own doubles, its
 * manifest — and nothing that only the workspace has. So a `test/` directory inside a package is a
 * second place for suites the layout law cannot see, an import of the workspace's `test/` makes the
 * package un-extractable, and a suite inside a tarball ships a file no user installs.
 *
 * The two places a test file may live are the subjects themselves — `extensions/<name>/x.test.ts`,
 * `lib/<layer>/y.test.ts` — and the root's tiers. A package-local double is the third: `fixtures/`,
 * which the package's own `files` excludes.
 */

import { edgesOf, insideOf, packageOfPath, packagesOf, reach } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The directories a package may not keep: each is a place only the workspace owns. */
const WORKSPACE_DIRS: readonly string[] = ["test/", "helpers/"];

/** The glob a package's `files` states to ship no suite. */
const EXCLUDED_SUITE = "**/*.test.ts";

/** The glob a package's `files` states to ship no package-local double, as the shape it must take. */
const EXCLUDED_FIXTURE = "!fixtures/**";

/** Every package file under `dir`'s own name, by the repository path that carries it. */
function heldDir(tree: Tree, root: string, dir: string): string[] {
	const prefix = `${root === "" ? "" : `${root}/`}${dir}`;
	return tree.paths().filter((path) => path.startsWith(prefix));
}

/** A package's own directories that only the workspace owns. */
function workspaceDirs(tree: Tree): string[] {
	const problems: string[] = [];
	for (const pkg of packagesOf(tree)) {
		// The root package is the workspace, so its `test/` is the one every other package is kept out of.
		if (pkg.root === "") continue;
		for (const dir of WORKSPACE_DIRS) {
			const found = heldDir(tree, pkg.root, dir);
			if (found.length === 0) continue;
			problems.push(
				`${found[0]}: ${pkg.name} holds ${dir} — a suite lives beside its subject, and a double in fixtures/`,
			);
		}
	}
	return problems;
}

/**
 * Every edge a package's *shipped* source makes into the workspace's own trees.
 *
 * A suite and a package-local fixture are exempt: both are excluded from every tarball and they run
 * against the workspace's harness, which is where a double two packages reach has to live. What may
 * not leave the package is the code a user installs.
 */
function borrowed(tree: Tree): string[] {
	const problems: string[] = [];
	for (const path of tree.paths()) {
		if (!path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
		const pkg = packageOfPath(tree, path);
		if (pkg === undefined || pkg.root === "") continue;
		if (path.startsWith(`${pkg.root}/fixtures/`)) continue;
		for (const edge of edgesOf(tree, path)) {
			if (edge.specifier.startsWith("..")) {
				// A relative path out of the package lands in the workspace, whichever tree it names.
				const climbs = (edge.specifier.match(/\.\.\//g) ?? []).length > insideOf(tree, path).split("/").length - 1;
				if (climbs) problems.push(`${path}:${edge.line}: ${edge.specifier} leaves the package — name a package`);
				continue;
			}
			if (edge.specifier.startsWith("test/") || edge.specifier.startsWith("scripts/")) {
				problems.push(`${path}:${edge.line}: imports ${edge.specifier}, which belongs to the workspace`);
			}
		}
	}
	return problems;
}

/** Every publishing package whose `files` would carry a suite or its own doubles. */
function shippedTests(tree: Tree): string[] {
	const problems: string[] = [];
	for (const pkg of packagesOf(tree)) {
		if (pkg.root === "" || pkg.private || pkg.files.length === 0) continue;
		if (!pkg.files.includes(EXCLUDED_SUITE) && !pkg.files.includes(`!${EXCLUDED_SUITE}`)) {
			problems.push(`${pkg.name}: files must exclude ${EXCLUDED_SUITE}, or the tarball carries its suites`);
		}
		if (heldDir(tree, pkg.root, "fixtures/").length === 0) continue;
		const excluded = pkg.files.some((glob) => glob.startsWith("!") && glob.includes("fixtures"));
		if (!excluded) problems.push(`${pkg.name}: holds fixtures/ and files never excludes it, name ${EXCLUDED_FIXTURE}`);
	}
	return problems;
}

/**
 * Every double a package keeps for another package's suites.
 *
 * A fixture is the same `shared-home` question one level up: a double two packages' suites reach is
 * the workspace's and lives in `test/helpers/`; one only its own package reaches lives beside them in
 * `fixtures/`, which its `files` excludes. Read through the suites' reach, so the placement is the
 * graph's verdict rather than a reviewer's.
 */
function borrowedDoubles(tree: Tree): string[] {
	const problems: string[] = [];
	const suites = tree.paths().filter((path) => path.endsWith(".test.ts"));
	const reached = new Map<string, Set<string>>();
	for (const pkg of packagesOf(tree)) {
		if (pkg.root === "") continue;
		for (const double of tree
			.paths()
			.filter((path) => path.startsWith(`${pkg.root}/fixtures/`) && path.endsWith(".ts"))) {
			for (const suite of suites) {
				if (packageOfPath(tree, suite)?.name === pkg.name) continue;
				const seen = reached.get(suite) ?? reach(tree, suite);
				reached.set(suite, seen);
				if (!seen.has(double)) continue;
				problems.push(`${double}: reached by ${suite}, which belongs to another package — move it to test/helpers/`);
			}
		}
	}
	return problems;
}

export const testOwnership: Law = {
	id: "test-ownership",
	why: "a package holds no test/ or helpers/ directory, imports nothing from the workspace's trees, and ships neither a suite nor its own fixtures",
	check(tree: Tree): string[] {
		const problems = [...workspaceDirs(tree), ...borrowed(tree), ...shippedTests(tree), ...borrowedDoubles(tree)];
		if (packagesOf(tree).length === 0) problems.push("no package was found, so every rule above is vacuous");
		return problems;
	},
	broken(tree: Tree): Tree {
		// A facet holding a suite in a second place, under a directory only the workspace owns.
		return withFiles(tree, {
			"packages/pi-bytefly-code/package.json": JSON.stringify({
				name: "@gavin-hu/pi-bytefly-code",
				files: ["extensions/**"],
				dependencies: { "@gavin-hu/pi-bytefly": "1" },
			}),
			"packages/pi-bytefly-code/test/codebase.test.ts": "export {};\n",
		});
	},
};
