/**
 * Drift guard for the scripts surface.
 *
 * The docs are how a contributor finds a dev command, so every `bun run <name>` this project's docs
 * name must be an entry in `package.json`, and the scripts table must list every entry. Three
 * exclusions, all facts rather than leniency: `skills/` documents other projects' commands,
 * `CHANGELOG.md` records what a release shipped (so a script renamed since would fail against its own
 * history), and a bare `bun run build` in a fixture is a sample command rather than this package's.
 *
 * The rest covers the places a retired name hides — a CI workflow, and a source string such as the
 * contention hint a failing wait prints — and the shape of the surface itself: a name is a verb or one
 * member of a verb's family, a value runs what it names, and a `&&` chain is the one composition
 * allowed, every segment of it naming a declared script or a toolchain command.
 *
 * Two things are about ownership rather than shape. The order: `KINDS` already states which verbs this
 * surface has, so it states the order too — each family in that order, members alphabetical — and the
 * manifest and this table read in it alike, so a command is where a reader looks for it rather than
 * wherever it was last added. And the surface's one owner: no published pack declares `scripts`, since
 * `scripts/stage.ts` copies a pack's manifest verbatim into a tarball whose `files` ship no `scripts/`,
 * so a value there would name a file the tarball lost — and this law reads the root's manifest only.
 *
 * The Layout table is held the same way: every module under `scripts/` names its own file in
 * `scripts/README.md`. The file name is what is required, never a bare basename a command happens to
 * repeat — `capture:code-review` read as documentation for `shots/code-review.ts` while the module had
 * no row at all, and four more (`changelog.ts`, `gate-lock.ts`, `screens/whole-window.ts`,
 * `boards-live.ts`) sat in the tree with none (#1396). The reverse direction is held too: every `.ts`
 * filename the Layout table names must still exist under `scripts/`, so a row a deletion left behind
 * — the stale `shots/file-browse.ts` and `shots/code-review.ts` pair #1839 retired — is a red rather
 * than a reader's dead end.
 *
 * The last case is what the format gate may walk: `biome.json` must exclude the root's `.pi/`
 * directory and must not exclude `**\/.pi/**`, which would match a worktree's own root.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/**
 * The verbs this surface is spelled with, and what each one promises.
 *
 * A name is `<verb>` — the whole errand — or `<verb>:<target>`, one member of it, so a command says
 * what kind of work it is before it says what it is about. Adding a verb is a deliberate edit here;
 * that is the difference between a family and a ninth spelling.
 */
const KINDS: Readonly<Record<string, string>> = {
	check: "verify the tree — the whole gate, or one phase of it",
	format: "rewrite the tree's formatting, whose dry run is `check:format`",
	verify: "check a surface the gate cannot reach — a terminal, a browser, a host",
	bench: "measure something, and write nothing",
	render: "draw on stdout or into a file",
	capture: "write an asset under `assets/`",
	report: "print a fact, and write nothing",
	sync: "make one copy match the thing it copies",
	migrate: "rewrite the machine's config, once",
	stage: "write what npm would publish, into a directory of its own",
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

/** A `bun run <name>` in a doc, a workflow or a source string. */
const BUN_RUN = /bun run ([A-Za-z0-9:_./-]+)/g;

/** The docs that describe this project, and the ones that record history instead. */
function docs(tree: Tree): string[] {
	return tree.paths().filter((path) => path.endsWith(".md") && !path.endsWith("CHANGELOG.md"));
}

/** Every declared script and what it runs, from the tree's own manifest. */
function declaredOf(tree: Tree, path = "package.json"): Record<string, string> {
	try {
		const manifest = JSON.parse(tree.text(path) ?? "{}") as { scripts?: Record<string, string> };
		return manifest.scripts ?? {};
	} catch {
		return {};
	}
}

/** A declared name's family, and where that family sits in the order the surface states. */
function familyRank(name: string): number {
	return Object.keys(KINDS).indexOf(name.split(":")[0] ?? "");
}

/** The order the surface states: each verb's family in `KINDS` order, members alphabetical within it. */
function surfaceOrder(scripts: readonly string[]): string[] {
	const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);
	return [...scripts].sort((left, right) => familyRank(left) - familyRank(right) || byText(left, right));
}

/** Every `bun run <name>` one file names, in order. */
function commandsIn(tree: Tree, path: string): string[] {
	return [...(tree.text(path) ?? "").matchAll(BUN_RUN)].map(([, command]) => command ?? "");
}

