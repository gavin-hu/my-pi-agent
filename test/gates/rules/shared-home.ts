/**
 * Where a shared module belongs, derived from who reaches it.
 *
 * Pi imports each extension with its own module cache, so a `lib/` module is evaluated once per entry
 * that reaches it. That is the whole reason `lib/` exists: two entries need it. A module one entry
 * reaches is that entry's private helper wearing a shared address.
 *
 * So the placement is not a judgement a reviewer makes; it is the graph. This law asks each entry, each
 * dev script and each suite what it reaches, and names every module whose answer is "evidence of one
 * owner and nothing else". Three distinctions decide it: a *reach is not a load* (a dynamic import and
 * an `import type` count), a *script keeps what it names itself* (its own specifier is its subject,
 * while what its fixtures reach is the fixtures' graph — counting that let one screenshot suite answer
 * for 24 modules), and a *suite is a destination, not a keep* (a module only a gate reaches owes a move
 * to `test/`, not a deletion).
 */

import { entryName } from "../../helpers/graph.ts";
import { edgesOf, entriesOf, insideOf, reach, resolveSpecifier } from "../graph.ts";
import type { Law } from "../law.ts";
import { sourceRoots, type Tree, withFiles } from "../tree.ts";

/**
 * The modules that owe a move today: the 22 the arm names once a script's closure stops answering for
 * it (#1696). A row is a debt, keyed by where the module belongs — an extension name, `test` for the
 * gates' own library, or `none` for a module nothing reaches — and membership is exact and may only
 * fall, so this table's job is to stay empty. A new row is a deliberate decision to keep a private
 * helper at a shared address for a while, and it fails the law until someone writes it down.
 */
const OWED: Readonly<Record<string, readonly string[]>> = {
	team: [
		"packages/pi-bytefly/lib/base/round.ts",
		"packages/pi-bytefly/lib/host/git/facts.ts",
		"packages/pi-bytefly/lib/record/board/links.ts",
		"packages/pi-bytefly/lib/record/board/pair.ts",
		"packages/pi-bytefly/lib/record/session/client.ts",
		"packages/pi-bytefly/lib/record/session/temps.ts",
		"packages/pi-bytefly/lib/record/team/join.ts",
		"packages/pi-bytefly/lib/record/team/name.ts",
		"packages/pi-bytefly/lib/record/team/tab.ts",
		"packages/pi-bytefly/lib/record/team/who.ts",
		"packages/pi-bytefly/lib/record/workflow/evidence.ts",
		"packages/pi-bytefly/lib/surface/page/names.ts",
	],
	codebase: [
		"packages/pi-bytefly/lib/surface/diff/modes.ts",
		"packages/pi-bytefly/lib/surface/diff/parse.ts",
		"packages/pi-bytefly/lib/surface/diff/render.ts",
		"packages/pi-bytefly/lib/surface/diff/status.ts",
		"packages/pi-bytefly/lib/surface/page/file.ts",
	],
	plan: ["packages/pi-bytefly/lib/host/tool-set.ts", "packages/pi-bytefly/lib/record/board/live-plans.ts"],
	subagent: ["packages/pi-bytefly/lib/host/pi-invocation.ts"],
	wechat: ["packages/pi-bytefly/lib/surface/qr.ts"],
	job: ["packages/pi-bytefly/lib/surface/tui/status-controller.ts"],
};

/** Where a module belongs, once its roots are known. */
type Home = "shared" | "script" | "sole" | "gate" | "none";

/** A module's verdict: `sole` and `gate` carry the one place that reaches it. */
interface Verdict {
	readonly home: Home;
	readonly place?: string;
}

/**
 * Which roots reach a module: the entries that name it, whether a script reaches it, whether a script
 * names it itself, and which suites.
 */
interface Reach {
	readonly entries: ReadonlySet<string>;
	readonly script: boolean;
	readonly direct: boolean;
	readonly gates: ReadonlySet<string>;
}

/**
 * Where one module belongs, from the roots that reach it. Two entries settle it; past that, the one
 * script reach that keeps a module is the script's own specifier, since a script's closure is the
 * fixture graph it drags in rather than the thing it is about.
 */
function homeOf(reached: Reach | undefined): Verdict {
	const entries = reached?.entries.size ?? 0;
	if (entries >= 2) return { home: "shared" };
	if (reached?.direct === true) return { home: "script" };
	if (entries === 1) return { home: "sole", place: [...(reached?.entries ?? [])][0] };
	if (reached?.script === true) return { home: "script" };
	const [place] = [...(reached?.gates ?? [])].sort();
	return place === undefined ? { home: "none" } : { home: "gate", place };
}

/** Where a suite says its subject belongs: `test`, an extension beside it, nothing inside a package's `lib/`. */
function placeOfSuite(tree: Tree, path: string): string | undefined {
	if (path.startsWith("test/")) return "test";
	const inside = insideOf(tree, path);
	if (inside.startsWith("extensions/")) return inside.split("/")[1];
	return undefined;
}

