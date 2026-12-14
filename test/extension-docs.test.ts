/**
 * Contract guard for the extension pages. Every page is written for a reader who uses the pack rather than
 * changes it, so this holds what makes that a rule: a page whose sections drift, a page grown into a manual, a
 * capability the extension ships but never names, an index row that names no extension or files one under the
 * wrong page, and a store under the agent directory that no page says where it lives. It loads every factory
 * through the fake runtime for the same reason `extension-load.test.ts` does: the registered surface is the
 * fact a page has to match, not a list a contributor maintains twice.
 */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, test } from "bun:test";
import { headingsOf, pageTextIn, sectionOf, tablesOf } from "./helpers/docs.ts";
import { posixPath, walkFiles } from "./helpers/files.ts";
import { extensionDirs } from "./helpers/scan.ts";
import { registeredSurface } from "./helpers/surface.ts";

const root = join(import.meta.dir, "..");

/** The module kinds a walk reads: every package's extensions, and the library's package. */
const LIBRARY = "packages/pi-bytefly/lib";
const docsDir = join(root, "docs", "extensions");

/** The extension entry files the package manifest declares. */
const manifest: string[] = JSON.parse(readFileSync(join(root, "package.json"), "utf-8")).pi.extensions;

/** An extension's name, from its manifest entry: the directory holding its `index.ts`, at any depth. */
function nameOf(entry: string): string {
	return entry.split("/").at(-2) ?? entry;
}

const names = manifest.map(nameOf).sort();

/**
 * Pages a registered tool owns rather than an extension: `card` answers a different question from the
 * collection, so it has a page of its own and is held to the same template, links and length.
 */
const TOOL_PAGES = ["card"];

/** Every page in `docs/extensions/`: one per extension, and the tool pages beside them. */
const pages = [...names, ...TOOL_PAGES].sort();

describe("the extension doc set", () => {
	test("has one page per manifest extension and per documented tool, and no orphan page", () => {
		const found = [...new Bun.Glob("*.md").scanSync(docsDir)]
			.filter((file) => file !== "README.md")
			.map((file) => file.slice(0, -3))
			.sort();
		expect(found).toEqual(pages);
	});

	test("lists every page in the index", () => {
		const index = readFileSync(join(docsDir, "README.md"), "utf-8");
		const missing = names.filter((name) => !index.includes(`](./${name}.md)`));
		expect(missing, "a doc the index does not list").toEqual([]);
	});

	test("keeps the extension tree free of Markdown", () => {
		const pages = extensionDirs.flatMap((dir) => [...new Bun.Glob("**/*.md").scanSync(dir)]).sort();
		expect(pages, "an extension's doc is docs/extensions/<name>.md, not a file beside the code").toEqual([]);
	});
});

/**
 * The page: what the reader can do, how to try it, and one reference half under
 * it. The allowlist is the point — a contributor section cannot creep back in, and
 * a page cannot grow back into a manual, without failing here.
 */
const USER_SECTIONS = ["What you can do", "Try it", "Reference", "Limits", "Settings", "Learn more"];

/**
 * A page stays short; the walkthrough belongs in `docs/tutorials/`.
 *
/** A page stays short: 140 rather than 120, because eight of 23 pages reached the old bar with no line to spare. */
const USER_PAGE_LINES = 140;

describe("the end-user template", () => {
	for (const name of pages) {
		test(`${name}.md`, () => {
			const text = pageTextIn(docsDir, name);
			const headings = headingsOf(text);

			expect(text.startsWith(`# ${name} — `), "the title names the extension").toBe(true);
			expect(headings[0], "what the reader can do comes first").toBe("What you can do");
			expect(headings[1], "then how to try it").toBe("Try it");
			expect(headings, "the page sends the reader onward").toContain("Learn more");

			expect(
				headings.filter((heading) => !USER_SECTIONS.includes(heading)),
				"a contributor section crept back in",
			).toEqual([]);
			const order = headings.map((heading) => USER_SECTIONS.indexOf(heading));
			expect(order, "the sections are out of order").toEqual([...order].sort((left, right) => left - right));

			const table = tablesOf(sectionOf(text, "What you can do"))[0] ?? [];
			expect(table[0], "the table says what the reader wants and what to do").toEqual(["What you want", "What to do"]);
			expect(table.length, "the table has at least one row").toBeGreaterThan(1);

			const learnMore = sectionOf(text, "Learn more");
			expect(learnMore, "a link onward").toMatch(/\]\(\.{1,2}\/[^)\s]+\.md\)/);

			expect(
				text.split("\n").length,
				"a rewritten page stays short; the walkthrough lives in docs/tutorials",
			).toBeLessThanOrEqual(USER_PAGE_LINES);
		});
	}
});

