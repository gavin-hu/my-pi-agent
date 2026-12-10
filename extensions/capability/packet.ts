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
 * Nothing here names a tool. The session's tools are the harness's to print, and a refusal that named
 * one it might not have would be worse than the family's own advice.
 *
 * Value-only: a fragment and a row in, a string out.
 */

import type { Command } from "./register.ts";
import { installLine } from "./register.ts";
import type { Family, Fragment } from "./shape.ts";

/** What the line says the call was, per family: the first fact a refusal owes. */
const OPENING: Record<Family, string> = {
	program: "is a program, not a command.",
	"in-place edit": "writes a file in place.",
	"pipe to shell": "runs whatever the network sends.",
	"unpinned runner": "runs a package that names no version.",
	unwrapped: "hides a program behind a wrapper.",
};

/** What to do instead, per family, when the register has no install line for the subject. */
const REPLACEMENT: Record<Family, string> = {
	program: "use the tool that owns the job — `read` to look, `edit` to change — and ask if there is none.",
	"in-place edit": "use `edit`, or `write` for a new file.",
	"pipe to shell": "use `web_fetch` to read the page, then `write` what you keep.",
	"unpinned runner": "install the package first (`bun install <name>@<version>`), then run it.",
	unwrapped: "run the command inside plainly, and it is judged the same.",
};

/** The last line: the door out, always the same two exits. */
const DOOR = "if none fits: ask with `question`, or `/capability snippets` to allow fragments this session.";

/** The three lines for one refused call, with the register's install line when it has one. */
export function refusal(fragment: Fragment, hint: Command | undefined, platform: NodeJS.Platform): string {
	const was = `\`${quoted(fragment.quote)}\` ${OPENING[fragment.family]}`;
	return [was, replacement(fragment, hint, platform), DOOR].join("\n");
}

/** The middle line: the register's install line first, then the family's own. */
function replacement(fragment: Fragment, hint: Command | undefined, platform: NodeJS.Platform): string {
	const family = fragment.family === "unwrapped" && fragment.inside !== undefined ? fragment.inside : fragment.family;
	if (hint !== undefined && family === "program") {
		return `\`${hint.name}\` does that: \`${installLine(hint, platform)}\` if it is missing.`;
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
