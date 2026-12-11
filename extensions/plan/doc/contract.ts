/**
 * The plan's contract: the sections a plan owes, in what order, and what a missing one costs.
 *
 * Four surfaces teach it — the always-on tool description, the per-turn planning prompt, the refusal
 * `write` hands back, and the review's gap row above the document — and each reads these rows instead
 * of spelling a copy.
 *
 * The rows themselves live in `./sections.ts`, which is the only place a section exists: its `id` is
 * what a reader asks for and its `title` is what a plan writes. This module answers the questions a
 * body asks of them — which section a heading is, which are missing, and whether they read in the
 * order a reviewer settles them — against `SHAPE_RULES` in `./shape.ts`, which answers *what each
 * body owes* and holds every fault a body can have. Presence can be read from the headings alone,
 * which is why it lives with the order and the legacy spellings; the shape needs the parser, so it
 * lives beside the marks and the projections. `shape.test.ts` holds the two tables to the same ids.
 *
 * All eight are required and none is merely "expected": a heading a review only hopes for is a prompt
 * a writer skips and a gap the reader then works through. Where a section may honestly say nothing,
 * its own rule says so — `— none: why` — which is a statement a reviewer can read, not an absence
 * they have to interpret.
 *
 * The tables sit inside `doc/` rather than in a leaf of their own: the parser's modules are already
 * in the entry's static graph, so naming them from the entry costs no module against
 * `test/dependencies.test.ts`'s budget — and they are what the parser's sections are for.
 *
 * Value-only: the caller brings the body.
 */

import type { PlanDocument, PlanPromise } from "./projections.ts";
import { hasSection, scanDoc } from "./scan.ts";
import { PLAN_SECTIONS, sectionOrderText, sectionRank, sectionRule, sectionTitle } from "./sections.ts";
import type { SectionRule } from "./sections.ts";
import { faultText, shapeFaults, SHAPE_RULES, type ShapeFault, type ShapeReader, shapeProblems } from "./shape.ts";

export { kindOf } from "./done.ts";
export type { MarkedFile } from "./files.ts";
export { declaredFiles, filesDeviation, LANDING_FILES_ARGV } from "./files.ts";
export {
	PLAN_SECTIONS,
	REQUIRED_SECTIONS,
	sectionById,
	sectionIdOf,
	sectionOrderText,
	sectionRank,
	sectionRule,
	sectionTitles,
	sectionTitle,
	type SectionId,
	type SectionRule,
} from "./sections.ts";
export {
	KIND_KEYS,
	type PlanKind,
	type Readings,
	readingsOf,
	SHAPE_RULES,
	type ShapeReader,
	type ShapeRule,
	shapeProblems,
} from "./shape.ts";
/**
 * The same rows as `SECTION_RULES`, under the name the renderers and the ledger used first.
 *
 * One table, two names: a rename of every import would be churn with no answer in it, and this line
 * says so rather than leaving two lists to drift.
 */
export const SECTION_RULES = PLAN_SECTIONS;

/**
 * A promise field schema 1 published, and the section a plan spells it in now.
 *
 * `write` takes the document, so a promise field is a stray the tool refuses by name — and the
 * section is the retry, one call away. `alternatives` names `## Context` rather than the retired
 * `## Considered`: this is the sentence a writer acts on, so it never points at a heading this
 * build reads but refuses to teach.
 */
export interface MovedField {
	name: string;
	section: string;
}

export const MOVED_FIELDS: readonly MovedField[] = [
	{ name: "outcome", section: `## ${sectionTitle("outcome")}` },
	{ name: "checks", section: `## ${sectionTitle("verification")}` },
	{ name: "not_doing", section: `## ${sectionTitle("outcome")}` },
	{ name: "alternatives", section: `## ${sectionTitle("context")}` },
];

/**
 * The refusal a schema-1 promise field earns, naming the one section that holds it now.
 *
 * A message that listed every heading would name nothing to do next, so this one names the field's
 * own section and no other.
 */
