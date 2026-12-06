/**
 * The fixture directory's contract.
 *
 * `test/helpers/fixtures/` holds the doubles one capability needs, and `test/README.md#Fixtures`
 * states what one must be: a suite harness the tests read, a capability name no shared helper
 * already owns, and no state of its own. Nothing measured any of it — `layout.test.ts` walks
 * `test/` for tiers and root suites, `conventions.test.ts` scans extension, `lib/` and `scripts/`
 * source, and `shared-helpers.test.ts` reads declarations inside `*.test.ts` — so a fixture
 * nothing imports, an export nothing reads, or a module named after a shared helper could sit
 * here for ever. That is what this file holds, five rules over the directory:
 *
 *   1. every fixture is reached from some suite, so a dead module is deleted rather than kept;
 *   2. every export of a fixture is read somewhere outside it, so a dead double goes too;
 *   3. no fixture module is named after a shared helper (`fixtures/context-inputs.ts` shadowed
 *      `test/helpers/context.ts` until this landed);
 *   4. no fixture export repeats a shared helper's export name, which is the README's rule and
 *      the one `shared-helpers.test.ts` holds only for declarations inside a suite;
 *   5. a fixture keeps no module-level state, the value-only rule `boundaries.test.ts` holds
 *      for `lib/`.
 *
 * The rules are pure reads over an injected tree, so one synthetic directory proves every one of
 * them fires — a gate nobody has seen fail is a gate nobody knows the shape of.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import {
	isClassDeclaration,
	isEnumDeclaration,
	isFunctionDeclaration,
	isIdentifier,
	isInterfaceDeclaration,
	isNewExpression,
	isTypeAliasDeclaration,
	isVariableStatement,
	NodeFlags,
	ScriptTarget,
	SyntaxKind,
	canHaveModifiers,
	createSourceFile,
	getModifiers,
	type Node,
} from "typescript";
import { posixPath } from "../lib/kernel/core/path.ts";
import { importBindings, resolveFile } from "./helpers/graph.ts";
import { extensionsDir, filesIn, libDir, scriptsDir, testDir, textOf } from "./helpers/scan.ts";
import { tempDir } from "./helpers/env.ts";

const FIXTURES = posixPath(join(testDir, "helpers", "fixtures"));
const HELPERS = posixPath(join(testDir, "helpers"));

/** The one directory under `fixtures/` that holds committed bytes rather than a module. */
const BINARIES = "files";

/** A module reader, so a synthetic tree is read the way the real one is. */
type Reader = (file: string) => string[];

/** Every test file whose import may reach a fixture: the suites of the whole tree. */
function suiteFiles(): string[] {
	return [extensionsDir, libDir, scriptsDir, testDir]
		.flatMap((root) => filesIn(root))
		.filter((file) => file.endsWith(".test.ts"));
}

/**
 * The files whose import clause could name the fixture directory.
 *
 * A module that never names the fixture directory cannot read from it, and parsing a thousand
 * files to learn that costs a suite more than the rule is worth. A fixture itself is always a
 * candidate: a sibling imports it as `./picker.ts`, which spells no directory at all.
 */
function candidateReaders(): string[] {
	return [extensionsDir, libDir, scriptsDir, testDir]
		.flatMap((root) => filesIn(root))
		.filter(
			(file) =>
				file.endsWith(".ts") && (posixPath(file).startsWith(`${FIXTURES}/`) || textOf(file).includes("fixtures/")),
		);
}

/** The modules a fixture directory holds: `.ts` files directly under it, sorted. */
function fixtureModules(dir: string): string[] {
	const at = posixPath(dir);
	return filesIn(dir).filter(
		(file) =>
			posixPath(file).startsWith(`${at}/`) && relativeTo(at, file).split("/").length === 1 && file.endsWith(".ts"),
	);
}

/** A path relative to one directory, posix-spelled so a split compares on every host. */
function relativeTo(dir: string, file: string): string {
	return posixPath(file).slice(posixPath(dir).length + 1);
}

/** Every module a set of entries reaches by static import, never leaving `within`. */
function reachedFrom(entries: readonly string[], read: Reader, within: string): Set<string> {
	const seen = new Set<string>();
	const queue = [...entries];
	while (queue.length > 0) {
		const file = queue.shift() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		for (const specifier of read(file)) {
			const target = resolveFile(file, specifier);
			// The queue holds the spelling the walk uses, so a reached module and a listed one compare:
			// `resolveFile` answers with the host's separators.
			if (target !== null && posixPath(target).startsWith(`${within}/`)) queue.push(posixPath(target));
		}
	}
	return seen;
}

/** What each module in a set binds from the modules it names, keyed by the resolved target. */
function bindingsInto(files: readonly string[]): Map<string, { names: Set<string>; namespace: boolean }> {
	const read = new Map<string, { names: Set<string>; namespace: boolean }>();
	for (const file of files) {
		for (const binding of importBindings(file)) {
			const resolved = resolveFile(file, binding.specifier);
			if (resolved === null) continue;
			// Keyed by the walk's spelling, because the lookup is `fixtureModules`' answer.
			const target = posixPath(resolved);
			const seen = read.get(target) ?? { names: new Set<string>(), namespace: false };
			for (const name of binding.names) seen.names.add(name);
			seen.namespace = seen.namespace || binding.namespace;
			read.set(target, seen);
		}
	}
	return read;
}

