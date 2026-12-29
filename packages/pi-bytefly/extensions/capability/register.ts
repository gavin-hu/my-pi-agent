/**
 * The capability register: the install lines a missing program and the turn contract name.
 *
 * A row's line is one *per package manager*, because the same sentence is read on three platforms and
 * naming Homebrew to a Windows session buys a second failure: `brew` is not installed either. Three
 * columns rather than a guess at the reader, and `installLine` is their only reader.
 *
 * Value-only: a string in, a string out, no Pi and no I/O.
 */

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
 * The contract a turn starts with: the effect rule, the programs worth installing, and the doors.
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
		"policy   risky effects ask first; ordinary workspace commands run plainly.",
		`missing  ask with \`question\`, naming the install: ${installs.join(" · ")}`,
		"escape   /capability profile [workspace|strict|off] · /capability explain <command>",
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