export function movedFieldRefusal(fields: readonly string[]): string | undefined {
	const moved = MOVED_FIELDS.find((field) => fields.includes(field.name));
	if (moved === undefined) return undefined;
	return `\`${moved.name}\` is \`${moved.section}\` now: a plan's promise is its sections, so write it in \`content\` and pass no promise field.`;
}

/**
 * The planning prompt's lines: the contract a planner is held to, in the order it needs it.
 *
 * The sections' own lines are `SHAPE_RULES`' `teaches`, one per row, so the prompt and the table
 * cannot say two different things about the same section — the drift that made this prompt name
 * titles and nothing a writer could type.
 */
export function contractBullets(): string[] {
	return [
		"- The plan is a document, and its promise is its sections: pass `title` and `content`, never `outcome`, `checks`, `not_doing` or `alternatives` — each is refused and names the section to write instead.",
		"- `content` owes, in this order, refused by name when missing:",
		...SHAPE_RULES.map((rule) => `- \`## ${sectionTitle(rule.id)}\` — ${rule.teaches}`),
	];
}

/**
 * The same contract as one sentence, for the always-on tool description.
 *
 * Two jobs, and no third: the eight titles a body is made of, and the grammar a writer gets wrong —
 * the marks a surface is declared with, the kind line a `## Done` opens with, and the file line a
 * hand-written section takes. The grammar's own wording is the shape rows'; this names
 * the marks and the pair and leaves the teaching to them, because a description that reprinted eight
 * rows would cost every request a second copy of the prompt. The kind line is here rather than only
 * on the row because its arrow is a token a writer cannot infer from the key's name: a row that
 * taught the shape only from the refusal cost a round trip every time (#1584).
 */
export function contractSentence(): string {
	return (
		"`write` saves the plan as markdown over a ledger. A plan owes these sections, in this order: " +
		`\`${sectionOrderText()}\`. ` +
		"`## Done` is `— keeps: now → after`, then a `- [ ]` claim each, `— run:` or `— judged`. " +
		"Files are `— files:` marks, and `## Files` is composed from them — hand-written, `- ~ path`. Each `## Steps` item ends `— gate: <command | judged>`, each `## Risks` bullet `— guard:`. " +
		"The promise is the document: `outcome`, `checks`, `not_doing`, `alternatives` are refused — write the section."
	);
}

/** The required sections a plan body does not hold. */
export interface SectionGaps {
	/** Titles `write` refuses a plan without. */
	required: string[];
}

/**
 * The gaps a review names, derived from the sections the body holds.
 *
 * Derived, never stored: a gap is a fact about the file as it reads now, so a hand-added
 * `## Risks` clears it with no tool write, and a section renamed is a gap again.
 */
export function sectionGaps(body: string): SectionGaps {
	return {
		required: SECTION_RULES.filter(
			(rule) => rule.optional !== true && rule.composed !== true && !holdsSection(body, rule),
		).map((rule) => rule.title),
	};
}

/**
 * Every fault a body earns, the missing sections included, as records.
 *
 * A section nobody wrote and a line the grammar refuses are one answer to a writer — the section, its
 * line when it has one, and what to write — so the two arrive as `ShapeFault`s and `faultText` is the
 * one sentence spelling. A composed section is never a gap: `## Files` is written from the surfaces'
 * marks, so a plan that names its files on the surfaces has answered it.
 */
export function sectionFaults(body: string, reader: ShapeReader = "review"): ShapeFault[] {
	const missing = sectionGaps(body).required.flatMap((title) => {
		const rule = sectionRule(title);
		return rule === undefined ? [] : [{ section: rule.id, words: rule.refusal }];
	});
	return [...missing, ...shapeFaults(body, reader)];
}

/**
 * Whether a body holds a section, in the spelling this build writes or one a stored plan kept.
 *
 * The one rule both readers of the table ask: a gap is a section nobody wrote, and an order is a
 * sequence of the sections that are there — so a plan whose step list still says `## Approach` is
 * neither missing a section nor out of order, while the words a writer is given name `## Steps`.
 */
function holdsSection(body: string, rule: SectionRule): boolean {
	return hasSection(body, rule.title) || (rule.legacy ?? []).some((title) => hasSection(body, title));
}