/** A slot a walk fills in; `Reach` is the same shape, read-only. */
interface Slot {
	entries: Set<string>;
	script: boolean;
	direct: boolean;
	gates: Set<string>;
}

/** One slot per module, created on first sight so a walk can record into it. */
function slotFor(map: Map<string, Slot>, path: string): Slot {
	const seen = map.get(path);
	if (seen !== undefined) return seen;
	const fresh: Slot = { entries: new Set<string>(), script: false, direct: false, gates: new Set<string>() };
	map.set(path, fresh);
	return fresh;
}

/** Which roots reach each module, over every edge the tree holds. */
function reaches(tree: Tree): Map<string, Reach> {
	const map = new Map<string, Slot>();
	for (const entry of entriesOf(tree)) {
		const name = entryName(entry);
		for (const path of reach(tree, entry)) slotFor(map, path).entries.add(name);
	}
	const scripts = tree
		.paths()
		.filter((path) => path.startsWith("scripts/") && path.endsWith(".ts") && !path.endsWith(".test.ts"));
	for (const script of scripts) {
		for (const edge of edgesOf(tree, script)) {
			const path = resolveSpecifier(tree, script, edge.specifier);
			if (path !== undefined) slotFor(map, path).direct = true;
		}
		for (const path of reach(tree, script)) slotFor(map, path).script = true;
	}
	const suites = tree
		.paths()
		.filter((path) => path.endsWith(".test.ts"))
		.filter((path) => [...sourceRoots(tree), "test/"].some((root) => path.startsWith(root)));
	for (const suite of suites) {
		const place = placeOfSuite(tree, suite);
		if (place === undefined) continue;
		for (const path of reach(tree, suite)) {
			if (!path.startsWith("lib/")) continue;
			slotFor(map, path).gates.add(place);
		}
	}
	return map;
}

/** Every `lib/` module's verdict, keyed by its path. */
function verdicts(tree: Tree, reached: ReadonlyMap<string, Reach>): Map<string, Verdict> {
	const found = new Map<string, Verdict>();
	for (const path of tree.paths()) {
		if (path.endsWith(".test.ts") || !path.endsWith(".ts")) continue;
		// The library is the `lib/` whichever package roots it, which is what a facet imports by name.
		if (!insideOf(tree, path).startsWith("lib/")) continue;
		found.set(path, homeOf(reached.get(path)));
	}
	return found;
}

/** The table the tree would write: destination => the modules that owe it a move, sorted. */
function expectedTable(byModule: ReadonlyMap<string, Verdict>): Record<string, string[]> {
	const table: Record<string, string[]> = {};
	for (const [path, verdict] of byModule) {
		if (verdict.home === "shared" || verdict.home === "script") continue;
		const dest = verdict.home === "none" ? "none" : (verdict.place ?? "none");
		(table[dest] ??= []).push(path);
	}
	for (const dest of Object.keys(table)) table[dest]?.sort();
	return table;
}

/** Rows the tree has and the table does not, and the reverse. */
function differences(
	expected: Record<string, readonly string[]>,
	listed: Record<string, readonly string[]>,
): { unlisted: string[]; guessed: string[] } {
	const unlisted = Object.entries(expected).flatMap(([dest, files]) =>
		files.filter((file) => !listed[dest]?.includes(file)).map((file) => `${file} => ${dest}`),
	);
	const guessed = Object.entries(listed).flatMap(([dest, files]) =>
		files.filter((file) => !expected[dest]?.includes(file)).map((file) => `${file} => ${dest}`),
	);
	return { unlisted, guessed };
}

/** A tree holding one module nothing reaches: the deletion nobody wrote down. */
function orphanFile(tree: Tree): Tree {
	return withFiles(tree, { "lib/orphan.ts": "export const orphan = 1;\n" });
}

export const sharedHome: Law = {
	id: "shared-home",
	why: "a `lib/` module one entry reaches, unless a script names it itself, or a module only a gate reaches, is named in `OWED` at the place it owes a move to",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const byModule = verdicts(tree, reaches(tree));
		if (byModule.size <= 100) problems.push(`${byModule.size} modules under lib/; the walk stopped resolving`);
		const entries = entriesOf(tree).length;
		if (entries <= 18) problems.push(`${entries} entries on disk; every entry that reaches a module decides its home`);
		const shared = [...byModule.values()].filter((verdict) => verdict.home === "shared").length;
		if (shared <= 17)
			problems.push(`${shared} shared modules; the floor and the platform are reached by more than one entry`);

		const { unlisted, guessed } = differences(expectedTable(byModule), OWED);
		for (const row of unlisted)
			problems.push(`${row}: move it into the one root that reaches it, or name it in OWED at that destination`);
		for (const row of guessed) problems.push(`${row}: delete the row, that module is shared now or gone`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// A module nothing reaches: `homeless => none`, the row the table must carry to stay honest.
		return orphanFile(tree);
	},
};