describe("the registered surface is on the page", () => {
	for (const entry of manifest) {
		test(entry, async () => {
			const text = pageTextIn(docsDir, nameOf(entry));
			const { tools, commands } = await registeredSurface(entry);

			const missingTools = tools.filter((tool) => !new RegExp(`\`[^\`]*\\b${tool}\\b[^\`]*\``).test(text));
			const missingCommands = commands.filter((command) => !text.includes(`\`/${command}`));
			expect({ tools: missingTools, commands: missingCommands }).toEqual({ tools: [], commands: [] });
		});
	}
});

/**
 * One row of the surface index, as the page writes it: the name in backticks, the
 * extension page it links, and the one clause that says what it does.
 */
interface SurfaceRow {
	/** The page's own spelling: `` `board` `` for a tool, `` `/board` `` for a command. */
	spelled: string;
	/** The name alone, with a command's leading slash removed. */
	name: string;
	/** The extension that registers it, when the row's link names one. */
	service: string;
	/** Every cell, so a row of the wrong width fails with the row in the message. */
	cells: string[];
}

/** The rows of one section's first table, read by the names the page is meant to carry. */
function surfaceRows(page: string, section: string): SurfaceRow[] {
	const table = tablesOf(sectionOf(page, section))[0] ?? [];
	return table.slice(1).map((cells) => ({
		spelled: cells[0] ?? "",
		name: /^`\/?([^`]+)`$/.exec(cells[0] ?? "")?.[1] ?? "",
		service: /^\[[^\]]*\]\(\.\/([^)/]+)\.md\)$/.exec(cells[1] ?? "")?.[1] ?? "",
		cells,
	}));
}

/**
 * The surface index: every name the pack registers, in one list, each on the page
 * that owns it.
 *
 * The extension pages are held to their own surface one at a time; this is the set
 * as a whole, which is what a reader who remembers `/browse` and not `file-browse`
 * needs. The clause beside a name is prose and not compared, because an index is a
 * sentence about where to look, not a second copy of what each tool does.
 */
describe("the surface index", () => {
	const page = readFileSync(join(root, "docs", "extensions", "README.md"), "utf-8");
	const tables = { Tools: surfaceRows(page, "Tools"), Commands: surfaceRows(page, "Commands") };

	test("names every registered tool and command, on the page that registers it", async () => {
		const expected: Record<keyof typeof tables, Array<[string, string]>> = { Tools: [], Commands: [] };
		for (const entry of manifest) {
			const { tools, commands } = await registeredSurface(entry);
			expected.Tools.push(...tools.map((tool): [string, string] => [tool, nameOf(entry)]));
			expected.Commands.push(...commands.map((command): [string, string] => [command, nameOf(entry)]));
		}
		// Both directions in one comparison: a name the page misses, a name it lists that
		// nothing registers, and a row filed under the wrong extension each name themselves.
		const listed = (rows: SurfaceRow[]) => rows.map((row): [string, string] => [row.name, row.service]);
		const byName = (left: [string, string], right: [string, string]) => left[0].localeCompare(right[0]);
		expect(listed(tables.Tools).sort(byName), "docs/extensions/README.md: the tool list drifted").toEqual(
			expected.Tools.sort(byName),
		);
		expect(listed(tables.Commands).sort(byName), "docs/extensions/README.md: the command list drifted").toEqual(
			expected.Commands.sort(byName),
		);
	});

	test("writes each row the way a reader types it", () => {
		for (const [section, rows] of Object.entries(tables)) {
			// A scan that stopped matching would make the case above compare two empty lists.
			expect(rows.length, `${section} has a table`).toBeGreaterThan(0);
			const shape = section === "Commands" ? /^`\/[a-z][a-z0-9]*`$/ : /^`[a-z][a-z0-9_]*`$/;
			const problems = rows
				.filter((row) => !shape.test(row.spelled) || row.name === "" || row.service === "")
				.map((row) => `${section}: ${row.cells.join(" | ")}`);
			expect(problems, "a row with no name, no owning page, or the wrong spelling").toEqual([]);
		}
	});

	test("says what each name does, in one clause", () => {
		const problems = Object.entries(tables).flatMap(([section, rows]) =>
			rows
				.filter((row) => row.cells.length !== 3 || (row.cells[2] ?? "") === "")
				.map((row) => `${section}: ${row.cells.join(" | ")}`),
		);
		expect(problems, "a row with no clause, or a column too many").toEqual([]);
	});
});

/**
 * One place a module puts state under the agent directory, and what the page says about it.
 *
 * The row is the location as the tree spells it; `page` is the page that must name it,
 * empty for a `lib/` store whose row is in `lib/README.md`; `names` is the literal the
 * module itself has to still contain, so a moved directory fails here rather than in a
 * reader's terminal.
 */
interface StoreRow {
	/** The location, written the way the extension pages write it. */
	location: string;
	/** The page that names the location in the reader's spelling; empty for `lib/`. */
	page: string;
	/** The module that decides where it goes, relative to the repository root. */
	module: string;
	/** The directory or file name, as the code spells it. */
	names: string;
	/** A second module that spells the name, when the first joins its constant. */
	constantsIn?: string;
}

/** The modules that own a location under the agent directory. */
const STORES: readonly StoreRow[] = [
	{
		location: "<agent-dir>/repos/<repo-id>/plans/",
		page: "plan.md",
		module: "packages/pi-bytefly/extensions/plan/plans.ts",
		constantsIn: "packages/pi-bytefly/lib/record/plans/paths.ts",
		names: "plans",
	},
	{
		location: "<agent-dir>/memory.md",
		page: "memory.md",
		module: "packages/pi-bytefly/extensions/memory/store.ts",
		names: "memory.md",
	},
	{
		location: "<agent-dir>/wechat/",
		page: "wechat.md",
		module: "packages/pi-bytefly-wechat/extensions/wechat/state/credentials.ts",
		names: "wechat",
	},
	{
		location: "<agent-dir>/jobs/<project>/",
		page: "job.md",
		module: "packages/pi-bytefly/extensions/job/store-dir.ts",
		names: "jobs",
	},
	{
		location: "<agent-dir>/repos/<repo-id>/worktrees.json",
		page: "git.md",
		module: "packages/pi-bytefly/extensions/git/worktree/registry.ts",
		names: "worktrees.json",
	},
	{
		location: "<agent-dir>/bytefly/update.json",
		page: "bytefly.md",
		module: "packages/pi-bytefly/extensions/bytefly/update/cache.ts",
		names: "update.json",
	},
	{
		location: "<agent-dir>/repos/<repo-id>/team/",
		page: "team.md",
		module: "packages/pi-bytefly-team/extensions/team/card/door.ts",
		constantsIn: "packages/pi-bytefly/lib/record/team/root.ts",
		names: "team",
	},
	{
		location: "<agent-dir>/bytefly.json",
		page: "",
		module: "packages/pi-bytefly/lib/host/config.ts",
		names: "bytefly.json",
	},
];

/**
 * Modules that read the agent directory without owning a place in it.
 *
 * This is the ratchet: a module that starts anchoring a path on the agent directory is
 * either a store row or listed here with a reason, so a new store cannot ship unannounced.
 */
const READS_AGENT_DIR = new Map<string, string>([
	["packages/pi-bytefly/extensions/bytefly/panel/commands.ts", "opens the settings screen over Pi's own file"],
	["packages/pi-bytefly/extensions/bytefly/panel/settings-runtime.ts", "reads and writes Pi's own settings"],
	[
		"packages/pi-bytefly/extensions/bytefly/panel/tui/writes.ts",
		"names the file a toggle's entry lands in, for the row's fact",
	],
	["packages/pi-bytefly/extensions/bytefly/picker/discovery.ts", "finds installed packages in the agent directory"],
	["packages/pi-bytefly/extensions/bytefly/picker/resources.ts", "reads a package's own metadata"],
	[
		"packages/pi-bytefly/extensions/bytefly/picker/runtime.ts",
		"names the settings file a write landed in, for the confirm",
	],
	["packages/pi-bytefly/extensions/bytefly/picker/toggle.ts", "writes Pi's own settings through the host"],
	["packages/pi-bytefly/extensions/bytefly/footer/register.ts", "hands the agent directory to the label follower"],
	["packages/pi-bytefly/extensions/bytefly/update/check.ts", "asks the package manager what is installed"],
	["packages/pi-bytefly/extensions/bytefly/update/register.ts", "wires the update check to the cache"],
	[
		"packages/pi-bytefly-team/extensions/team/mail/open.ts",
		"reads this machine's identity file at the start, which a read may skip",
	],
	["packages/pi-bytefly/extensions/subagent/agents.ts", "reads the agent definitions Pi ships"],
	["packages/pi-bytefly/extensions/subagent/index.ts", "hands the agent directory to the log sweep at session start"],
	["packages/pi-bytefly/extensions/subagent/run.ts", "opens one run's log under the agent directory"],
	[
		"packages/pi-bytefly-wechat/extensions/wechat/commands/commands.ts",
		"opens the bridge's own directory for its report",
	],
	["packages/pi-bytefly-wechat/extensions/wechat/index.ts", "hands the agent directory to the bridge"],
	[
		"packages/pi-bytefly/extensions/plan/prune.ts",
		"derives the plans directory a sweep reads and the board that protects it",
	],
	[
		"packages/pi-bytefly/extensions/git/worktree/config.ts",
		"owns a location in the checkout, not one under the agent directory",
	],
	[
		"packages/pi-bytefly-team/extensions/team/card/session.ts",
		"derives the bus directory a card's owner is read from, and the plan store a plan is proved against",
	],
	[
		"packages/pi-bytefly-team/extensions/team/member/window.ts",
		"derives the round's root for the window's reads, and the bus directory its roster comes from",
	],
]);

/** Every non-test module under `directory`, relative to the repository root. */
function modulesIn(directory: string): string[] {
	return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
		const path = `${directory}/${entry.name}`;
		if (entry.isDirectory()) return modulesIn(path);
		if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return [];
		return [path];
	});
}

describe("the stores under the agent directory", () => {
	test("declares every module that anchors on the agent directory", () => {
		const anchored = [
			...extensionDirs.flatMap((dir) => modulesIn(posixPath(relative(root, dir)))),
			...modulesIn(LIBRARY),
		]
			.filter((module) => /getAgentDir|CONFIG_DIR_NAME/.test(readFileSync(join(root, module), "utf-8")))
			.sort();
		// A scan that stopped matching would make the ratchet vacuous.
		expect(anchored.length).toBeGreaterThan(10);
		const declared = new Set([
			...STORES.flatMap((store) => [store.module, store.constantsIn].filter((file) => file !== undefined)),
			...READS_AGENT_DIR.keys(),
		]);
		expect(
			anchored.filter((module) => !declared.has(module)),
			"a module anchoring on the agent directory with no store row and no reader entry",
		).toEqual([]);
	});

	test("spells an agent-directory location one way", () => {
		// Prose is where the spelling drifted: every sweep fixed the page it was reading
		// and left `<agentDir>` in the rest, because only a store row was ever checked. A
		// page says `~/.pi/agent/…`; a row or a comment says `<agent-dir>/…`.
		const scanned = ["docs", "packages", LIBRARY, "scripts"].flatMap((directory) => walkFiles(join(root, directory)));
		const offenders = scanned
			.filter((file) => file.endsWith(".md") || file.endsWith(".ts"))
			.filter((file) => readFileSync(file, "utf-8").includes("<agentDir>"))
			.map((file) => posixPath(relative(root, file)));
		expect(offenders, "write `<agent-dir>` in a row or a comment, `~/.pi/agent` in a page").toEqual([]);
	});

	test("names each store's location on its page", () => {
		// A page has no Files table to carry the row, so it says where the store lives in
		// the reader's own spelling: `~/.pi/agent/…`.
		const missing: string[] = [];
		for (const store of STORES) {
			if (store.page === "") continue;
			const spelled = store.location.replace("<agent-dir>/", "~/.pi/agent/");
			if (!pageTextIn(docsDir, store.page.replace(/\.md$/, "")).includes(spelled)) {
				missing.push(`${store.page}: the page never says ${spelled}`);
			}
		}
		expect(missing, "a store whose page does not say where it lives").toEqual([]);
	});

	test("keeps each store under the name its own module spells", () => {
		const problems: string[] = [];
		for (const store of STORES) {
			const sources = [store.module, ...(store.constantsIn === undefined ? [] : [store.constantsIn])];
			const missing = sources.filter((file) => !existsSync(join(root, file)));
			if (missing.length > 0) {
				problems.push(`${store.location}: ${missing.join(", ")} does not exist`);
				continue;
			}
			// Any source: a module often joins a constant the shared module spells.
			if (!sources.some((file) => readFileSync(join(root, file), "utf-8").includes(store.names))) {
				problems.push(`${store.location}: ${sources.join(", ")} no longer names ${store.names}`);
			}
		}
		expect(problems, "a store whose module no longer spells its location").toEqual([]);
	});
});