export const scriptsSurface: Law = {
	id: "scripts-surface",
	why: "every command the docs, workflows and sources name is a declared script, the scripts table lists them all in the manifest's order, the order is the surface's, no pack declares scripts, a name and a value say what they run, and a Layout row names a module the tree holds",
	check(tree: Tree): string[] {
		const declared = declaredOf(tree);
		const scripts = Object.keys(declared);
		const problems: string[] = [];
		if (scripts.length === 0) problems.push("package.json declares no scripts, so every claim below is vacuous");

		const table = (tree.text("scripts/README.md") ?? "")
			.split("\n")
			.map((line) => /^\| `bun run ([A-Za-z0-9:_-]+)/.exec(line)?.[1])
			.filter((name) => name !== undefined);
		for (const name of scripts.filter((entry) => !table.includes(entry))) {
			problems.push(
				`package.json: \`${name}\` has no row in the scripts table; a command nobody can find is not a surface`,
			);
		}
		for (const name of table.filter((entry) => !scripts.includes(entry))) {
			problems.push(`scripts/README.md: the table names \`${name}\`, which package.json does not declare`);
		}

		// One order, both lists: the families as `KINDS` declares them, members alphabetical, so a command
		// sits beside its family rather than wherever it was added.
		const owed = surfaceOrder(scripts);
		const outOfOrder = scripts.findIndex((name, at) => name !== owed[at]);
		if (outOfOrder !== -1) {
			problems.push(
				`package.json: position ${outOfOrder + 1} is \`${scripts[outOfOrder] ?? ""}\`, and the surface's order puts \`${owed[outOfOrder] ?? ""}\` there — each verb's family in KINDS order, members alphabetical`,
			);
		}
		const row = table.findIndex((name, at) => name !== scripts[at]);
		if (row !== -1) {
			problems.push(
				`scripts/README.md: row ${row + 1} is \`${table[row] ?? ""}\`, and package.json's script ${row + 1} is \`${scripts[row] ?? ""}\` — the table reads in the manifest's order`,
			);
		}

		// The surface's one owner: a pack's manifest is copied into a tarball that ships no `scripts/`.
		for (const path of tree.paths()) {
			if (!/^packages\/[^/]+\/package\.json$/u.test(path)) continue;
			const own = Object.keys(declaredOf(tree, path));
			if (own.length === 0) continue;
			problems.push(
				`${path}: declares ${own.map((name) => `\`${name}\``).join(", ")} — the dev surface is the root's: this manifest is copied into a tarball whose \`files\` ship no \`scripts/\`, so a command here names a file the tarball lost`,
			);
		}

		const readme = tree.text("scripts/README.md") ?? "";
		for (const path of tree.paths()) {
			if (!path.startsWith("scripts/") || !path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
			if (path.split("/").includes("fixtures")) continue;
			const file = path.slice(path.lastIndexOf("/") + 1);
			if (readme.includes(file)) continue;
			problems.push(`${path}: no Layout row names it, so a contributor reading \`scripts/\` walks past the module`);
		}

		// The reverse direction: a Layout row that names a module the tree no longer holds is a dead end,
		// and the forward check cannot see it because there is no file left to demand a row.
		const scriptsModules = new Set(
			tree
				.paths()
				.filter((path) => path.startsWith("scripts/") && path.endsWith(".ts"))
				.map((path) => path.slice(path.lastIndexOf("/") + 1)),
		);
		const layoutLines = readme.split("\n");
		const layoutAt = layoutLines.findIndex((line) => line.trim() === "## Layout");
		if (layoutAt === -1) {
			problems.push("scripts/README.md: no `## Layout` section, so the Layout table has nothing to read");
		} else {
			const rows: string[] = [];
			for (const line of layoutLines.slice(layoutAt + 1)) {
				if (line.startsWith("## ")) break;
				if (line.trimStart().startsWith("|")) rows.push(line);
			}
			// Bare filenames only: the Layout rows also mention paths into `test/`, `lib/` and `fixtures/`,
			// which are another tree's modules rather than a `scripts/` row's own.
			const named = new Set(
				rows.flatMap((line) => line.match(/(?<![A-Za-z0-9_./-])[A-Za-z0-9][A-Za-z0-9_.-]*\.ts\b/g) ?? []),
			);
			for (const name of named) {
				if (scriptsModules.has(name)) continue;
				problems.push(
					`scripts/README.md: the Layout table names \`${name}\`, which no module under scripts/ has — a deleted file stayed in the row`,
				);
			}
		}

		for (const path of docs(tree)) {
			for (const command of commandsIn(tree, path)) {
				if (scripts.includes(command)) continue;
				const why = command.includes("/")
					? "is a file path; add or use a package script, so the command is discoverable and renameable"
					: "is not a script in package.json";
				problems.push(`${path}: \`bun run ${command}\` ${why}`);
			}
		}

		for (const path of tree.paths().filter((entry) => entry.startsWith(".github/") && entry.endsWith(".yml"))) {
			for (const command of commandsIn(tree, path)) {
				if (!scripts.includes(command))
					problems.push(`${path}: \`bun run ${command}\` is not a script in package.json`);
			}
		}

		for (const [name, value] of Object.entries(declared)) {
			const segments = value.split(CHAIN).map((segment) => segment.trim());
			if (segments.length === 1) {
				if (!RUNS.some((pattern) => pattern.test(value))) {
					problems.push(`package.json: \`${name}\` runs \`${value}\` — name the file or the command it runs`);
				}
			} else {
				const unknown = segments.filter((segment) => !RUNS.some((pattern) => pattern.test(segment)));
				if (unknown.length > 0)
					problems.push(`package.json: \`${name}\` chains \`${unknown.join(", ")}\`, which names nothing it runs`);
				const named = segments.filter((segment) => SCRIPT_NAME.test(segment));
				if (named.length === 0)
					problems.push(`package.json: \`${name}\` chains ${segments.length} commands and names no script`);
				if (named.some((segment) => SCRIPT_NAME.exec(segment)?.[1] === name))
					problems.push(`package.json: \`${name}\` chains itself`);
			}
			const target = SCRIPT_FILE.exec(value)?.[1];
			if (target !== undefined && tree.text(target) === undefined) {
				problems.push(`package.json: \`${name}\` runs \`${target}\`, which a rename left out of the tree`);
			}
		}

		for (const name of scripts) {
			const [kind, target, ...rest] = name.split(":");
			if (rest.length > 0) {
				problems.push(`package.json: \`${name}\` has two colons; a name is <verb> or <verb>:<target>`);
				continue;
			}
			if (kind === undefined || KINDS[kind] === undefined) {
				problems.push(
					`package.json: \`${name}\` starts with "${kind ?? ""}", which is not one of ${Object.keys(KINDS).join(", ")}`,
				);
				continue;
			}
			if (target !== undefined && !/^[a-z][a-z0-9-]*$/.test(target)) {
				problems.push(`package.json: \`${name}\` has the target "${target}", which is not lowercase kebab`);
			}
		}

		for (const path of tree.paths()) {
			if (!path.endsWith(".ts")) continue;
			if (!["extensions/", "lib/", "scripts/", "test/"].some((root) => path.startsWith(root))) continue;
			for (const command of commandsIn(tree, path)) {
				if (!command.includes(":") || scripts.includes(command)) continue;
				problems.push(`${path}: \`bun run ${command}\` is not a script in package.json`);
			}
		}

		const includes = (() => {
			try {
				const config = JSON.parse(tree.text("biome.json") ?? "{}") as { files?: { includes?: string[] } };
				return config.files?.includes ?? [];
			} catch {
				return [];
			}
		})();
		if (!includes.includes("!.pi/**")) {
			problems.push(
				"biome.json: names no `!.pi/**`, so the root .gitignore is the only rule and the formatter descends into the worktrees",
			);
		}
		if (includes.includes("!**/.pi/**")) {
			problems.push(
				"biome.json: `!**/.pi/**` matches a worktree's whole checkout, so the format gate checks nothing there",
			);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A page that names a retired command, a pack that declares one of its own, and a Layout row naming
		// a module the tree no longer holds: the hint a reader follows and the runner does not know, the
		// command a tarball would ship with no file behind it, and the row the forward check cannot see.
		const readme = tree.text("scripts/README.md") ?? "";
		const stale = "| `shots/` | A page capture — `board.ts`, `file-browse.ts`. |";
		const at = readme.indexOf("## Layout");
		const brokenReadme =
			at === -1
				? `${readme}\n## Layout\n\n${stale}\n`
				: `${readme.slice(0, at)}## Layout\n\n${stale}\n${readme.slice(at + "## Layout".length)}`;
		return withFiles(tree, {
			"docs/gap.md": "Run `bun run not-a-script` to see it.\n",
			"packages/pi-bytefly-code/package.json": JSON.stringify({
				name: "@gavin-hu/pi-bytefly-code",
				scripts: { "check:format": "biome format ." },
			}),
			"scripts/README.md": brokenReadme,
		});
	},
};
