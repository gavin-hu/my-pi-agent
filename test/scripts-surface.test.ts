/**
 * Drift guard for the scripts surface.
 *
 * The docs are how a contributor finds a dev command, so every `bun run <name>` this
 * project's docs name must be an entry in `package.json`, and the scripts table must
 * list every entry. Three exclusions, all facts rather than leniency: `skills/`
 * documents other projects' commands, `CHANGELOG.md` records what a release shipped
 * (so a script renamed since would fail against its own history), and a bare
 * `bun run build` in a fixture is a sample command rather than this package's.
 *
 * The next cases cover the places a retired name hides: a CI workflow (a `run:` line is
 * a command nobody re-reads) and a source string (the contention hint a failing wait
 * prints), where a colon is what a package script name looks like.
 *
 * The last two are the shape of the surface itself, which is the other half of a
 * rename: a name is a verb or one member of a verb's family, and a value runs what it
 * names. `screenshot:tools` used to run `tools:render`, so `package.json` could not
 * say what it did; a value that is a bare alias of another script is that defect again.
 * A `&&` chain is the one composition allowed, and every segment of it has to name a
 * declared script or a toolchain command: `check` is the three commands a landing needs,
 * said out loud, rather than a script of ours that hides them.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { posixPath, walkFiles } from "./helpers/files.ts";
import { extensionsDir, libDir, relative, scriptsDir, testDir } from "./helpers/scan.ts";

const repo = posixPath(join(import.meta.dir, ".."));
/** Every declared script and what it runs, so a failure can name the ones the docs forgot. */
const DECLARED: Record<string, string> = (
	JSON.parse(readFileSync(join(repo, "package.json"), "utf-8")) as { scripts: Record<string, string> }
).scripts;

/** The names alone, which is what the docs are compared against. */
const SCRIPTS: string[] = Object.keys(DECLARED);

/**
 * The verbs this surface is spelled with, and what each one promises.
 *
 * A name is `<verb>` — the whole errand — or `<verb>:<target>`, one member of it, so a
 * command says what kind of work it is before it says what it is about. Adding a verb is a
 * deliberate edit to this table; that is the difference between a family and a ninth spelling.
 */
const KINDS: Record<string, string> = {
	check: "verify the tree — the whole gate, or one phase of it",
	format: "rewrite the tree's formatting, whose dry run is `check:format`",
	verify: "check a surface the gate cannot reach — a terminal, a browser, a host",
	bench: "measure something, and write nothing",
	render: "draw on stdout or into a file",
	capture: "write an asset under `assets/`",
	report: "print a fact, and write nothing",
	sync: "make one copy match the thing it copies",
	migrate: "rewrite the machine's config, once",
};

/** The `scripts/` file a value runs, and the shape that captures which one it is. */
const SCRIPT_FILE = /^bun run (scripts\/[\w./-]+\.ts)(?: |$)/;

/** What one command may be: a file in this repository's `scripts/`, a declared script, or a binary. */
const RUNS: readonly RegExp[] = [
	SCRIPT_FILE,
	/^bun run [\w:-]+(?: |$)/,
	/^tsc(?: |$)/,
	/^biome(?: |$)/,
	/^bun test(?: |$)/,
];

/** The segments a `&&` chain is split into, and the one composition a value may be. */
const CHAIN = /\s*&&\s*/;
const SCRIPT_NAME = /^bun run ([\w:-]+)(?: |$)/;

/**
 * A `bun run <name>` in a doc. A file path is matched too, on purpose: a command the
 * docs spell as `bun run scripts/x.ts` bypasses the scripts surface this guard keeps.
 */
const BUN_RUN = /bun run ([A-Za-z0-9:_./-]+)/g;

/** Every doc that describes this project: the root, the doc trees, and the package's own. */
function docs(): string[] {
	const trees = ["docs", "extensions", "lib", "scripts", "test", ".github"].map((dir) => join(repo, dir));
	const rootDocs = readdirSync(repo)
		.filter((name) => name.endsWith(".md"))
		.map((name) => join(repo, name));
	return [...rootDocs, ...trees.flatMap((tree) => walkFiles(tree))]
		.filter((file) => file.endsWith(".md"))
		.filter((file) => !relative(file).endsWith("CHANGELOG.md"));
}