/** Whether a declaration carries `export`. */
function isExported(statement: Node): boolean {
	const modifiers = canHaveModifiers(statement) ? getModifiers(statement) : undefined;
	return modifiers?.some((modifier) => modifier.kind === SyntaxKind.ExportKeyword) ?? false;
}

/** The names a module exports, as its own declarations spell them. */
function exportNames(file: string): string[] {
	const source = createSourceFile(file, textOf(file), ScriptTarget.Latest, true);
	const names: string[] = [];
	for (const statement of source.statements) {
		if (!isExported(statement)) continue;
		if (
			isFunctionDeclaration(statement) ||
			isClassDeclaration(statement) ||
			isInterfaceDeclaration(statement) ||
			isTypeAliasDeclaration(statement) ||
			isEnumDeclaration(statement)
		) {
			if (statement.name) names.push(statement.name.text);
		} else if (isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations) {
				if (isIdentifier(declaration.name)) names.push(declaration.name.text);
			}
		}
	}
	return names.sort();
}

/**
 * The names a module declares as a function or a class: the double a reader narrows by name.
 *
 * An exported constant or type is named too, but it is data a suite reads rather than a double a
 * second module also offers, so {@link shadowedExports} asks the narrower question. An arrow kept
 * in a constant is deliberately outside it: the two that shadow a helper today — `fixtures/rewind.ts`'s
 * `runGit` beside `test/helpers/git.ts`'s, and `fixtures/session-bus.ts`'s `busMessage` beside
 * `test/helpers/bus.ts`'s — are called as a shorthand in a slow suite named at its exact height, and
 * renaming either regrows that suite past the ledger for a name no import confuses: both are passed
 * as a seam (`{ runGit }`), never imported beside the helper's. A `function` costs the reader the
 * ambiguity, so that is the half the gate holds.
 */
function callableNames(file: string): string[] {
	const source = createSourceFile(file, textOf(file), ScriptTarget.Latest, true);
	const names: string[] = [];
	for (const statement of source.statements) {
		if (!isExported(statement)) continue;
		if ((isFunctionDeclaration(statement) || isClassDeclaration(statement)) && statement.name) {
			names.push(statement.name.text);
		}
	}
	return names.sort();
}

/** A module-level binding a fixture may not hold: a `let`, a `var`, or a mutable container. */
function moduleState(file: string): string[] {
	const source = createSourceFile(file, textOf(file), ScriptTarget.Latest, true);
	const found: string[] = [];
	for (const statement of source.statements) {
		if (!isVariableStatement(statement)) continue;
		const mutable =
			(statement.declarationList.flags & NodeFlags.Let) !== 0 || statement.declarationList.flags === NodeFlags.None;
		const container = statement.declarationList.declarations.some((declaration) => {
			const initializer = declaration.initializer;
			if (!initializer || !isNewExpression(initializer) || !isIdentifier(initializer.expression)) return false;
			return ["Map", "WeakMap"].includes(initializer.expression.text);
		});
		if (mutable || container) found.push(file);
	}
	return found;
}

/** Rule 1: a fixture module no suite reaches is a module to delete. */
function unreached(dir: string, suites: readonly string[], read: Reader, within = posixPath(testDir)): string[] {
	const reached = reachedFrom(suites, read, within);
	return fixtureModules(dir).filter((file) => !reached.has(file));
}

/** Rule 2: an export no file outside the fixture reads is a name to un-export or delete. */
function unread(dir: string, files: readonly string[]): string[] {
	const read = bindingsInto(files);
	const offenders: string[] = [];
	for (const file of fixtureModules(dir)) {
		const seen = read.get(file);
		if (seen?.namespace) continue;
		for (const name of exportNames(file)) {
			if (!seen?.names.has(name)) offenders.push(`${relativeTo(posixPath(testDir), file)}: ${name}`);
		}
	}
	return offenders;
}

/** Rule 3: a fixture module's stem may not be a shared helper's stem. */
function shadowedStems(dir: string, helpers: readonly string[]): string[] {
	const owned = new Set(
		helpers
			.filter((file) => file.endsWith(".ts") && !posixPath(file).startsWith(`${dir}/`))
			.map((file) => posixPath(file).slice(posixPath(file).lastIndexOf("/") + 1, -".ts".length)),
	);
	return fixtureModules(dir)
		.map((file) => posixPath(file))
		.filter((file) => owned.has(file.slice(file.lastIndexOf("/") + 1, -".ts".length)))
		.map((file) => relativeTo(posixPath(testDir), file));
}

/**
 * Rule 4: a fixture *double* may not repeat a shared helper's double name.
 *
 * The names compared are the callables — a function or a class — because that is the double a
 * reader narrows: the fixture's `busMessage` beside the helper's is one name over two shapes,
 * and an import takes whichever the path spelled. A constant, a type, or an interface is data
 * the fixture's own suite reads, and its name belonging to another module's export costs
 * nothing.
 */
