/**
 * Where a shared module belongs, derived from who reaches it.
 *
 * Pi imports each extension with its own module cache, so a `lib/` module is evaluated once per
 * entry that reaches it. That is the whole reason `lib/` exists: two entries need it. A module one
 * entry reaches is that entry's private helper wearing a shared address — it costs the same at
 * runtime and hides the fact that nothing else may use it.
 *
 * So the placement is not a judgement a reviewer makes; it is the graph. This gate asks each
 * entry, each dev script and each suite what it reaches, and names every module whose answer is
 * "evidence of one owner and nothing else".
 *
 * Three distinctions decide the answer, and each one is a case the first measurement taught:
 *
 * - **A reach is not a load.** Every edge counts, a dynamic `import()` and an `import type`
 *   included, because placement is about who depends on a module, not when they pay for it. A
 *   module another entry reaches only through a deferred load is still that entry's dependency,
 *   and walking `staticSpecifiers` alone would prescribe a move that silently breaks a lazy path.
 * - **A script keeps a module in `lib/`.** `scripts/` is dev tooling and is not an extension;
 *   moving what it imports into an extension would invert the tooling. It outranks a single entry.
 *   This is why the board's domain is not named here: the shot and fixture scripts reach it.
 * - **A suite is a destination, not a keep.** A module no entry and no script reaches but a suite
 *   does is the gate's own library (`lib/core/storage.ts` under `test/drift.test.ts`) or an
 *   extension's test fixture (`lib/web/contrast.ts` under `board`'s chrome suite). Those owe a
 *   move — to `test/` or to that extension — and calling them dead would prescribe deleting the
 *   code the gates run on. A suite inside `lib/` keeps, because that suite is the subsystem's own.
 *
 * The table is debt rather than a licence: a row is a move that has not happened, recorded at
 * exact membership in both directions, and it may only fall. Unlike `LONG_MODULES`' heights, no
 * row here claims a module is right where it is.
 */

import { dirname } from "node:path";
import { describe, expect, test } from "bun:test";
import { cachedSpecifiers, entrypoints, importEdges, staticGraph } from "./helpers/graph.ts";
import { extensionsDir, filesIn, libDir, relative, repo, scriptsDir, sourceFiles, testDir } from "./helpers/scan.ts";

/**
 * The modules that owe a move today, keyed by where they belong: an extension name, `test` for the
 * gates' own library, or `none` for a module nothing reaches. Membership is exact and may only
 * fall; `#1254` deletes a row when its modules come home.
 */
const OWED: Readonly<Record<string, readonly string[]>> = {
	// Reached only by `extensions/board/view/chrome.test.ts`: board's own test fixture.
	board: ["lib/web/contrast.ts"],
	// Reached by nothing at all — no entry, no script, no suite. A deletion, not a move.
	none: ["lib/diff/index.ts"],
	// The drain's contract, read by `extensions/pending/drain.ts` and nothing else.
	pending: ["lib/host/pending.ts"],
	// The gates' own library: the doc-link arithmetic and the reserved-path registry.
	test: ["lib/core/markdown.ts", "lib/core/storage.ts"],
	// `isShellEscapable`, read by `extensions/worktree/shell.ts`. lib/README.md's row says the
	// plan-mode guard reads it too; no module does, so the row is what is stale, not this verdict.
	worktree: ["lib/core/shell.ts"],
};

/** Which roots reach a module: the entries that name it, whether a script does, and which suites. */
interface Reach {
	readonly entries: ReadonlySet<string>;
	readonly script: boolean;
	readonly gates: ReadonlySet<string>;
}

/** Where a module belongs, once its roots are known. */
type Home = "shared" | "script" | "sole" | "gate" | "none";

/** A module's verdict: `sole` and `gate` carry the one place that reaches it. */
interface Verdict {
	readonly home: Home;
	readonly place?: string;
}

/** Every specifier a module names, deferred and type-only included: a reach is not a load. */
function everySpecifier(file: string): string[] {
	return importEdges(file).map((edge) => edge.specifier);
}

/** The reader every walk shares, so one parse per module serves every entry, script and suite. */
const read = cachedSpecifiers(everySpecifier);

/** The extension a `extensions/<name>/index.ts` entry belongs to. */
function entryOf(entry: string): string {
	return relative(dirname(entry)).split("/")[1] ?? "";
}

