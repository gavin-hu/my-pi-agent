/**
 * The bootstrap: a promise derived from a plan written before the block existed.
 *
 * `write` puts a promise block on a heading-shaped plan while the old readers still
 * read the headings, and this is where that promise comes from — `## Goal` for the
 * outcome, one check per verification line, and each `Rejected:` bullet as an
 * alternative. It is the only module that reads a plan's *meaning* out of headings,
 * and it leaves when the fallback does: once every writer emits a block, nothing
 * calls it.
 */

import { extractSections, FENCE, HEADING, normalizeHeadingText } from "./sections.ts";
import type { PlanAlternative, PlanCheck, PlanPromise } from "./record.ts";

/** A section's body without its heading line, as trimmed lines. */
function sectionLines(text: string): string[] {
	return text.split("\n").slice(1);
}

/** The first paragraph of a section, joined and stripped of a leading list marker. */
function firstParagraph(text: string): string {
	const paragraph: string[] = [];
	for (const line of sectionLines(text)) {
		if (line.trim() === "") {
			if (paragraph.length > 0) break;
			continue;
		}
		paragraph.push(line.trim());
	}
	return normalizeHeadingText(paragraph.join(" ").replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, ""));
}

/** A derived promise, with the heading shape read as few ways as an old plan needs. */
export function derivePromises(markdown: string): PlanPromise {
	const sections = extractSections(markdown);
	const section = (title: string): string | undefined =>
		sections.find((entry) => entry.level > 0 && normalizeHeadingText(entry.title).toLowerCase() === title)?.text;
	const title = sections.find((entry) => entry.level === 1)?.text.split("\n")[0].replace(/^#\s+/, "").trim() ?? "";

	const goal = section("goal");
	const outcome = goal === undefined ? normalizeHeadingText(title) : firstParagraph(goal);

	const checks: PlanCheck[] = [];
	const verification = section("verification");
	if (verification !== undefined) {
		let fence: string | undefined;
		for (const line of sectionLines(verification)) {
			const fenceMatch = line.match(FENCE);
			if (fenceMatch) {
				if (fence === undefined) fence = fenceMatch[1][0];
				else if (fence === fenceMatch[1][0]) fence = undefined;
				continue;
			}
			const text = normalizeHeadingText(line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ""));
			if (text === "" || HEADING.test(line)) continue;
			// Inside the fence is a command the person can run; outside it is a claim they judge.
			checks.push(fence === undefined ? { claim: text } : { claim: text, run: text });
		}
	}

	const alternatives: PlanAlternative[] = [];
	const approach = section("approach");
	if (approach !== undefined) {
		for (const line of sectionLines(approach)) {
			const match = line.match(/^\s*[-*+]\s+rejected:?\s*(.+)$/i);
			if (match === null) continue;
			const text = normalizeHeadingText(match[1]);
			const because = text.match(/^(.*?),?\s+because\s+(.+)$/i);
			if (because === null) alternatives.push({ chose: text, because: "rejected" });
			else alternatives.push({ chose: because[1], because: because[2] });
		}
	}

	return {
		outcome: outcome === "" ? "A change this plan describes" : outcome,
		checks: checks.length === 0 ? [{ claim: "the plan's steps are done as written" }] : checks,
		not_doing: [],
		alternatives,
	};
}