function shadowedExports(dir: string, helpers: readonly string[]): string[] {
	const owned = new Set(
		helpers.filter((file) => file.endsWith(".ts") && !posixPath(file).startsWith(`${dir}/`)).flatMap(callableNames),
	);
	const offenders: string[] = [];
	for (const file of fixtureModules(dir)) {
		for (const name of callableNames(file)) {
			if (owned.has(name)) offenders.push(`${relativeTo(posixPath(testDir), file)}: ${name}`);
		}
	}
	return offenders;
}

/** Rule 5: a fixture holds no module-level state. */
function stateful(dir: string): string[] {
	return fixtureModules(dir)
		.flatMap(moduleState)
		.map((file) => relativeTo(posixPath(testDir), file));
}

/** Rule 6: `fixtures/` holds capability modules and one directory of committed binaries. */
function strayFiles(dir: string): string[] {
	return filesIn(dir)
		.map((file) => relativeTo(dir, file))
		.filter((path) => {
			if (path.split("/").length === 1) return !path.endsWith(".ts");
			return !path.startsWith(`${BINARIES}/`) || path.endsWith(".ts");
		});
}

describe("the fixture directory", () => {
	test("every fixture is reached from a suite", () => {
		expect(
			unreached(FIXTURES, suiteFiles(), (file) => importBindings(file).map((binding) => binding.specifier)),
		).toEqual([]);
	});

	test("every fixture export is read", () => {
		expect(unread(FIXTURES, candidateReaders()), "un-export it if the module still uses it, else delete it").toEqual(
			[],
		);
	});

	test("no fixture is named after a shared helper", () => {
		expect(shadowedStems(FIXTURES, filesIn(HELPERS)), "name it <capability>, or <ext>-<capability>").toEqual([]);
	});

	test("no fixture export repeats a shared helper's export name", () => {
		expect(shadowedExports(FIXTURES, filesIn(HELPERS)), "name it for the capability its suite reads").toEqual([]);
	});

	test("fixtures keep no module-level state", () => {
		expect(stateful(FIXTURES), "carry it in the harness's closure").toEqual([]);
	});

	test("fixtures hold capability modules and one files/ directory", () => {
		expect(strayFiles(FIXTURES)).toEqual([]);
	});
});

describe("the fixture rules", () => {
	test("fire on a tree that breaks all six", () => {
		// One synthetic directory, one violation per rule: a gate whose red path nobody has seen
		// is a gate whose shape nobody knows, which is how `fixtures/context.ts` sat shadowing
		// `test/helpers/context.ts` for as long as it did.
		const root = posixPath(tempDir("fixture-rules-"));
		// Posix like every path the rules compare: `join` would re-spell it with the host's separator,
		// and the walk's answer is spelled the other way.
		const dir = posixPath(join(root, "helpers", "fixtures"));
		mkdirSync(join(dir, BINARIES), { recursive: true });
		writeFileSync(join(root, "helpers", "context.ts"), "export function sharedThing(): number {\n\treturn 1;\n}\n");
		writeFileSync(
			join(dir, "context.ts"),
			[
				"export function sharedThing(): number {",
				"\treturn 2;",
				"}",
				"export const readByNothing = 3;",
				"export let counter = 0;",
				"export function used(): number {",
				"	return counter;",
				"}",
			].join("\n"),
		);
		writeFileSync(join(dir, "dead.ts"), "export const nothingReads = 1;\n");
		writeFileSync(join(dir, "stray.md"), "not a module\n");
		writeFileSync(join(root, "helpers.test.ts"), 'import { used } from "./helpers/fixtures/context.ts";\nvoid used;\n');
		const suites = [join(root, "helpers.test.ts")];
		const readers = suites.filter((file) => textOf(file).includes("fixtures/"));

		expect(unreached(dir, suites, (file) => importBindings(file).map((binding) => binding.specifier), root)).toEqual([
			posixPath(join(dir, "dead.ts")),
		]);
		expect(unread(dir, readers)).toEqual([
			`${relativeTo(posixPath(testDir), join(dir, "context.ts"))}: counter`,
			`${relativeTo(posixPath(testDir), join(dir, "context.ts"))}: readByNothing`,
			`${relativeTo(posixPath(testDir), join(dir, "context.ts"))}: sharedThing`,
			`${relativeTo(posixPath(testDir), join(dir, "dead.ts"))}: nothingReads`,
		]);
		expect(shadowedStems(dir, [join(root, "helpers", "context.ts"), join(root, "helpers.test.ts")])).toEqual([
			relativeTo(posixPath(testDir), join(dir, "context.ts")),
		]);
		expect(shadowedExports(dir, [join(root, "helpers", "context.ts")])).toEqual([
			`${relativeTo(posixPath(testDir), join(dir, "context.ts"))}: sharedThing`,
		]);
		expect(stateful(dir)).toEqual([relativeTo(posixPath(testDir), join(dir, "context.ts"))]);
		expect(strayFiles(dir)).toEqual(["stray.md"]);
	});
});
