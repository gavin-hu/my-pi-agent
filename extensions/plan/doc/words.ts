/**
 * One section's words as a signature reads them (pure).
 *
 * The signature used to carry its own progress grammar — a checkbox regex, a `[DONE:n]`
 * regex and a paragraph soft-wrap join — beside the parser that already knew all three.
 * This is that reading done once, where the parser is: `planBlocks` says what a block is,
 * and this module says only what "the same words" means.
 *
 * The rules it holds, each one a fact about the plan's grammar rather than an exception:
 *
 * - **A checkbox is state, not words.** `planBlocks` reports a task box as `item.task` and
 *   strips it from `item.content`, so ticking an item leaves the words alone.
 * - **A `[DONE:n]` marker is the same state, written by a build that had no todo list.**
 *   It is stripped for the same reason, so a stored plan approved under that build keeps
 *   its signature.
 * - **A soft wrap is an editor.** A list item's continuation lines and a paragraph's lines
 *   are joined and their runs of whitespace collapsed; a re-wrap is free.
 * - **A blank line is an author's break.** Blocks are joined by one, so a paragraph break
 *   stays an edit.
 * - **A fence is verbatim.** Its lines are kept exactly, indentation included, because
 *   inside one a line break and an indent are meaning.
 * - **A heading is its level and its words.** Renaming or re-levelling one is an edit.
 *
 * Value-only: no host, no filesystem, no terminal.
 */

import { planBlocks, type PlanBlock } from "../blocks.ts";
import { normalizeHeadingText } from "./scan.ts";

/** A completion marker from the build that ticked steps in the text; state, not words. */
const DONE_MARKER = /\[DONE:\d+\]/gi;

/** Runs of whitespace as one space, trimmed: what a join across source lines reads as. */
function collapsed(text: string): string {
	return text.replace(DONE_MARKER, "").replace(/\s+/g, " ").trim();
}

/** One block's words, by the kind of block the parser named. */
function wordsOf(block: PlanBlock): string {
	if (block.kind === "code") return block.lines.join("\n");
	if (block.kind === "heading") {
		const hashes = "#".repeat(block.level ?? 1);
		return `${hashes} ${normalizeHeadingText(block.text ?? "")}`;
	}
	if (block.kind === "list") {
		const [first, ...rest] = block.lines;
		// The parser has already removed the marker and any task box from `content`; the
		// marker comes back so a renumbered or re-bulleted list is still an edit.
		const head = block.item === undefined ? (first ?? "") : `${block.item.marker} ${block.item.content}`;
		return collapsed([head, ...rest].join(" "));
	}
	// A paragraph, a quote, a table or a rule: its lines are one run of words.
	return collapsed(block.lines.join(" "));
}

/**
 * One section's words, as `sectionSignature` hashes them: the parser's blocks, each reduced
 * to the words its author wrote, joined by the blank line a person's paragraph break is.
 */
export function sectionWords(text: string): string {
	return planBlocks(text)
		.filter((block) => block.kind !== "blank")
		.map(wordsOf)
		.filter((words) => words !== "")
		.join("\n\n");
}