/**
 * Where a suite says its subject belongs: `test` for the package contracts, an extension for a
 * suite beside it, and nothing for a suite inside `lib/` — that one is the subsystem's own and
 * keeps the module where it is.
 */
function placeOfSuite(suite: string): string | undefined {
	const path = relative(suite);
	if (path.startsWith("test/")) return "test";
	if (path.startsWith("extensions/")) return path.split("/")[1];
	return undefined;
}

/** A slot a walk fills in; `Reach` is the same shape, read-only. */
interface Slot {
	entries: Set<string>;
	script: boolean;
	gates: Set<string>;
}

/** One slot per module, created on first sight so a walk can record into it. */
function slotFor(map: Map<string, Slot>, file: string): Slot {
	const seen = map.get(file);
	if (seen !== undefined) return seen;
	const fresh: Slot = { entries: new Set<string>(), script: false, gates: new Set<string>() };
	map.set(file, fresh);
	return fresh;
}

/** Every `.test.ts` under the three roots, which is every suite the tree has. */
function suites(): string[] {
	return [extensionsDir, libDir, testDir].flatMap((root) => filesIn(root).filter((file) => file.endsWith(".test.ts")));
}

/**
 * Which roots reach each module, over every edge.
 *
 * A script and a suite are walked as their own roots rather than folded into one set, because the
 * questions they answer are different ones: "does dev tooling need this", and "is a suite the only
 * consumer".
 */
function reach(): Map<string, Reach> {
	const map = new Map<string, Slot>();
	for (const entry of entrypoints(extensionsDir)) {
		const name = entryOf(entry);
		for (const file of staticGraph(entry, read)) slotFor(map, file).entries.add(name);
	}
	for (const script of filesIn(scriptsDir).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))) {
		for (const file of staticGraph(script, read)) slotFor(map, file).script = true;
	}
	for (const suite of suites()) {
		const place = placeOfSuite(suite);
		if (place === undefined) continue;
		for (const file of staticGraph(suite, read)) {
			if (!file.startsWith(libDir)) continue;
			slotFor(map, file).gates.add(place);
		}
	}
	return map;
}

/** Where one module belongs, from the roots that reach it. */
function homeOf(reached: Reach | undefined): Verdict {
	const entries = reached?.entries.size ?? 0;
	if (entries >= 2) return { home: "shared" };
	if (reached?.script === true) return { home: "script" };
	if (entries === 1) return { home: "sole", place: [...(reached?.entries ?? [])][0] };
	const gates = [...(reached?.gates ?? [])].sort();
	const [place] = gates;
	return place === undefined ? { home: "none" } : { home: "gate", place };
}

/** Every `lib/` module's verdict, keyed by its repository-relative path. */
function verdicts(reached: ReadonlyMap<string, Reach>): Map<string, Verdict> {
	const found = new Map<string, Verdict>();
	for (const file of sourceFiles(libDir)) found.set(relative(file), homeOf(reached.get(file)));
	return found;
}

/** The table the tree would write: destination => the modules that owe it a move, sorted. */
function expectedTable(byModule: ReadonlyMap<string, Verdict>): Record<string, string[]> {
	const table: Record<string, string[]> = {};
	for (const [file, verdict] of byModule) {
		if (verdict.home !== "sole" && verdict.home !== "gate" && verdict.home !== "none") continue;
		const dest = verdict.home === "none" ? "none" : (verdict.place ?? "none");
		(table[dest] ??= []).push(file);
	}
	for (const dest of Object.keys(table)) table[dest]?.sort();
	return table;
}

/** Rows the tree has and the table does not: a module owing a move that nobody wrote down. */
function unlisted(tree: Record<string, readonly string[]>, listed: Record<string, readonly string[]>): string[] {
	return Object.entries(tree).flatMap(([dest, files]) =>
		files.filter((file) => !listed[dest]?.includes(file)).map((file) => `${file} => ${dest}`),
	);
}

/** Rows the table has and the tree does not: a move that already happened, or a typo. */
function guessed(tree: Record<string, readonly string[]>, listed: Record<string, readonly string[]>): string[] {
	return Object.entries(listed).flatMap(([dest, files]) =>
		files.filter((file) => !tree[dest]?.includes(file)).map((file) => `${file} => ${dest}`),
	);
}

