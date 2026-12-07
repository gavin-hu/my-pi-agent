/**
 * The plan's contract: the sections a plan owes, what a missing one costs, and what each owes.
 *
 * Four surfaces teach it — the always-on tool description, the per-turn planning prompt, the refusal
 * `write` hands back, and the review's gap row above the document — and each reads these rows instead
 * of spelling a copy. A section added, renamed or retired is one line.
 *
 * Two tables, one question each. `SECTION_RULES` here answers *which* sections a plan holds, and what
 * a missing one earns; `SHAPE_RULES` in `./shape.ts` answers *what each body owes*, and holds every
 * fault a body can have. Presence can be read from the headings alone, which is why it stays beside
 * the order and the legacy spellings; the shape needs the parser, so it lives beside the marks and
 * the projections. `shape.test.ts` holds the two to the same titles in the same order.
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
import { hasSection, lineAttributeOf, scanDoc, sectionText } from "./scan.ts";
import {
	KIND_KEYS,
	type PlanKind,
	type Readings,
	readingsOf,
	SHAPE_RULES,
	type ShapeReader,
	shapeProblems,
} from "./shape.ts";

export type { MarkedFile } from "./files.ts";
export { declaredFiles, filesDeviation, LANDING_FILES_ARGV } from "./files.ts";
export {
	hasDrawing,
	KIND_KEYS,
	MEDIA,
	mediumOf,
	missingMedium,
	type PlanKind,
	type Readings,
	readingsOf,
	SHAPE_RULES,
	type ShapeReader,
	type ShapeRule,
	shapeProblems,
	type Surface,
	surfaceProblem,
} from "./shape.ts";

/** One section a plan owes, and what a missing one earns from the reviewer. */
export interface SectionRule {
	/** The heading a plan writes, without its hashes: `## Outcome`. */
	title: string;
	/** What the section is for, in the words the refusal a missing one names. */
	refusal: string;
	/**
	 * Another spelling a plan this build did not write may hold, read as this section.
	 *
	 * One rename is enough to need it: the step list was `## Approach` before `## Steps`, and the
	 * stored plans that say so are signed, with their approvals keyed by the old heading. A legacy
	 * spelling is read and never written — `write` names the title.
	 */
	legacy?: readonly string[];
}

/**
 * The sections a plan owes, in the order a reviewer settles them.
 *
 * Eight, all required, and none merely "expected": a heading a review only hopes for is a prompt
 * a writer skips and a gap the reader then works through, which is the boilerplate this table
 * exists to refuse. The order is the reviewer's, not the writer's — the claim, the constraint,
 * the boundary, the delta, the risks, the proof, the steps, the tree — and it is fixed, so the
 * same reader meets the same one twice. What each section's body owes is `SHAPE_RULES`' row for it.
 */
export const SECTION_RULES: readonly SectionRule[] = [
	{
		title: "Outcome",
		refusal: "one paragraph: what lands, and what this deliberately does not",
	},
	{ title: "Context", refusal: "why now, what exists, and what else was on the table" },
	{ title: "Not doing", refusal: "what this deliberately leaves out" },
	{
		title: "Changes",
		refusal:
			"one `###` per surface the change has, each naming its files (`— files: ~ a.ts · + b.ts`) and stating its medium in a line of its own, or `— list: why bullets carry it`",
	},
	{ title: "Risks", refusal: "how it could go wrong and what would show it, or `— none: why`" },
	{
		title: "Verification",
		refusal: "the claims that show it is done, each `— run: `command`` or `— judged`",
	},
	{
		title: "Steps",
		legacy: ["Approach"],
		refusal: "the steps, one outcome per top-level item",
	},
	{
		title: "File changes",
		refusal: "a marked line per file — `+` added, `~` changed, `−` removed — then the path",
	},
];

/** Sections a review cannot be held without: `write` refuses a plan missing one. */
export const REQUIRED_SECTIONS: readonly string[] = SECTION_RULES.map((rule) => rule.title);

