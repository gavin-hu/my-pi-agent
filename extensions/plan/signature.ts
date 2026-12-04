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
 * The normalizations are the parser's now, not a second grammar kept here: `doc/words.ts`
 * reads a section's blocks and keeps its words, so a checkbox is the parser's `task`, a
 * `[DONE:n]` marker is the same state, a paragraph's soft wraps are joined, and a code fence
 * is kept verbatim down to its indentation. A paragraph break and a fenced block's inner
 * whitespace therefore mean something, and a re-wrap does not.
 */

import { createHash } from "node:crypto";
import { stripFeedback } from "./feedback.ts";
import { type PlanSection, sectionKeys, scanDoc } from "./doc/scan.ts";
import { sectionWords } from "./doc/words.ts";
import { DIGEST_LENGTH } from "./ledger.ts";

/** One section's text as the signature reads it: its author's words, by the plan's own parser. */
export function signableText(section: PlanSection): string {
	return sectionWords(stripFeedback(section.text));
}

/** One section's digest: {@link DIGEST_LENGTH} hex characters of the text it signs. */
export function sectionSignature(section: PlanSection): string {
	return createHash("sha256").update(signableText(section)).digest("hex").slice(0, DIGEST_LENGTH);
}

/** The sections of a plan body, in document order. */
export function sectionsOf(body: string): PlanSection[] {
	return scanDoc(body).sections;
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
