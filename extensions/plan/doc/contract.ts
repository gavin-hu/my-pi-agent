/**
 * The plan's contract, written once: the sections a plan owes, and what a missing one costs.
 *
 * Four surfaces teach it — the always-on tool description, the per-turn planning prompt, the
 * refusal `write` hands back, and the review's gap row above the document — and each reads these
 * rows instead of spelling a copy. A section added, renamed or retired is one line.
 *
 * Expected rather than required for the last four, because a `lib/` change has no surface and no
 * risk worth a paragraph, and a boilerplate section in every plan teaches a reviewer to skip the
 * one that matters.
 *
 * The table sits inside `doc/` rather than in a leaf of its own: the parser's modules are already
 * in the entry's static graph, so naming this table from the entry costs no module against
 * `test/dependencies.test.ts`'s budget — and the table is what the parser's sections are for.
 *
 * Value-only: the caller brings the body.
 */

import { hasSection } from "./scan.ts";
import type { PlanDocument, PlanPromise } from "./projections.ts";

/** One section a plan owes, and what a missing one earns from each reader. */
export interface SectionRule {
	/** The heading a plan writes, without its hashes: `## Outcome`. */
	title: string;
	/** Whether `write` refuses a plan without it. */
	required: boolean;
	/** What the section is for, in the words the refusal a missing one names. Absent: expected. */
	refusal: string;
	/** Why a review wants it, in the words its gap row uses. Absent: required. */
	gap?: string;
	/** What the section does, in the words a surface that describes it uses: the goal, the todo list. */
	note?: string;
}

export const SECTION_RULES: readonly SectionRule[] = [
	{
		title: "Outcome",
		required: true,
		refusal: "one paragraph: what lands, and what deliberately does not",
		note: "the claim; it becomes the session goal",
	},
	{ title: "Context", required: true, refusal: "why now, what exists, and the constraint that shapes the answer" },
	{
		title: "Approach",
		required: true,
		refusal: "the steps, one outcome per top-level item",
		note: "one outcome per top-level item; these become the todo list",
	},
	{
		title: "Verification",
		required: true,
		refusal: "the claims that show it is done, each `— run: `command`` or `— judged`",
		note: "a claim each, ending `— run: <command>` or `— judged`",
	},
	{ title: "Not doing", required: true, refusal: "what this deliberately leaves out" },
	{ title: "Design", required: false, refusal: "", gap: "the shape is only visible in the steps" },
	{ title: "Visual", required: false, refusal: "", gap: 'no capture, diagram, or "no visible surface" line' },
	{ title: "Risks", required: false, refusal: "", gap: "what could go wrong is not stated" },
	{ title: "Considered", required: false, refusal: "", gap: "what this beat is not stated" },
];

/** Sections a review cannot be held without: `write` refuses a plan missing one. */
export const REQUIRED_SECTIONS: readonly string[] = SECTION_RULES.filter((rule) => rule.required).map(
	(rule) => rule.title,
);

/** Sections a review expects and names as gaps when they are missing. */
export const EXPECTED_SECTIONS: readonly string[] = SECTION_RULES.filter((rule) => !rule.required).map(
	(rule) => rule.title,
);

/** One section's row, by title. */
export function sectionRule(title: string): SectionRule | undefined {
	return SECTION_RULES.find((rule) => rule.title === title);
}

/** Every required section as its heading, with what it does when it has a note: `` `## Outcome` (the claim; …) ``. */
function owedSections(): string {
	return SECTION_RULES.filter((rule) => rule.required)
		.map((rule) => (rule.note === undefined ? `\`## ${rule.title}\`` : `\`## ${rule.title}\` (${rule.note})`))
		.join(", ");
}

/** The expected sections as a list of headings: `` `## Design`, `## Visual` ``. */
function expectedSections(): string {
	return EXPECTED_SECTIONS.map((title) => `\`## ${title}\``).join(", ");
}

/** The planning prompt's lines: the contract a planner is held to, in the order it needs it. */
export function contractBullets(): string[] {
	return [
		"- The plan is a document, and its promise is its sections: pass `title` and `content`, never `outcome`, `checks`, `not_doing` or `alternatives` — each is refused and names the section to write instead.",
		`- \`content\` owes ${owedSections()}.`,
		`- ${expectedSections()} are expected: the review names their absence as a gap, and a section with nothing to say is left out.`,
	];
}

/** The same contract as one sentence, for the always-on tool description. */
export function contractSentence(): string {
	return (
		"`write` saves the plan as markdown over a ledger. Five sections are required, each refused by name when missing: " +
		`${owedSections()}. ` +
		`${expectedSections()} are expected: the review names their absence as a gap. ` +
		"The promise is the document, so `outcome`, `checks`, `not_doing` and `alternatives` are refused — write the section."
	);
}

/** The required and expected sections a plan body does not hold. */
export interface SectionGaps {
	/** Titles `write` refuses a plan without. */
	required: string[];
	/** Titles a review names as gaps. */
	expected: string[];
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

/**
 * The gaps a schema-2 plan leaves, as rows the review draws above the document.
 *
 * A gap is a fact about the file as it reads now, derived on every draw: a hand-added `## Risks`
 * clears its row with no tool write. A missing *required* section cannot reach a review — the write
 * refuses it — so it is drawn here only for a file edited outside the tool, and says so.
 *
 * Schema 1 has no sections to be missing, and its promise is the block the bands already draw, so
 * this answers nothing for it.
 */
export function gapBands(document: PlanDocument): BandLine[] {
	const gaps = sectionGaps(document.body);
	return [
		...gaps.required.map((title) => ({ kind: "gap" as const, text: `\`## ${title}\` is required and missing` })),
		...gaps.expected.map((title) => ({
			kind: "gap" as const,
			text: `no \`## ${title}\`: ${sectionRule(title)?.gap ?? "not stated"}`,
		})),
	];
}

/** A rendered band line: the text, and what kind of prompt it came from. */
export interface BandLine {
	kind: "outcome" | "check" | "run" | "exclusion" | "alternative" | "over" | "because" | "gap";
	text: string;
	/** The 0-based item, for the kinds that have one. */
	index?: number;
}

/**
 * The bands a review shows for a promise: one line per item, in the order a person judges them.
 *
 * The promise is the document's, derived from its sections, so these are the rows a field note
 * anchors to — the vocabulary a comment names its row by.
 *
 * A command is its own row under the claim it would prove, and an alternative is three rows — the
 * choice, the approach it was chosen over, and the reason — so a reader meets each as its own fact
 * rather than as one line a surface has to clip.
 */
export function bands(promise: PlanPromise): BandLine[] {
	const lines: BandLine[] = [{ kind: "outcome", text: promise.outcome }];
	promise.checks.forEach((check, index) => {
		lines.push({ kind: "check", text: check.claim, index });
		if (check.run !== undefined) lines.push({ kind: "run", text: check.run, index });
	});
	for (const item of promise.not_doing) lines.push({ kind: "exclusion", text: item });
	promise.alternatives.forEach((alternative, index) => {
		lines.push({ kind: "alternative", text: alternative.chose, index });
		// The rejected approach and its reason are rows of their own: one concatenated string put
		// the `because` past the end of whatever column a surface had left.
		if (alternative.over !== undefined) lines.push({ kind: "over", text: alternative.over, index });
		lines.push({ kind: "because", text: alternative.because, index });
	});
	return lines;
}
