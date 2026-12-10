/**
 * The capability register: what this session can do, in one table, and the lines the model reads.
 *
 * The register answers the question every session asks badly — "can I do this?" — and it has exactly
 * one reason to exist: *one* table feeds both halves of the gate. The contract a turn starts with is
 * printed from it (`contractText`), and the replacement a refusal names is looked up in it
 * (`hintFor`). Written twice they would drift, and a prompt promising `read_doc` while the refusal
 * named `pdftotext` is worse than neither.
 *
 * It is audited from the extensions that ship here rather than invented: every tool this pack
 * registers owns a verb, and {@link TOOLS} names it. The audit corrected the first draft of this
 * table — `read_doc` extracts in-process, so the document row carries no install line, because
 * `docs/extensions/file-read.md` says outright that there is no `pdftotext` to install.
 *
 * Two tables, and the difference is what the model is told when a call is refused: {@link TOOLS}
 * names a tool, so the verb is already covered and there is nothing to install; {@link COMMANDS}
 * names a program and the line that brings it, so a missing one is a question rather than a script.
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
 * Every tool this pack registers, plus the Pi builtins a session always has, by the verb it owns.
 *
 * A snapshot rather than a derivation, because a new tool entering here is a decision — the same way
 * `EGRESS_TOOLS` names the tools a read-only child may not have. A tool added to this pack joins this
 * list in the same commit; the suite fails with its name until it does.
 */
export const TOOLS: readonly Tool[] = [
	{ name: "read", verb: "look at a file", words: [] },
	{ name: "edit", verb: "change a file", words: ["rewrite", "replace", "rename"] },
	{ name: "write", verb: "create a file", words: [] },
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

/** Tools with no tool row, and why: the runner itself, and the shell this gate does not judge. */
export const EXEMPT: Readonly<Record<string, string>> = {
	bash: "the runner the gate judges; a row would say the shell covers the shell",
	powershell: "a second shell, deliberately outside the first version's grammar",
};

/** The escape the model is told about, and the command that offers it. */
export const ESCAPE_LINE =
	"escape   /capability snippets (allow a fragment this session) · /capability off (stop the gate)";

/** The five refused families in their shortest form, in the order `shape.ts` names them. */
export const REFUSED_LINE = "refused  a program in bash: -c · -e · heredoc · sed -i · curl|sh · npx without a version";

/** How wide the names wrap, and the indent under a label: a transcript reads without folding. */
const WRAP = 88;
const INDENT = "         ";

/**
 * The contract a turn starts with, built from the two tables so it cannot promise a tool the gate
 * would not name, or an install line the page does not have.
 */
export function contractText(): string {
	const tools = TOOLS.map((tool) => tool.name);
	const installs = COMMANDS.map((command) => command.name);
	return [
		"Capabilities: use a tool before a shell command.",
		"",
		`tools    ${wrapList(tools)}`,
		REFUSED_LINE,
		`missing  ask with \`question\`, naming the install: ${installs.join(" · ")}`,
		ESCAPE_LINE,
	].join("\n");
}

/** The row a refused command is *about*, by subject word, with a tool preferred over a command. */
export function hintFor(command: string): Tool | Command | undefined {
	const text = command.toLowerCase();
	const inTools = TOOLS.find((tool) => tool.words.some((word) => names(text, word)));
	if (inTools !== undefined) return inTools;
	return COMMANDS.find((entry) => entry.words.some((word) => names(text, word)));
}

/** Names with no row and no written reason, so a tool cannot enter the pack unclassified. */
export function unclaimed(names: readonly string[]): string[] {
	const claimed = new Set([...TOOLS.map((tool) => tool.name), ...Object.keys(EXEMPT)]);
	return names.filter((name) => !claimed.has(name));
}

/** Whether a word appears in the text as a word: `pdf` matches `.pdf`, not `pdfium`. */
function names(text: string, word: string): boolean {
	return new RegExp(`(^|[^a-z0-9])${word}($|[^a-z0-9])`).test(text);
}

/** Names across lines, each line after the first indented under the label it follows. */
function wrapList(names: readonly string[]): string {
	const lines: string[] = [];
	let line = "";
	for (const name of names) {
		const next = line === "" ? name : `${line} · ${name}`;
		if (next.length > WRAP - INDENT.length && line !== "") {
			lines.push(line);
			line = name;
			continue;
		}
		line = next;
	}
	if (line !== "") lines.push(line);
	return lines.map((entry, index) => (index === 0 ? entry : `${INDENT}${entry}`)).join("\n");
}
