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
 * the tool block itself, before every turn, from the tools it actually registered, so a list kept
 * here can only drift — and it did: it named five tools a session did not have. A dictionary of
 * subject words did no better: "use `read_doc` for that" is a promise about a reader the session may
 * not have, and it is wrong in exactly the case it is read in. What is left is the one fact this
 * pack owns — what it cannot ship, and the line that installs it.
 *
 * Value-only: a string in, a string out, no Pi and no I/O.
 */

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
		words: ["png", "jpeg", "jpg", "heic", "webp", "resize"],
		install: {
			darwin: "brew install imagemagick",
			linux: "apt install imagemagick",
			win32: "winget install ImageMagick.ImageMagick",
		},
	},
	{
		name: "ffmpeg",
		verb: "video or audio",
		words: ["mp4", "mov", "mkv", "mp3", "wav", "transcode"],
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
		words: ["pandoc", "convert"],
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
		words: ["rg", "ripgrep", "search"],
		install: {
			darwin: "brew install ripgrep",
			linux: "apt install ripgrep",
			win32: "winget install BurntSushi.ripgrep.MSVC",
		},
	},
	{
		name: "gh",
		verb: "github: a pull request, a run, an issue",
		words: ["gh", "github", "pull request", "issue"],
		install: { darwin: "brew install gh", linux: "apt install gh", win32: "winget install GitHub.cli" },
	},
	{
		name: "sqlite3",
		verb: "a sqlite database",
		words: ["sqlite", "sqlite3", "database"],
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
		words: ["shellcheck", "lint"],
		install: {
			darwin: "brew install shellcheck",
			linux: "apt install shellcheck",
			win32: "winget install koalaman.shellcheck",
		},
	},
	{
		name: "dot",
		verb: "a graph",
		words: ["graphviz", "diagram"],
		install: {
			darwin: "brew install graphviz",
			linux: "apt install graphviz",
			win32: "winget install Graphviz.Graphviz",
		},
	},
];

/** The escape the model is told about, and the command that offers it. */
export const ESCAPE_LINE =
	"escape   /capability snippets (allow a fragment this session) · /capability off (stop the gate)";

/** The five refused families in their shortest form, in the order `shape.ts` names them. */
export const REFUSED_LINE = "refused  a program in bash: -c · -e · heredoc · sed -i · curl|sh · npx without a version";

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

/** The program a refused command is *about*, by subject word, and the line that installs it. */
export function hintFor(command: string): Command | undefined {
	const text = command.toLowerCase();
	return COMMANDS.find((entry) => entry.words.some((word) => names(text, word)));
}

/** Whether a word appears in the text as a word: `pdf` matches `.pdf`, not `pdfium`. */
function names(text: string, word: string): boolean {
	return new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(text);
}
