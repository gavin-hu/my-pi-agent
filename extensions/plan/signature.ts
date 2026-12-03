/**
 * What a signature covers, section by section (pure).
 *
 * An approval used to be one hash over four promise fields, which left the body unsigned: a
 * refinement could rewrite every step and the file still read as approved. Signing each section
 * instead makes "this is not the plan I approved" a diff with names attached — and forces one
 * decision, stated here because everything else follows from it: **the signature covers the
 * author's words, never the progress.** A ticked box, a `[DONE:n]` marker and a reviewer's
 * annotation are excluded, so executing a plan cannot un-approve it; a re-wrapped paragraph is
 * excluded, so editing a plan in a different editor cannot either.
 *
 * The three normalizations are the whole grammar of "unchanged": checkbox state comes off, a
 * paragraph's soft wraps are joined (so a line break inside one is free), and a code fence is kept
 * verbatim down to its indentation (so a line break inside one is not). A paragraph break and a
 * fenced block's inner whitespace therefore mean something, and a re-wrap does not.
 */

import { createHash } from "node:crypto";
import { stripFeedback } from "./feedback.ts";
import { extractSections, FENCE, type PlanSection, sectionKeys } from "./headings.ts";
import { DIGEST_LENGTH } from "./ledger.ts";

/** Sections a review cannot be held without: `write` refuses a plan missing one. */
export const REQUIRED_SECTIONS = ["Outcome", "Context", "Approach", "Verification", "Not doing"] as const;

/**
 * Sections a review expects and names as gaps when they are missing.
 *
 * Expected rather than required, because a `lib/` change has no surface and no risk worth a
 * paragraph, and a boilerplate section in every plan teaches a reviewer to skip the one that
 * matters.
 */
export const EXPECTED_SECTIONS = ["Design", "Visual", "Risks", "Considered"] as const;

/** A step's completion marker, written by a build that ticked steps in the text. */
const DONE_MARKER = /\[DONE:\d+\]/gi;
/** A list item's checkbox: the marker, and the space after it, are the state and not the words. */
const CHECKBOX = /^(\s*(?:\d+[.)]|[-*+])\s+)\[[ xX]\]\s?/;
/** A line that is only whitespace: where one paragraph ends and the next begins. */
const BLANK = /^\s*$/;

/** One section's text as the signature reads it. */
export function signableText(section: PlanSection): string {
	const blocks: string[] = [];
	let paragraph: string[] = [];
	let fence: string | undefined;

	const flush = (): void => {
		if (paragraph.length === 0) return;
		blocks.push(paragraph.join(" ").replace(/\s+/g, " ").trim());
		paragraph = [];
	};

	for (const raw of stripFeedback(section.text).split("\n")) {
		const line = raw.replace(/\s+$/, "");
		const fenceMatch = line.match(FENCE);
		if (fenceMatch !== null) {
			// A fence's lines are signed verbatim: indentation inside one is meaning, and a
			// re-indent there is an edit even when every word is the same.
			if (fence === undefined || fenceMatch[1][0] === fence) {
				flush();
				fence = fence === undefined ? fenceMatch[1][0] : undefined;
				blocks.push(line);
				continue;
			}
		}
		if (fence !== undefined) {
			blocks.push(line);
			continue;
		}
		if (BLANK.test(line)) {
			flush();
			continue;
		}
		paragraph.push(line.replace(CHECKBOX, "$1").replace(DONE_MARKER, ""));
	}
	flush();
	return blocks.filter((block) => block !== "").join("\n\n");
}

/** One section's digest: {@link DIGEST_LENGTH} hex characters of the text it signs. */
export function sectionSignature(section: PlanSection): string {
	return createHash("sha256").update(signableText(section)).digest("hex").slice(0, DIGEST_LENGTH);
}

/** The sections of a plan body, in document order. */
export function sectionsOf(body: string): PlanSection[] {
	return extractSections(body);
}

/**
 * One digest per section, keyed the way an approval and a comparison both name a section:
 * the heading's normalized text and which occurrence of it this is.
 */
export function signatureMap(body: string): Record<string, string> {
	const sections = sectionsOf(body);
	const keys = sectionKeys(sections);
	const map: Record<string, string> = {};
	sections.forEach((section, at) => {
		const key = keys[at];
		if (key !== undefined) map[key] = sectionSignature(section);
	});
	return map;
}

/** What changed between two signature maps. Keys, because a caller words them. */
export interface SignatureDiff {
	/** Sections the current plan holds and the approved one did not. */
	added: string[];
	/** Sections the approved plan held and the current one does not. */
	removed: string[];
	/** Sections both hold, whose words moved. */
	changed: string[];
}

/** The sections that differ, by name, between what was approved and what the file holds now. */
export function compareSignatures(
	approved: Readonly<Record<string, string>>,
	current: Readonly<Record<string, string>>,
): SignatureDiff {
	const added = Object.keys(current).filter((key) => !(key in approved));
	const removed = Object.keys(approved).filter((key) => !(key in current));
	const changed = Object.keys(current).filter((key) => key in approved && approved[key] !== current[key]);
	return { added, removed, changed };
}

/** Whether two maps say the same thing about every section. */
export function signaturesAgree(
	approved: Readonly<Record<string, string>>,
	current: Readonly<Record<string, string>>,
): boolean {
	const diff = compareSignatures(approved, current);
	return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
}

/** A section key as a person reads it: its heading, numbered when the plan repeats one. */
export function sectionLabel(key: string): string {
	const at = key.indexOf("\u0000");
	const occurrence = Number(key.slice(0, at === -1 ? 0 : at));
	const title = at === -1 ? key : key.slice(at + 1);
	return occurrence === 0 ? title : `${title} (${occurrence + 1})`;
}

/** The required and expected sections a plan body does not hold. */
export interface SectionGaps {
	/** Titles `write` refuses a plan without. */
	required: string[];
	/** Titles a review names as gaps. */
	expected: string[];
}

/** Whether a body holds a section whose heading reads as `title`, case and emphasis ignored. */
export function hasSection(body: string, title: string): boolean {
	const wanted = title.toLowerCase().replace(/\s+/g, " ");
	return sectionsOf(body).some((section) => section.title.toLowerCase().replace(/\s+/g, " ") === wanted);
}

/**
 * The gaps a review names, derived from the sections the body holds.
 *
 * Derived, never stored: a gap is a fact about the file as it reads now, so a hand-added
 * `## Risks` clears it with no tool write, and a section renamed is a gap again.
 */
export function sectionGaps(body: string): SectionGaps {
	return {
		required: REQUIRED_SECTIONS.filter((title) => !hasSection(body, title)),
		expected: EXPECTED_SECTIONS.filter((title) => !hasSection(body, title)),
	};
}