/**
 * What a body says that its own shape cannot carry, section by section, in the order a reader meets
 * it: the order a plan reads in, then every fault `SHAPE_RULES` finds.
 *
 * The order comes first because it is a fact about the document rather than any one section, and the
 * claim comes first among the rows because what every other section is read against is the claim —
 * and what the session goal is set from.
 *
 * Every fault, not the first: `write` put one refusal per fault in front of a writer four times, and
 * the list both this and the composer already compute is what the review draws. A caller that wants
 * one sentence per fault gets one; a caller that wants the cost appends it.
 */
export function sectionProblems(body: string, reader: ShapeReader = "review"): string[] {
	const problems: string[] = [];
	const order = orderProblem(body);
	if (order !== undefined) problems.push(order);
	problems.push(...sectionFaults(body, reader).map(faultText));
	return problems;
}

/**
 * The order a plan reads in, when a body breaks it.
 *
 * Only the sections the body holds are compared, so a plan missing one earns the missing-section
 * refusal instead of a second complaint about order. The order is the reviewer's, and it is fixed,
 * which is what lets a reader who has read one plan read the next one the same way.
 *
 * A heading ranks by `sectionRank`, which reads every row of the table: an index into the required
 * filter is not a place, because the optional row is not in that list and would answer `-1` — the
 * order the table states would then be the order the writer refuses (#1572). The fault names the
 * heading it found and the one it must precede, then the whole order, from `sectionOrderText()`:
 * the same string the tool description prints, so the two cannot teach two plans.
 */
function orderProblem(body: string): string | undefined {
	const present = scanDoc(body)
		.headings.filter((heading) => heading.level === 2)
		.map((heading) => ({ rank: sectionRank(heading.title), title: sectionRule(heading.title)?.title }))
		.filter((entry): entry is { rank: number; title: string } => entry.rank !== undefined && entry.title !== undefined);

	for (let at = 1; at < present.length; at += 1) {
		const earlier = present[at - 1];
		const here = present[at];
		if (earlier === undefined || here === undefined) continue;
		if (here.rank >= earlier.rank) continue;
		return `\`## ${here.title}\` is out of place: found after \`## ${earlier.title}\`, expected before it — a plan reads \`${sectionOrderText()}\``;
	}
	return undefined;
}

/**
 * The rows the review draws above the body: the plan's own delta, then every gap it leaves.
 *
 * A gap is a fact about the file as it reads now, derived on every draw: a hand-added `## Risks`
 * clears its row with no tool write. The delta is the same kind of fact — the opener's pair — and it
 * belongs here because it is the one row a reader compares before reading any claim.
 *
 * Schema 1 has no sections to be missing and no opener to read, so this answers its gaps only.
 */
export function bandRows(document: PlanDocument): BandLine[] {
	// The gaps are `sectionProblems`' own rows now: a missing section arrives as its table sentence and a
	// shape fault as the line's, so a reader meets one row per fault rather than two for a missing one.
	return [
		...declaredBand(document.promise),
		...sectionProblems(document.body).map((text) => ({ kind: "gap" as const, text })),
	];
}

/**
 * The row a plan's opener draws, or none for a plan that declares nothing.
 *
 * One function for the two readers that need it — the band above the body, and the promise rows a
 * page may draw — so the pair is worded once. The key is part of the text because the row has no
 * column of labels: a reader must see whether the plan keeps something or reproduces it.
 */
export function declaredBand(promise: PlanPromise): BandLine[] {
	const declared = promise.kind;
	if (declared === undefined) return [];
	return [{ kind: "readings", text: `${declared.key}: ${declared.readings.before} → ${declared.readings.after}` }];
}

/** A rendered band line: the text, and what kind of prompt it came from. */
export interface BandLine {
	kind: "outcome" | "readings" | "check" | "run" | "exclusion" | "alternative" | "over" | "because" | "gap";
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
	const lines: BandLine[] = [{ kind: "outcome", text: promise.outcome }, ...declaredBand(promise)];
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
