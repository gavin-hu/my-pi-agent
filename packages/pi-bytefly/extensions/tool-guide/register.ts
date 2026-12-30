/**
 * The tool-guide register: the install lines a missing program names and the advisory brief.
 *
 * A row's line is one *per package manager*, because the same sentence is read on three platforms and
 * naming Homebrew to a Windows session buys a second failure: `brew` is not installed either. Three
 * columns rather than a guess at the reader, and `installLine` is their only reader.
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

/** One program that needs an install, and the lines that bring it. */
export interface Command {
	/** The binary matched exactly against a missing-program word. */
	name: string;
	install: InstallLines;
}

/**
 * The programs no tool owns, and the install line that answers each.
 *
 * A row is matched by its exact binary name; a subject word is never a program name, so `zip`,
 * `tar` and `unzip` do not inherit `p7zip`'s line and `yq` does not inherit jq's.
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
		install: {
			darwin: "brew install imagemagick",
			linux: "apt install imagemagick",
			win32: "winget install ImageMagick.ImageMagick",
		},
	},
	{
		name: "ffmpeg",
		install: {
			darwin: "brew install ffmpeg",
			linux: "apt install ffmpeg",
			win32: "winget install Gyan.FFmpeg",
		},
	},
	{
		name: "jq",
		install: { darwin: "brew install jq", linux: "apt install jq", win32: "winget install jqlang.jq" },
	},
	{
		name: "pandoc",
		install: {
			darwin: "brew install pandoc",
			linux: "apt install pandoc",
			win32: "winget install JohnMacFarlane.Pandoc",
		},
	},
	{
		name: "7z",
		install: { darwin: "brew install p7zip", linux: "apt install p7zip-full", win32: "winget install 7zip.7zip" },
	},
	{
		name: "tesseract",
		install: {
			darwin: "brew install tesseract",
			linux: "apt install tesseract-ocr",
			win32: "winget install UB-Mannheim.TesseractOCR",
		},
	},
	{
		name: "rg",
		install: {
			darwin: "brew install ripgrep",
			linux: "apt install ripgrep",
			win32: "winget install BurntSushi.ripgrep.MSVC",
		},
	},
	{
		name: "gh",
		install: { darwin: "brew install gh", linux: "apt install gh", win32: "winget install GitHub.cli" },
	},
	{
		name: "sqlite3",
		install: {
			darwin: "brew install sqlite",
			linux: "apt install sqlite3",
			win32: "winget install SQLite.SQLite",
		},
	},
	{
		name: "gs",
		install: {
			darwin: "brew install ghostscript",
			linux: "apt install ghostscript",
			win32: "winget install ArtifexSoftware.GhostScript",
		},
	},
	{
		name: "shellcheck",
		install: {
			darwin: "brew install shellcheck",
			linux: "apt install shellcheck",
			win32: "winget install koalaman.shellcheck",
		},
	},
	{
		name: "dot",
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
 * The advisory row a session carries for a program missing from PATH: ask for the install rather
 * than reimplement the command in a script. It names every program the register answers and no tool,
 * because the harness prints the session's own tool block beside it.
 */
export function missingLine(): string {
	const installs = COMMANDS.map((command) => command.name);
	return `missing  ask with \`question\`, naming the install: ${installs.join(" · ")}`;
}
