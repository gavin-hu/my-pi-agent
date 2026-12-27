/**
 * The capability register: what a refused call is told, and the lines the model reads.
 *
 * The gate answers one question, at the one moment it is asked — a call was just refused, so what
 * now? — and the answer is three lines (`packet.ts`): the construct, the better one, and the door
 * out. One lookup feeds the middle line: the program the command was about, when this pack knows one,
 * with the line that installs it (`png` → `magick`, `brew install imagemagick`).
 *
 * A row's line is one *per package manager*, because the same sentence is read on three platforms and
 * naming Homebrew to a Windows session buys a second failure: `brew` is not installed either. Three
 * columns rather than a guess at the reader, and `installLine` is their only reader.
 *
 * It holds no inventory of the session's tools, and no vocabulary of them either. The harness prints
 * the tool block itself, before every turn, from the tools it actually registered, so a *roster* kept
 * here can only drift — and it did: it named five tools a session did not have. A dictionary of
 * subject words did no better: "use `read_doc` for that" is a promise about a reader the session may
 * not have, and it is wrong in exactly the case it is read in (`#1611`).
 *
 * What the second paragraph does not rule out is a *verb table*: a tool and what it is for, filtered
 * at the call by the names the session actually offers (`readTools`, `READ_TOOLS`). Nothing in the
 * refused command chooses between the rows — the family says a read is owed, and the filter says which
 * reads this session can do — so the sentence a refusal prints is a fact about the call rather than a
 * promise about the pack. A name that is not in the set contributes nothing, which is the property
 * the roster never had.
 *
 * Value-only: a string in, a string out, no Pi and no I/O.
 */

