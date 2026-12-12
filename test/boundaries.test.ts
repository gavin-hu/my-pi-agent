/**
 * What a module may depend on, and what `lib/` may hold.
 *
 * One extension never imports another's modules: the shared piece belongs in `lib/`, which is what the
 * one shared helper rule is for. Inside a merged entry the same rule holds one level down — an area
 * imports `lib/` or its own area, never a sibling and never the entry's own files — so the entry that
 * wires three surfaces together is the one place that may reach all of them. A `lib/` module carries no
 * module-level state either, because Pi loads each extension with its own module cache: a module
 * variable here is one copy per extension, not one shared value.
 *
 * The edges come from `graph.ts`'s `importEdges`, so a specifier inside a comment or a string is
 * not an import: the reader parses, it does not scan.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "./helpers/env.ts";
import { existsSync } from "node:fs";
import { posixPath } from "./helpers/files.ts";
import { importEdges, resolveFile, staticSpecifiers } from "./helpers/graph.ts";
import { dirsOf, extensionDirs, filesIn, libDir, repo, sourceFiles, textOf } from "./helpers/scan.ts";

/** The entry an `extensions/…` path belongs to: `extensions/<name>`, or nothing outside `extensions/`. */
function entryOf(path: string): string | undefined {
	const [root, name] = path.split("/");
	return root === "extensions" && name !== undefined ? `extensions/${name}` : undefined;
}

/**
 * The area a path belongs to: `extensions/<name>/<dir>` for a file in a subdirectory, and the entry
 * itself for a file beside its `index.ts` — a file's own name has a dot, a directory's does not.
 */
function areaOf(path: string): string {
	const [root, name, third] = path.split("/");
	if (root !== "extensions" || name === undefined) return path;
	if (third === undefined || third.includes(".")) return `extensions/${name}`;
	return `extensions/${name}/${third}`;
}

describe("extension boundaries", () => {
	test("no extension imports another, and no area imports a sibling", () => {
		const names = extensionDirs.flatMap(dirsOf);
		const offenders: string[] = [];
		for (const name of names) {
			for (const file of extensionDirs
				.filter((root) => existsSync(join(root, name)))
				.flatMap((root) => filesIn(join(root, name)))) {
				if (!file.endsWith(".ts")) continue;
				const source = file.slice(repo.length + 1);
				for (const edge of importEdges(file)) {
					if (!edge.specifier.startsWith(".")) continue;
					const resolved = resolveFile(file, edge.specifier);
					if (resolved === null) continue;
					const target = posixPath(resolved);
					const owner = entryOf(target);
					// Outside `extensions/` is `lib/` or the test tree, and both are `lib/`'s to share.
					if (owner === undefined || owner === entryOf(source)) continue;
					const sibling = names.find((other) => other !== name && target.includes(`/${other}/`));
					if (sibling !== undefined) {
						offenders.push(
							`${source}:${edge.line}: imports extensions/${sibling} (${edge.specifier}); share it through lib/`,
						);
						continue;
					}
					// Same entry: an area may reach itself, and the entry's own files may reach any area.
					const from = areaOf(source);
					if (from === owner || from === areaOf(target)) continue;
					offenders.push(
						`${source}:${edge.line}: imports ${target} from a sibling area; an area imports lib/ or its own area`,
					);
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});

describe("the import reader", () => {
	test("counts a value, a type and a deferred import once each, and no prose at all", () => {
		// What the two gates used to miss: a line scan reddens on prose and cannot tell a type import
		// from a value one. One file, read once — three edges exist, the budget pays for only the
		// first, and neither the comment nor the string is an import in either answer.
		const dir = tempDir("import-edges-");
		const file = join(dir, "sample.ts");
		writeFileSync(
			file,
			[
				'// from "./http/index.ts" is prose, not an edge',
				"const text = 'from \"./tui/glyphs.ts\"';",
				'import { width } from "./rules.ts";',
				'import type { Card } from "./card.ts";',
				'const lazy = await import("./store.ts");',
				"void text; void width; void lazy;",
			].join("\n"),
		);
		expect(importEdges(file)).toEqual([
			{ line: 3, specifier: "./rules.ts", loadsValue: true, deferred: false },
			{ line: 4, specifier: "./card.ts", loadsValue: false, deferred: false },
			{ line: 5, specifier: "./store.ts", loadsValue: false, deferred: true },
		]);
		expect(staticSpecifiers(file)).toEqual(["./rules.ts"]);
	});
});

describe("lib value-only", () => {
	/**
	 * A module-scope `let` / `var`: unindented, so a `let` inside a function stays
	 * local to its closure, which is the only state `lib/` may hold.
	 */
	const MODULE_BINDING = /^(?:export\s+)?(?:let|var)\b/;
	/**
	 * The mutable containers state takes when it is not a `let`. `new Set(...)` is
	 * not here on purpose: a keyword table is data, and the one shape this bans is
	 * a container a module can add to while it lives.
	 */
	const MODULE_CONTAINER = /^(?:export\s+)?const\s+[A-Za-z_$][\w$]*[^=]*=\s*(?:new\s+(?:Map|WeakMap|Array)\b|\[\])/;

	test("lib/ keeps no module-level state", () => {
		// Pi loads each extension with its own module cache, so a module variable here
		// is one copy per extension, not one shared value. lib/README.md states it.
		const offenders: string[] = [];
		for (const file of sourceFiles(libDir)) {
			textOf(file)
				.split("\n")
				.forEach((line, index) => {
					if (MODULE_BINDING.test(line) || MODULE_CONTAINER.test(line)) {
						offenders.push(
							`${file.slice(repo.length + 1)}:${index + 1}: module-level state; carry it in the caller's closure`,
						);
					}
				});
		}
		expect(offenders).toEqual([]);
	});
});
