/**
 * What a refusal says: three lines, and each one is a different fact.
 *
 * A block that only says "no" teaches nothing, so the next turn retries with a different flag and the
 * gate becomes a coin toss. The three lines are the ones a reader needs, in the order a reader needs
 * them: what the call was, what to use instead, and how to leave the gate if the answer is wrong.
 *
 * The replacement is looked up in the register rather than written here, so a refusal names what the
 * pack actually ships — the tool that owns the subject (`pdf` → `read_doc`) or the install line that
 * brings the program — instead of a sentence invented per family. A hint only applies to a program,
 * because "use `magick`" is not an answer to `sed -i`: the edit is the problem there, not the subject.
 *
 * Value-only: a fragment and a row in, a string out.
 */

import type { Command, Tool } from "./register.ts";
import type { Family, Fragment } from "./shape.ts";

/** What the line says the call was, per family: the first fact a refusal owes. */
const OPENING: Record<Family, string> = {
	program: "is a program, not a command.",
	"in-place edit": "writes a file in place.",
	"pipe to shell": "runs whatever the network sends.",
	"unpinned runner": "runs a package that names no version.",
	unwrapped: "hides a program behind a wrapper.",
};

/** What to do instead, per family, when the register has no better answer than the family does. */
const REPLACEMENT: Record<Family, string> = {
	program: "use `read` to look at a file, `edit` to change one, `grep` to search.",
	"in-place edit": "use `edit`, or `write` for a new file.",
	"pipe to shell": "use `web_fetch` to read the page, then `write` what you keep.",
	"unpinned runner": "install the package first (`bun install <name>@<version>`), then run it.",
	unwrapped: "run the command inside plainly, and it is judged the same.",
};

/** The last line: the door out, always the same two exits. */
const DOOR = "if none fits: ask with `question`, or `/capability snippets` to allow fragments this session.";

/** The three lines for one refused call, with the register's answer when it has one. */
export function refusal(fragment: Fragment, hint?: Tool | Command): string {
	const was = `\`${quoted(fragment.quote)}\` ${OPENING[fragment.family]}`;
	return [was, replacement(fragment, hint), DOOR].join("\n");
}

/** The middle line: the register's answer first, then the family's own. */
function replacement(fragment: Fragment, hint?: Tool | Command): string {
	const family = fragment.family === "unwrapped" && fragment.inside !== undefined ? fragment.inside : fragment.family;
	if (hint !== undefined && family === "program") {
		if ("install" in hint) return `\`${hint.name}\` does that: \`${hint.install}\` if it is missing.`;
		return `use \`${hint.name}\` for that.`;
	}
	return REPLACEMENT[family];
}

/**
 * The construct as it can sit inside the refusal's own backticks: no backticks of its own, no line
 * break, and nothing longer than {@link Fragment.quote} already allows.
 */
function quoted(text: string): string {
	return text.replace(/`/g, "'").replace(/\s+/g, " ").trim();
}