import { FIND_TOOL, GREP_TOOL, LS_TOOL, READ_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { RepoState } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";

/** The install line, one per package manager: Homebrew, Debian's apt, and winget. */
export interface InstallLines {
	/** macOS, where Homebrew is the package manager a session has or installs first. */
	darwin: string;
	/** Linux, and every platform that is neither one: the Debian family, which most CI images are. */
	linux: string;
	/** Windows, where winget ships with 10 and 11. */
	win32: string;
}

/** One verb that needs a program, and the lines that bring it. */
export interface Command {
	name: string;
	verb: string;
	/** Subject words that hint this command inside a refused command: "png", "mp4", "yaml". */
	words: readonly string[];
	install: InstallLines;
}

/**
 * The verbs no tool owns, and the install line that answers each.
 *
 * Six were considered for this list and left out on purpose, because a wrong line is worse than the
 * general answer: `fd` (Debian's `fd-find` installs `fdfind`, so the Linux line would name a binary
 * that is not there), `yq` (Debian's `apt` package is a different implementation from the one the
 * other two columns install), `pdftotext` and `qpdf` (no confident Windows id, and `read_doc` already
 * reads a PDF without either), `convert` (ImageMagick 6's name, gone in 7, and `convert.exe` on
 * Windows is the disk-conversion tool — a hint that could run the wrong program), and every language
 * runtime: a refusal must never suggest installing `python`.
 */
export const COMMANDS: readonly Command[] = [
	{
		name: "magick",
		verb: "an image",
		words: ["png", "jpeg", "jpg", "heic", "webp"],
		install: {
			darwin: "brew install imagemagick",
			linux: "apt install imagemagick",
			win32: "winget install ImageMagick.ImageMagick",
		},
	},
	{
		name: "ffmpeg",
		verb: "video or audio",
		words: ["mp4", "mov", "mkv", "mp3", "wav"],
		install: {
			darwin: "brew install ffmpeg",
			linux: "apt install ffmpeg",
			win32: "winget install Gyan.FFmpeg",
		},
	},
	{
		name: "jq",
		verb: "json or yaml",
		words: ["jq", "yq", "yaml", "json"],
		install: { darwin: "brew install jq", linux: "apt install jq", win32: "winget install jqlang.jq" },
	},
	{
		name: "pandoc",
		verb: "a format conversion",
		words: ["pandoc"],
		install: {
			darwin: "brew install pandoc",
			linux: "apt install pandoc",
			win32: "winget install JohnMacFarlane.Pandoc",
		},
	},
	{
		name: "7z",
		verb: "an archive",
		words: ["zip", "tar", "7z", "rar", "unzip"],
		install: { darwin: "brew install p7zip", linux: "apt install p7zip-full", win32: "winget install 7zip.7zip" },
	},
	{
		name: "tesseract",
		verb: "text out of an image",
		words: ["ocr", "tesseract"],
		install: {
			darwin: "brew install tesseract",
			linux: "apt install tesseract-ocr",
			win32: "winget install UB-Mannheim.TesseractOCR",
		},
	},
	{
		name: "rg",
		verb: "a search",
		words: ["rg", "ripgrep"],
		install: {
			darwin: "brew install ripgrep",
			linux: "apt install ripgrep",
			win32: "winget install BurntSushi.ripgrep.MSVC",
		},
	},
	{
		name: "gh",
		verb: "github: a pull request, a run, an issue",
		words: ["gh", "github", "pull request"],
		install: { darwin: "brew install gh", linux: "apt install gh", win32: "winget install GitHub.cli" },
	},
	{
		name: "sqlite3",
		verb: "a sqlite database",
		words: ["sqlite", "sqlite3"],
		install: {
			darwin: "brew install sqlite",
			linux: "apt install sqlite3",
			win32: "winget install SQLite.SQLite",
		},
	},
	{
		name: "gs",
		verb: "a postscript conversion",
		words: ["ghostscript", "postscript", "eps"],
		install: {
			darwin: "brew install ghostscript",
			linux: "apt install ghostscript",
			win32: "winget install ArtifexSoftware.GhostScript",
		},
	},
	{
		name: "shellcheck",
		verb: "a shell script checked",
		words: ["shellcheck"],
		install: {
			darwin: "brew install shellcheck",
			linux: "apt install shellcheck",
			win32: "winget install koalaman.shellcheck",
		},
	},
	{
		name: "dot",
		verb: "a graph",
		words: ["graphviz"],
		install: {
			darwin: "brew install graphviz",
			linux: "apt install graphviz",
			win32: "winget install Graphviz.Graphviz",
		},
	},
];

/**
 * One tool a refusal may name, and the phrase that says what it is for.
 *
 * A tool and a verb, never a keyword: nothing in a refused command chooses between these rows, which
 * is the difference from `#1611`'s dictionary. The command's family says that *some* read is owed,
 * and this table says which reads the session can do.
 */
export interface ReadTool {
	tool: string;
	/** What the tool is for, as it reads after the name: "`grep` to search the tree". */
	phrase: string;
}

/**
 * The tools a refusal may name for a program, in the order a reader wants them.
 *
 * Ordered rather than sorted: `read` first because it is always offered, then the three pi builtins a
 * search needs, and last an MCP server's tool that most sessions do not hold. `codegraph_explore` is
 * a literal rather than a name shared with a guard, because the pack neither ships nor registers it —
 * the same reason it can only be named when `pi.getAllTools()` lists it.
 */
export const READ_TOOLS: readonly ReadTool[] = [
	{ tool: READ_TOOL, phrase: "to look at a file" },
	{ tool: GREP_TOOL, phrase: "to search the tree" },
	{ tool: FIND_TOOL, phrase: "to find a path" },
	{ tool: LS_TOOL, phrase: "to list a directory" },
	{ tool: "codegraph_explore", phrase: "to trace a symbol" },
];

/** How many tools one refusal names: enough to be useful, short enough to stay one line. */
export const MAX_TOOL_HINTS = 3;

/**
 * The rows `available` holds, in table order, at most {@link MAX_TOOL_HINTS} of them.
 *
 * The one reader, and the reason a name in a refusal is true: a row the session does not offer
 * contributes nothing, so the sentence degrades to the family's own words instead of promising a
 * tool the model cannot call.
 */
export function readTools(available: readonly string[]): readonly ReadTool[] {
	const offered = new Set(available);
	return READ_TOOLS.filter((row) => offered.has(row.tool)).slice(0, MAX_TOOL_HINTS);
}

/** The escape the model is told about, and the command that offers it. */
export const ESCAPE_LINE =
	"escape   /capability snippets (allow a fragment this session) · /capability off (stop the gate)";

/** The six refused families in their shortest form, in the order `shape.ts` names them. */
export const REFUSED_LINE =
	"refused  programs in bash (-c · -e · heredoc · stdin · missing script) · writes (sed -i · tee · redirect) · curl|sh · unpinned npx · wrappers (env · sudo · sh -c · timeout · xargs · ssh) · whole-disk walks (find /)";

/**
 * The line that installs `command` on `platform`.
 *
 * An unlisted platform reads the Linux column rather than an empty string: a session on FreeBSD is
 * answered by a package manager it can substitute, and a hole here would print half a sentence.
 */
export function installLine(command: Command, platform: NodeJS.Platform): string {
	if (platform === "darwin") return command.install.darwin;
	if (platform === "win32") return command.install.win32;
	return command.install.linux;
}

/**
 * The contract a turn starts with: the rule, the forms this gate refuses, the programs worth
 * installing, and the door out.
 *
 * It names no tool. The harness prints its own tool block beside this one, from the tools the session
 * actually has, so the list here would be a second copy of the same fact — and the copy is the one
 * that can be wrong.
 */
export function contractText(): string {
	const installs = COMMANDS.map((command) => command.name);
	return [
		"Capabilities: use a tool before a shell command.",
		"",
		REFUSED_LINE,
		`missing  ask with \`question\`, naming the install: ${installs.join(" · ")}`,
		ESCAPE_LINE,
	].join("\n");
}

/**
 * The one line the capability block carries for this session's environment, by the state git answered.
 *
 * It states what a tool may assume before a gate deep in a workflow refuses: a non-git directory still
 * has `plan` and `todo`, an unborn repository needs a commit before a worktree or a landing, and a
 * repository names whether this tree is its main checkout or one of its worktrees.
 */
export function environmentLine(state: Pick<RepoState, "kind" | "inWorktree">): string {
	const what =
		state.kind === "no-git"
			? "no-git — git is not on PATH; install git and restart Pi (plan and todo still work)"
			: state.kind === "none"
				? "none — plan and todo still work; the round, worktree and git history are closed"
				: state.kind === "unborn"
					? "unborn — make a commit before worktree or landing"
					: state.inWorktree === true
						? "repository · worktree"
						: "repository · main checkout";
	return `env      ${what}`;
}

/** The program a refused command is *about*, by subject word, and the line that installs it. */
export function hintFor(command: string): Command | undefined {
	const text = command.toLowerCase();
	return COMMANDS.find((entry) => entry.words.some((word) => names(text, word)));
}

/** Whether a word appears in the text as a word: `pdf` matches `.pdf`, not `pdfium`. */
function names(text: string, word: string): boolean {
	return new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(text);
}