/** One section's row, by title. */
export function sectionRule(title: string): SectionRule | undefined {
	return SECTION_RULES.find((rule) => rule.title === title);
}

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
	{ name: "outcome", section: "## Outcome" },
	{ name: "checks", section: "## Verification" },
	{ name: "not_doing", section: "## Not doing" },
	{ name: "alternatives", section: "## Context" },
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
		...SHAPE_RULES.map((rule) => `- \`## ${rule.section}\` — ${rule.teaches}`),
	];
}

/**
 * The same contract as one sentence, for the always-on tool description.
 *
 * Two jobs, and no third: the eight titles a body is made of, and the grammar a writer gets wrong —
 * the marks a surface is declared with, and the file line a hand-written section takes. The grammar's
 * own wording is the shape rows'; this names the three marks and leaves the teaching to them, because
 * a description that reprinted eight rows would cost every request a second copy of the prompt.
 */
export function contractSentence(): string {
	return (
		"`write` saves the plan as markdown over a ledger. A plan owes these sections, in this order, refused by name when missing: " +
		`${SECTION_RULES.map((rule) => `\`## ${rule.title}\``).join(", ")}. ` +
		"Under `## Changes` each `###` names its files (`— files:`) and how it is shown: `— medium:` over a `text` fence, `— list: why`, or `— none: why`; `## File changes` is composed from those marks — hand-written, a line is `- ~ path`. " +
		"The promise is the document, so `outcome`, `checks`, `not_doing` and `alternatives` are refused — write the section."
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
	return { required: SECTION_RULES.filter((rule) => !holdsSection(body, rule)).map((rule) => rule.title) };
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
 * The kind a plan declares, and the line that declared it.
 *
 * The first non-blank line of `## Verification` — the section that already holds proof — so a fix
 * or a refactor costs no heading at all: a key, a pair of readings, and the checks below it. A
 * plan whose first line is a claim declares nothing, which is the default every stored plan has.
 */
export function kindOf(body: string): { kind: PlanKind; readings: Readings } | undefined {
	const first = (sectionText(body, "Verification") ?? "")
		.split("\n")
		.map((line) => line.trim())
		.find((line) => line !== "");
	if (first === undefined) return undefined;
	const attribute = lineAttributeOf(first);
	if (attribute === undefined) return undefined;
	const kind = KIND_KEYS.find((key) => key === attribute.key);
	if (kind === undefined) return undefined;
	const readings = readingsOf(attribute.value);
	return readings === undefined ? undefined : { kind, readings };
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
	problems.push(...shapeProblems(body, reader));
	return problems;
}

/**
 * The order a plan reads in, when a body breaks it.
 *
 * Only the sections the body holds are compared, so a plan missing one earns the missing-section
 * refusal instead of a second complaint about order. The order is the reviewer's, and it is fixed,
 * which is what lets a reader who has read one plan read the next one the same way.
 */
function requiredTitleOf(heading: string): string | undefined {
	const wanted = heading.toLowerCase();
	return SECTION_RULES.find(
		(rule) =>
			rule.title.toLowerCase() === wanted || (rule.legacy ?? []).some((title) => title.toLowerCase() === wanted),
	)?.title;
}

function orderProblem(body: string): string | undefined {
	const present = scanDoc(body)
		.headings.filter((heading) => heading.level === 2)
		.map((heading) => ({
			title: requiredTitleOf(heading.title),
			line: heading.line,
		}))
		.filter((entry): entry is { title: string; line: number } => entry.title !== undefined);

	for (let at = 1; at < present.length; at += 1) {
		const earlier = present[at - 1];
		const here = present[at];
		if (earlier === undefined || here === undefined) continue;
		if (REQUIRED_SECTIONS.indexOf(here.title) >= REQUIRED_SECTIONS.indexOf(earlier.title)) continue;
		return `\`## ${here.title}\` comes after \`## ${earlier.title}\`: a plan reads ${REQUIRED_SECTIONS.map((title) => `## ${title}`).join(", ")}`;
	}
	return undefined;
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
		...sectionProblems(document.body).map((text) => ({ kind: "gap" as const, text })),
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
