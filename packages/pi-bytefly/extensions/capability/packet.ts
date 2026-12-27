/**
 * What a refusal says: three lines, and each one is a different fact.
 *
 * A block that only says "no" teaches nothing, so the next turn retries with a different flag and the
 * gate becomes a coin toss. The three lines are the ones a reader needs, in the order a reader needs
 * them: what the call was, what to use instead, and how to leave the gate if the answer is wrong.
 *
 * The replacement is looked up in the register rather than written here, so a refusal names the
 * install line that actually brings the program the command was about, instead of guessing at one.
 * A hint only applies to a program, because "install `magick`" is not an answer to `sed -i`: the edit
 * is the problem there, not the subject.
 *
 * Nothing here names a tool the session does not offer. The session's tools are the harness's to
 * print, and a refusal that named one it might lack would be worse than the family's own advice.
 *
 * Value-only: a fragment and a row in, a string out.
 */

import { EDIT_TOOL, WEB_FETCH_TOOL, WRITE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { type Command, installLine, readTools } from "./register.ts";
import type { Family, Fragment } from "./shape.ts";

/** What the line says the call was, per family: the first fact a refusal owes. */
const OPENING: Record<Family, string> = {
	program: "is a program, not a command.",
	"in-place edit": "writes a file from the shell.",
	"pipe to shell": "runs whatever the network sends.",
	"unpinned runner": "runs a package that names no version.",
	unwrapped: "hides a command behind a wrapper.",
	"whole-disk walk": "walks every volume.",
};

/** What to do instead, per family, when the register has no install line for the subject. */
const REPLACEMENT: Record<Family, string> = {
	// The program family is composed from the tools the session offers — see `programLine` — so this
	// is only what it says when the session offers no read tool at all.
	program: "use the tool that owns the job — and ask if there is none.",
	"in-place edit": "use a file-edit tool, or ask with `question` if there is none.",
	"pipe to shell": "read the page with a web tool instead of a shell, and ask with `question` if there is none.",
	"unpinned runner": "install the package first (`bun install <name>@<version>`), then run it.",
	unwrapped: "run the command inside plainly, and it is judged the same.",
	"whole-disk walk": "name the directory that holds it, or bound the walk with `-maxdepth`/`-xdev`.",
};

/** The last line: the door out, both exits named. */
const DOOR =
	"if none fits: ask with `question`; `/capability snippets` allows fragments this session; `/capability off` stops the gate.";

/** The three lines for one refused call, with the register's install line when it has one. */
export function refusal(
	fragment: Fragment,
	hint: Command | undefined,
	platform: NodeJS.Platform,
	available: readonly string[],
): string {
	const was = `\`${quoted(fragment.quote)}\` ${OPENING[fragment.family]}`;
	return [was, replacement(fragment, hint, platform, available), DOOR].join("\n");
}

/** The middle line: the register's install line first, then the family's own. */
function replacement(
	fragment: Fragment,
	hint: Command | undefined,
	platform: NodeJS.Platform,
	available: readonly string[],
): string {
	const family = fragment.family === "unwrapped" && fragment.inside !== undefined ? fragment.inside : fragment.family;
	if (hint !== undefined && family === "program") {
		return `\`${hint.name}\` does that: \`${installLine(hint, platform)}\` if it is missing.`;
	}
	if (family === "program") return programLine(available);
	if (family === "in-place edit") return editLine(available);
	if (family === "pipe to shell") return pipeLine(available);
	return REPLACEMENT[family];
}

/** Whether this session offers a tool by name. */
function offers(available: readonly string[], name: string): boolean {
	return available.includes(name);
}

/** The edit advice, naming only the file tools the session offers. */
function editLine(available: readonly string[]): string {
	const edit = offers(available, EDIT_TOOL);
	const write = offers(available, WRITE_TOOL);
	if (edit && write) return "use `edit`, or `write` for a new file.";
	if (edit) return "use `edit`.";
	if (write) return "use `write`.";
	return REPLACEMENT["in-place edit"];
}

/** The pipe-to-shell advice, naming only the web reader and writer the session offers. */
function pipeLine(available: readonly string[]): string {
	const fetch = offers(available, WEB_FETCH_TOOL);
	const write = offers(available, WRITE_TOOL);
	if (fetch && write) return "use `web_fetch` to read the page, then `write` what you keep.";
	if (fetch) return "use `web_fetch` to read the page, then keep it with a file tool.";
	if (write) return "read the page with a web tool instead of a shell, then `write` what you keep.";
	return REPLACEMENT["pipe to shell"];
}

/**
 * What a program is told instead: the tools this session offers, and the door that is always there.
 *
 * Composed rather than stored, so a name is only ever printed for a tool the call could reach: the
 * rows come from `readTools`, which is the intersection of the register's verb table with
 * `pi.getAllTools()`. A session that offers none gets {@link REPLACEMENT}'s `program` sentence.
 */
function programLine(available: readonly string[]): string {
	const phrases = readTools(available).map((row) => `\`${row.tool}\` ${row.phrase}`);
	if (phrases.length === 0) return REPLACEMENT.program;
	return `use the tool that owns the job — ${phrases.join(", ")} — and ask if there is none.`;
}

/**
 * The construct as it can sit inside the refusal's own backticks: no backticks of its own, no line
 * break, and nothing longer than {@link Fragment.quote} already allows.
 */
function quoted(text: string): string {
	return text.replace(/`/g, "'").replace(/\s+/g, " ").trim();
}
