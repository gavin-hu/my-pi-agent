/**
 * The capability register: what a refused call is told, and the lines the model reads.
 *
 * The gate answers one question, at the one moment it is asked — a call was just refused, so what
 * now? — and the answer is three lines (`packet.ts`): the construct, the better one, and the door
 * out. The better one is looked up here, by the subject the command was about: the tool that owns
 * that job (`pdf` → `read_doc`), or the program that would, with the line that brings it (`png` →
 * `magick`, `brew install imagemagick`).
 *
 * It holds no inventory of the session's tools. The harness prints that list itself, before every
 * turn, from the tools it actually registered, so a copy kept here can only drift — and it did: it
 * named five tools a session did not have. A copy that can be wrong is worse than no copy, because
 * a refusal can then name a tool that cannot be called. What is left is a dictionary. It is read
 * only after a call has been refused, it answers with one sentence, and it is never printed.
 *
 * Value-only: a string in, a string out, no Pi and no I/O.
 */

/** One verb a tool owns. A refused command carrying a `word` is answered with the tool. */
export interface Tool {
	name: string;
	verb: string;
	/** Subject words that hint this tool inside a refused command: "pdf", "diff", "commit". */
	words: readonly string[];
}

/** One verb that needs a program, and the line that brings it. */
export interface Command {
	name: string;
	verb: string;
	/** Subject words that hint this command inside a refused command: "png", "mp4", "yaml". */
	words: readonly string[];
	/** The install line, as the page states it: Homebrew, on macOS. */
	install: string;
}

/**
 * The tools a refusal can answer with, by the subject words that point at each.
 *
 * Not an inventory: nothing here claims the session has the tool, and a row gone stale costs one
 * sentence rather than a wrong answer about what a session can do. That is why it is un-exported and
 * why `contractText` never reads it. The two rows a roster could only print — `read` and `write`,
 * which own no subject word — went with the roster.
 */
const TOOL_HINTS: readonly Tool[] = [
	{ name: "edit", verb: "change a file", words: ["rewrite", "replace", "rename"] },
	{ name: "grep", verb: "find text", words: ["grep", "rg"] },
	{ name: "find", verb: "find files", words: ["glob", "filename"] },
	{ name: "ls", verb: "list a directory", words: ["directory"] },
	{ name: "read_doc", verb: "read a document", words: ["pdf", "docx", "xlsx", "odt", "rtf", "spreadsheet"] },
	{ name: "open_path", verb: "open a file in its app", words: ["reveal", "finder"] },
	{ name: "code_review", verb: "review a diff", words: ["diff", "patch", "review"] },
	{ name: "git", verb: "a repository verb", words: ["commit", "branch", "rebase", "merge"] },
	{ name: "worktree", verb: "an isolated checkout", words: ["worktree"] },
	{ name: "job", verb: "a long command", words: ["server", "background"] },
	{ name: "watch", verb: "tail output", words: ["tail", "watch"] },
	{ name: "web_search", verb: "search the web", words: ["search", "google", "lookup"] },
	{ name: "web_fetch", verb: "fetch a page", words: ["url", "http", "https", "website"] },
	{ name: "question", verb: "ask the person", words: ["ask", "confirm", "choose"] },
	{ name: "subagent", verb: "delegate", words: ["delegate", "parallel"] },
	{ name: "plan", verb: "plan a task", words: ["plan"] },
	{ name: "todo", verb: "track steps", words: ["todo", "checklist"] },
	{ name: "goal", verb: "keep an objective", words: ["objective"] },
	{ name: "board", verb: "the board", words: ["board", "backlog"] },
	{ name: "card", verb: "one card", words: ["ticket", "card"] },
	{ name: "session", verb: "peers and mail", words: ["peer", "mail"] },
	{ name: "memory", verb: "durable notes", words: ["remember", "memory"] },
	{ name: "send_wechat", verb: "message the owner", words: ["wechat"] },
];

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

/** The row a refused command is *about*, by subject word, with a tool preferred over a command. */
export function hintFor(command: string): Tool | Command | undefined {
	const text = command.toLowerCase();
	const inTools = TOOL_HINTS.find((tool) => tool.words.some((word) => names(text, word)));
	if (inTools !== undefined) return inTools;
	return COMMANDS.find((entry) => entry.words.some((word) => names(text, word)));
}

/** Whether a word appears in the text as a word: `pdf` matches `.pdf`, not `pdfium`. */
function names(text: string, word: string): boolean {
	return new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(text);
}