describe("a module's home", () => {
	test("every module with one owner and nothing else is named in the table", () => {
		const tree = expectedTable(verdicts(reach()));
		expect(
			unlisted(tree, OWED),
			"move it into the one root that reaches it, or name it in OWED at that destination",
		).toEqual([]);
	});

	test("every named module still owes its move", () => {
		const tree = expectedTable(verdicts(reach()));
		expect(guessed(tree, OWED), "delete the row: that module is shared now, or gone").toEqual([]);
	});

	test("the walk reaches the tree it claims to measure", () => {
		// A reader that stopped resolving would make both checks above vacuous, and a green gate
		// that measured nothing is the failure every size bar here exists to prevent.
		const byModule = verdicts(reach());
		expect(byModule.size, "every non-suite module under lib/").toBeGreaterThan(100);
		expect(entrypoints(extensionsDir).length, "every entry on disk").toBeGreaterThan(20);
		const shared = [...byModule.values()].filter((verdict) => verdict.home === "shared").length;
		expect(shared, "the floor and the platform are reached by more than one entry").toBeGreaterThan(20);
	});
});

describe("the rule itself", () => {
	test("a module two entries reach is shared, and one entry alone is not", () => {
		expect(homeOf({ entries: new Set(["plan", "board"]), script: false, gates: new Set() })).toEqual({
			home: "shared",
		});
		expect(homeOf({ entries: new Set(["plan"]), script: false, gates: new Set() })).toEqual({
			home: "sole",
			place: "plan",
		});
	});

	test("a script keeps a module in lib/, because tooling is not an extension", () => {
		// The one reach outranks a single entry: moving this into `plan` would make a dev script
		// import an extension's inside. This is the case that keeps the board's domain in `lib/`.
		expect(homeOf({ entries: new Set(["plan"]), script: true, gates: new Set() })).toEqual({ home: "script" });
		expect(homeOf({ entries: new Set(), script: true, gates: new Set(["test"]) })).toEqual({ home: "script" });
	});

	test("a suite is the destination when it is the only consumer", () => {
		// The measurement's own correction: `lib/core/storage.ts` is reached by `test/drift.test.ts`
		// and nothing else, which is gate code that owes a move to `test/`, not a deletion.
		expect(homeOf({ entries: new Set(), script: false, gates: new Set(["test"]) })).toEqual({
			home: "gate",
			place: "test",
		});
		expect(homeOf({ entries: new Set(), script: false, gates: new Set(["board"]) })).toEqual({
			home: "gate",
			place: "board",
		});
	});

	test("a module nothing reaches is a deletion, and is named as one", () => {
		expect(homeOf(undefined)).toEqual({ home: "none" });
		expect(homeOf({ entries: new Set(), script: false, gates: new Set() })).toEqual({ home: "none" });
		expect(expectedTable(new Map([["lib/dead.ts", { home: "none" }]]))).toEqual({ none: ["lib/dead.ts"] });
	});

	test("the table is grouped by destination, sorted, and holds only what owes a move", () => {
		const table = expectedTable(
			new Map([
				["lib/b.ts", { home: "sole", place: "board" }],
				["lib/a.ts", { home: "sole", place: "board" }],
				["lib/shared.ts", { home: "shared" }],
				["lib/tool.ts", { home: "script" }],
				["lib/gate.ts", { home: "gate", place: "test" }],
			]),
		);
		expect(table).toEqual({ board: ["lib/a.ts", "lib/b.ts"], test: ["lib/gate.ts"] });
	});

	test("both directions fail, and an exact table passes", () => {
		const tree: Record<string, string[]> = { board: ["lib/a.ts"], goal: ["lib/g.ts"] };
		expect(unlisted(tree, { board: ["lib/a.ts"] })).toEqual(["lib/g.ts => goal"]);
		expect(guessed(tree, { board: ["lib/a.ts"], goal: ["lib/moved.ts"] })).toEqual(["lib/moved.ts => goal"]);
		expect(unlisted(tree, tree)).toEqual([]);
		expect(guessed(tree, tree)).toEqual([]);
	});

	test("a suite inside lib/ keeps its subsystem's modules", () => {
		// The suite beside a lib module is that module's own test, not a consumer that moves it.
		expect(placeOfSuite(`${repo}/lib/core/process.test.ts`)).toBeUndefined();
		expect(placeOfSuite(`${repo}/test/drift.test.ts`)).toBe("test");
		expect(placeOfSuite(`${repo}/extensions/board/view/chrome.test.ts`)).toBe("board");
	});
});