describe("the scripts surface", () => {
	test("the scripts table in scripts/README.md lists every entry", () => {
		const rows = readFileSync(join(repo, "scripts", "README.md"), "utf-8")
			.split("\n")
			.map((line) => /^\| `bun run ([A-Za-z0-9:_-]+)/.exec(line)?.[1])
			.filter((name) => name !== undefined);
		const undocumented = SCRIPTS.filter((name) => !rows.includes(name)).map(
			(name) => `package.json: \`${name}\` has no row in the scripts table; a command nobody can find is not a surface`,
		);
		const undeclared = rows
			.filter((name) => !SCRIPTS.includes(name))
			.map((name) => `scripts/README.md: the table names \`${name}\`, which package.json does not declare`);
		expect([...undocumented, ...undeclared]).toEqual([]);
	});

	test("the Layout table names every module under scripts/", () => {
		// A module with no row is a module a contributor reads past: `changelog.ts`, `gate-lock.ts`,
		// `screens/whole-window.ts` and `boards-live.ts` all sat in the tree with none. The file name
		// is what is required, never a bare basename a command happens to repeat — `capture:code-review`
		// read as documentation for `shots/code-review.ts` while the module had no row at all.
		const table = readFileSync(join(repo, "scripts", "README.md"), "utf-8");
		const missing = walkFiles(join(repo, "scripts"))
			.filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
			.filter((file) => !relative(file).split("/").includes("fixtures"))
			.map((file) => posixPath(file).slice(posixPath(file).lastIndexOf("/") + 1))
			.filter((name) => !table.includes(name))
			.sort();
		expect(missing, "add a Layout row naming the module's own file").toEqual([]);
	});

	test("every command the docs name is a declared script, never a file path", () => {
		const offenders: string[] = [];
		for (const file of docs()) {
			const text = readFileSync(file, "utf-8");
			for (const [, command] of text.matchAll(BUN_RUN)) {
				if (SCRIPTS.includes(command)) continue;
				const why = command.includes("/")
					? "is a file path; add or use a package script, so the command is discoverable and renameable"
					: "is not a script in package.json";
				offenders.push(`${relative(file)}: \`bun run ${command}\` ${why}`);
			}
		}
		expect(offenders).toEqual([]);
	});

	test("every command a workflow runs is a declared script", () => {
		const offenders: string[] = [];
		for (const file of walkFiles(join(repo, ".github")).filter((name) => name.endsWith(".yml"))) {
			for (const [, command] of readFileSync(file, "utf-8").matchAll(BUN_RUN)) {
				if (SCRIPTS.includes(command)) continue;
				offenders.push(`${relative(file)}: \`bun run ${command}\` is not a script in package.json`);
			}
		}
		expect(offenders, "CI runs a script a contributor cannot run").toEqual([]);
	});

	test("every name is a verb, or one member of a verb's family", () => {
		const verbs = Object.keys(KINDS).join(", ");
		const offenders: string[] = [];
		for (const name of SCRIPTS) {
			const [kind, target, ...rest] = name.split(":");
			if (rest.length > 0) {
				offenders.push(`package.json: \`${name}\` has two colons; a name is <verb> or <verb>:<target>`);
				continue;
			}
			if (KINDS[kind] === undefined) {
				offenders.push(`package.json: \`${name}\` starts with "${kind}", which is not one of ${verbs}`);
				continue;
			}
			if (target !== undefined && !/^[a-z][a-z-]*$/.test(target)) {
				offenders.push(`package.json: \`${name}\` has the target "${target}", which is not lowercase kebab`);
			}
		}
		expect(offenders).toEqual([]);
	});

	test("every value runs what it names, never a bare alias of another script", () => {
		const offenders = Object.entries(DECLARED).flatMap(([name, value]) => {
			const segments = value.split(CHAIN).map((segment) => segment.trim());
			if (segments.length === 1) {
				return RUNS.some((pattern) => pattern.test(value))
					? []
					: [`package.json: \`${name}\` runs \`${value}\` — name the file or the command it runs`];
			}
			const unknown = segments.filter((segment) => !RUNS.some((pattern) => pattern.test(segment)));
			if (unknown.length > 0) {
				return [`package.json: \`${name}\` chains \`${unknown.join(", ")}\`, which names nothing it runs`];
			}
			// A chain of one declared script is an alias wearing a chain's clothes.
			const named = segments.filter((segment) => SCRIPT_NAME.test(segment));
			if (named.length === 0)
				return [`package.json: \`${name}\` chains ${segments.length} commands and names no script`];
			const self = named.filter((segment) => SCRIPT_NAME.exec(segment)?.[1] === name);
			return self.length === 0 ? [] : [`package.json: \`${name}\` chains itself`];
		});
		expect(offenders).toEqual([]);
	});

	test("every file a value names is in the tree", () => {
		const offenders = Object.entries(DECLARED).flatMap(([name, value]) => {
			const target = SCRIPT_FILE.exec(value)?.[1];
			if (target === undefined) return [];
			const present = existsSync(join(repo, ...target.split("/")));
			return present ? [] : [`package.json: \`${name}\` runs \`${target}\`, which a rename left out of the tree`];
		});
		expect(offenders, "a command that runs nothing is a command nobody can run").toEqual([]);
	});

	test("a colon-named command in a source string is a declared script", () => {
		const offenders: string[] = [];
		for (const file of [extensionsDir, libDir, scriptsDir, testDir].flatMap((dir) => walkFiles(dir))) {
			if (!file.endsWith(".ts")) continue;
			for (const [, command] of readFileSync(file, "utf-8").matchAll(BUN_RUN)) {
				if (!command.includes(":") || SCRIPTS.includes(command)) continue;
				offenders.push(`${relative(file)}: \`bun run ${command}\` is not a script in package.json`);
			}
		}
		expect(offenders, "a hint that names a retired command sends the reader nowhere").toEqual([]);
	});

	/**
	 * What the format gate may walk, held where a reader of `check:format` will meet it.
	 *
	 * `biome.json` sets `vcs.useIgnoreFile`, so biome honours the **root** `.gitignore` and no other —
	 * and #823 removed `.pi/` from it, to keep one owner for ignore rules. The formatter then descended
	 * into `.pi/worktrees/`, where every managed checkout carries its own `biome.json`, and refused the
	 * tree with "Found a nested root configuration": `bun run check` was red in the main checkout while
	 * every worktree stayed green. The negation lives here rather than back in `.gitignore` because the
	 * ignore file must not grow a second job, and the pattern names the root's own `.pi` directory
	 * rather than matching a `.pi` segment anywhere: a worktree's root *is* `.pi/worktrees/<name>`, so
	 * the wider form excludes the whole checkout and the gate silently checks nothing — measured.
	 *
	 * No behavioural test can see the defect: it needs a populated `.pi/worktrees/`, which CI never has
	 * and a review tree never has. So this pins the one line the failure depends on — a drift guard,
	 * and the hand check in #832's acceptance (`mkdir -p .pi/worktrees/probe && cp biome.json
	 * .pi/worktrees/probe/ && bun run check:format`) is what proves it against biome itself.
	 */
	test("the format gate does not descend into the managed worktrees", () => {
		const config = JSON.parse(readFileSync(join(repo, "biome.json"), "utf-8")) as {
			files?: { includes?: string[] };
		};
		const includes = config.files?.includes ?? [];
		expect(includes, "biome.json names no `files.includes`, so the root .gitignore is the only rule").toContain(
			"!.pi/**",
		);
		// The narrower spelling matters: `**/.pi/**` matches a worktree's own root as well, and the gate
		// then reports `Checked 0 files` there — worse than the red it replaced.
		expect(includes, "the pattern must not exclude a worktree's whole checkout").not.toContain("!**/.pi/**");
	});
});
