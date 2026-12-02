/**
 * The doors we print: a backticked slash-command in the tree's prose is one that exists.
 *
 * #1171 is the reason. The envelope's turn line told a session its shell was hidden and that
 * `/tools` turns it back on, and Pi 1.7.0 registers no such command — `BUILTIN_SLASH_COMMANDS` in
 * the host's `dist/core/slash-commands.js` has no `tools`, and `defaultTools` is the real door. A
 * lead read our own page, passed the dead door on, and a pane spent the hour typing nothing.
 * `extensions/worktree/commands.ts` carried the same class of mistake ("as `/agents` does"), so
 * this is not one sentence to fix but a comparison nobody was making: what we print against what
 * exists.
 *
 * The commands this pack registers are *derived*, not listed again: they are read from the
 * Commands table in `docs/tools-and-commands.md`, which `test/extension-docs.test.ts:177-193`
 * already holds equal to the live surface, so a command that moves moves here for free. What stays
 * literal is the part that is not ours — Pi's own commands, and the spans that begin at a root and
 * are not doors at all.
 *
 * Shape does most of the filtering, which is why the exception table is short: a door is written
 * `` `\/word` `` — lowercase, its span ending there or opening into a space for the arguments it
 * takes — so a second `/`, a dot, a comma, `?`, `:` or a capital excludes `/files/browse/`,
 * `/theme.js`, `/rev?token=`, `/select,<path>`, `/skill:<name>`, `/Users` and `/F` before anything
 * is asked. A span is read between two backticks, so a closing one followed by prose
 * (`` `Box`/diff `` caches) is not a door: the text after it belongs to no span.
 */

import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { walkFiles } from "./helpers/files.ts";
import { sectionOf, tablesOf } from "./helpers/docs.ts";
import { extensionsDir, filesIn, libDir, relative, repo, textOf } from "./helpers/scan.ts";

/** A written door: the front of a backticked span, its word, then the span's end or the space its arguments follow. */
const DOOR = /^\/([a-z][a-z0-9-]*)(?=$| )/;

/**
 * The commands Pi itself registers, which this pack may name and cannot derive.
 *
 * `BUILTIN_SLASH_COMMANDS` as of 1.7.0 (`dist/core/slash-commands.js`), plus the two the host's
 * own built-in extensions add — `llama` and `mcp` (`docs/slash-commands.md`). A bump that adds a
 * command the tree already names fails here, which is the same failure as any other invented door
 * until the list grows by that one word.
 */
const HOST_COMMANDS: readonly string[] = [
	"bug",
	"changelog",
	"clone",
	"compact",
	"copy",
	"export",
	"fork",
	"hotkeys",
	"import",
	"llama",
	"login",
	"logout",
	"mcp",
	"model",
	"name",
	"new",
	"quit",
	"reload",
	"resume",
	"scoped-models",
	"session",
	"settings",
	"share",
	"thinking",
	"tree",
	"trust",
];

/**
 * A span that begins at the root and is not a door, with the reason it is here.
 *
 * A row is a deliberate exception, so each one names what the word really is; the list is short
 * because shape already drops the routes that carry a second slash.
 */
const NOT_A_DOOR: ReadonlyMap<string, string> = new Map([
	["api", "an HTTP mount — a route a page fetches, not a word a person types"],
	["events", "an HTTP mount — the board page's own stream"],
	["files", "an HTTP mount — the file browser's routes"],
	["raw", "an HTTP mount — a file served as bytes"],
	["search", "a path on a SearXNG instance, not a Pi command"],
	["view", "an HTTP mount — the file browser's viewer"],
	["agent", "a POSIX path root in a fixture"],
	["home", "a POSIX path root"],
	["repo", "a path root in a worktree fixture"],
	["select", "a Windows flag (`/select,<path>`), not a command"],
	["tmp", "the OS temporary directory"],
	["var", "a POSIX path root the fixture's symlink note names"],
	[
		"cancel",
		"a verb of the WeChat chat (`SLASH_COMMANDS` in extensions/wechat/commands/slash.ts), typed in a chat window",
	],
	["help", "a verb of the WeChat chat, not a Pi command"],
	["history", "a verb of the WeChat chat, not a Pi command"],
	["status", "a verb of the WeChat chat, not a Pi command"],
	["stop", "a verb of the WeChat chat, not a Pi command"],
]);

/** The prose this scan reads: the docs, plus every `.ts` under `extensions/` and `lib/` — tests included. */
function scannedFiles(): string[] {
	const docs = walkFiles(join(repo, "docs"));
	const code = [extensionsDir, libDir].flatMap((root) => filesIn(root));
	return [...docs, ...code].filter((file) => file.endsWith(".md") || file.endsWith(".ts"));
}

/** The doors one line prints, in order, whether its backtick is literal or escaped. */
function doorsOf(line: string): string[] {
	// A span is what sits between two backticks, so a closing backtick followed by prose (`Box`/diff
	// caches) opens nothing: the pair below is the only reading that does not mistake one for a door.
	return line
		.split("`")
		.filter((_, index) => index % 2 === 1)
		.map((span) => DOOR.exec(span)?.[1])
		.filter((door): door is string => door !== undefined);
}

/**
 * The commands this pack registers, read off the page that already holds them equal to the live
 * surface: one list, one owner (`test/extension-docs.test.ts`).
 */
function registeredCommands(): string[] {
	const page = textOf(join(repo, "docs", "tools-and-commands.md"));
	const command = /^`\/([a-z][a-z0-9]*)`$/;
	const names = tablesOf(sectionOf(page, "Commands"))
		.flat()
		.map((cells) => command.exec(cells[0] ?? "")?.[1])
		.filter((name): name is string => name !== undefined);
	// A parse that stopped matching would leave every case below comparing against nothing.
	expect(names.length, "docs/tools-and-commands.md: the Commands table").toBeGreaterThanOrEqual(19);
	return names;
}

describe("a door we print is one that a person can type", () => {
	test("reads the commands this pack registers off the page that owns them", () => {
		const names = registeredCommands();
		expect(names).toContain("board");
		expect(names).toContain("worktree");
		expect(names).not.toContain("tools");
	});

	test("names every door in the tree that nothing registers", () => {
		const known = new Set([...registeredCommands(), ...HOST_COMMANDS]);
		const offenders: string[] = [];
		for (const file of scannedFiles()) {
			textOf(file)
				.split("\n")
				.forEach((line, index) => {
					for (const door of doorsOf(line)) {
						if (known.has(door) || NOT_A_DOOR.has(door)) continue;
						offenders.push(`${relative(file)}:${index + 1}: \`/${door}\``);
					}
				});
		}
		expect(offenders.sort(), "a printed door no command answers").toEqual([]);
	});

	test("the scan reaches the tree it judges", () => {
		const files = scannedFiles();
		expect(files).toContain(join(repo, "docs", "extensions", "board.md"));
		expect(files).toContain(join(libDir, "host", "tool-set.ts"));
	});

	test("finds a real door, and leaves a mount, a path and a flag alone", () => {
		expect(doorsOf("told `bash` is not active — `/tools` turns it back on.")).toEqual(["tools"]);
		expect(doorsOf("as `/agents` does")).toEqual(["agents"]);
		expect(doorsOf("a subcommand: \\`/board sign <id>\\` and \\`/lead drop\\`")).toEqual(["board", "lead"]);
		expect(
			doorsOf("`/files/browse/`, `/theme.js`, `/rev?token=`, `/select,<path>`, `/skill:<name>`, `/Users`"),
		).toEqual([]);
	});
});
