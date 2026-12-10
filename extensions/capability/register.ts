/**
 * The capability register: what a refused call is told, and the lines the model reads.
 *
 * The gate answers one question, at the one moment it is asked — a call was just refused, so what
 * now? — and the answer is three lines (`packet.ts`): the construct, the better one, and the door
 * out. One lookup feeds the middle line: the program the command was about, when this pack knows one,
 * with the line that installs it (`png` → `magick`, `brew install imagemagick`).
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

/** One verb that needs a program, and the line that brings it. */
export interface Command {
	name: string;
	verb: string;
	/** Subject words that hint this command inside a refused command: "png", "mp4", "yaml". */
	words: readonly string[];
	/** The install line, as the page states it: Homebrew, on macOS. */
	install: string;
}

/** The verbs no tool owns, and the install line that answers each. */
export const COMMANDS: readonly Command[] = [
	{
		name: "magick",
		verb: "an image",
		words: ["png", "jpeg", "jpg", "heic", "webp", "resize"],
		install: "brew install imagemagick",
	},
	{
		name: "ffmpeg",
		verb: "video or audio",
		words: ["mp4", "mov", "mkv", "mp3", "wav", "transcode"],
		install: "brew install ffmpeg",
	},
	{ name: "jq", verb: "json or yaml", words: ["jq", "yq", "yaml", "json"], install: "brew install jq" },
	{ name: "pandoc", verb: "a format conversion", words: ["pandoc", "convert"], install: "brew install pandoc" },
	{ name: "7z", verb: "an archive", words: ["zip", "tar", "7z", "rar", "unzip"], install: "brew install p7zip" },
	{ name: "tesseract", verb: "text out of an image", words: ["ocr", "tesseract"], install: "brew install tesseract" },
];

/** The escape the model is told about, and the command that offers it. */
export const ESCAPE_LINE =
	"escape   /capability snippets (allow a fragment this session) · /capability off (stop the gate)";

/** The five refused families in their shortest form, in the order `shape.ts` names them. */
export const REFUSED_LINE = "refused  a program in bash: -c · -e · heredoc · sed -i · curl|sh · npx without a version";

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
