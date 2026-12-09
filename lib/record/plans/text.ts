/**
 * A plan's words, with its machine half and its state left out (pure).
 *
 * Two entries need the same reading: `plan` signs a section by its words, and `board` hashes the
 * plan a contract was approved against. Neither may import the other, so the reading lives here
 * and both reach it.
 *
 * What is left out, each for a reason a signature depends on:
 *
 * - **The ledger and a schema-1 promise block** are the machine half: a revision bump or an
 *   approval stamp is not a change to what anybody read.
 * - **Stored feedback** (`> [!REVIEW]`) is a reviewer's margin note, not the author's words.
 * - **A checkbox and a `[DONE:n]` marker** are progress, and progress never un-approves a plan.
 * - **Soft wraps** are an editor: a paragraph's lines are joined, and a list item's continuation
 *   is folded into it, so only a paragraph break remains a break.
 *
 * A fence is kept verbatim, indentation included, because inside one a line break is meaning.
 *
 * Value-only apart from the one hash: no host, no filesystem, no terminal.
 */

import { createHash } from "node:crypto";
import { stripControlChars } from "../../base/text.ts";
import { type MarkdownBlock, scanBlocks, splitLines } from "../../base/markdown/scan.ts";

/** Spaces a tab expands to, so two editors' indentation is one text. */
const TAB_WIDTH = 4;
/** The state an older build wrote into a step's text. */
const DONE_MARKER = /\[DONE:\d+\]/gi;
/** The machine half at the end of a stored plan: the ledger's one HTML comment. */
const LEDGER = /\n*<!--[\s\S]*-->\s*$/;
/** A schema-1 plan's promise block: the front matter before the first section. */
const PROMISE_BLOCK = /^---\n[\s\S]*?\n---[ \t]*\n?/;
/** A stored feedback line's marker: a quote block carrying one is a reviewer's, not the author's. */
const FEEDBACK = /\[!REVIEW\b/;
/** Characters a plan's digest keeps: short enough for a card file, long enough to tell two plans apart. */
const DIGEST_LENGTH = 12;

/** One text, with control characters gone and tabs expanded; newlines are kept. */
function sanitized(content: string): string {
	return stripControlChars(content.replace(/\t/g, " ".repeat(TAB_WIDTH))).replace(/\r\n?/g, "\n");
}

/** One run of words: the done markers off, every run of whitespace one space, trimmed. */
function collapsed(text: string): string {
	return text.replace(DONE_MARKER, "").replace(/\s+/g, " ").trim();
}

/** A heading or an item's inline markup removed, the way a reader sees it. */
export function plainInline(text: string): string {
	return text
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/\*([^*]+)\*/g, "$1")
		.replace(/(?<![A-Za-z0-9_])_([^_]+)_(?![A-Za-z0-9_])/g, "$1")
		.replace(/`([^`]+)`/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
}

/** One block's words, by the kind the scanner named. */
function planBlockWords(block: MarkdownBlock): string {
	if (block.kind === "fence") return block.lines.join("\n");
	if (block.kind === "heading") return `${"#".repeat(block.level ?? 1)} ${plainInline(block.text ?? "")}`;
	if (block.kind === "list" && block.item !== undefined) {
		// The scanner has already taken the marker and any task box off `content`; the marker comes
		// back so a renumbered or re-bulleted list is still an edit, and the continuation lines are
		// joined so a re-wrap inside one is not.
		const [first, ...rest] = block.lines;
		const head = block.item === undefined ? (first ?? "") : `${block.item.marker} ${block.item.content}`;
		return collapsed([head, ...rest].join(" "));
	}
	return collapsed(block.lines.join(" "));
}

/**
 * A plan's words: the body a signature covers, with progress, feedback and the machine half out.
 *
 * Takes a whole stored plan or one section of it; both are read the same way, which is what lets
 * `plan` sign a section and `board` hash the file.
 */
export function planWords(content: string): string {
	const body = sanitized(content).replace(PROMISE_BLOCK, "").replace(LEDGER, "");
	return scanBlocks(splitLines(body))
		.filter((block) => block.kind !== "blank")
		.filter((block) => !block.lines.some((line) => FEEDBACK.test(line)))
		.map(planBlockWords)
		.filter((words) => words !== "")
		.join("\n\n");
}

/**
 * The digest a board approval records over a plan: {@link planWords}, hashed.
 *
 * The board keeps a string rather than the text, so the evidence a card carries is small and the
 * page never normalises a plan itself; `speaks()` compares the strings it is given.
 */
export function planTextDigest(content: string): string {
	return createHash("sha256").update(planWords(content)).digest("hex").slice(0, DIGEST_LENGTH);
}
