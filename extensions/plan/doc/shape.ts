/**
 * The shape a plan body owes: one row per section, each teaching its rule and reporting every fault.
 *
 * `contract.ts` answers *which* sections a plan has — presence, order, the refusal a missing one
 * earns. This module answers *what each body owes*, and it is asked by two surfaces that must not
 * disagree: the refusal `write` hands back, and the review's gap row above a hand-edited file. The
 * refusals that used to live as four scattered predicates (`statesHow`, `hasStructure`,
 * `isFileLine`, `missingMedium`) are rows now, because a rule with a message and no row is grammar
 * a writer reaches only after a write.
 *
 * One predicate per surface, not two halves of one rule: a `— medium:` needs a drawing under it, a
 * `— list:` needs the items its reason promises, and `— none:` needs the reason itself. Read
 * separately, `— list:` was accepted by the declaration check and then refused by the structure
 * check — the accepted grammar was not the required one.
 *
 * Value-only: the caller brings the body. A row's `check` answers sentence fragments with no
 * trailing full stop, because every caller ends the sentence its own way — `write` appends what the
 * refusal cost, the review draws the fragment as one gap row.
 */

import { clipText } from "../../../lib/base/text.ts";
import { isFileLine, isMarkerOnly, markedFiles, writtenFiles } from "./files.ts";
import { extractChecks, extractPlanSteps } from "./projections.ts";
import { FENCE, itemsOf, lineAttributeOf, type ItemAttribute, sectionText } from "./scan.ts";
import { type SectionId, sectionTitle } from "./sections.ts";

/** Which reader asks the rows: `write`'s refusal, or the review's gap row above the document. */
export type ShapeReader = "review" | "write";

/** One section's shape: what a writer is told it owes, and every fault the body earns. */
export interface ShapeRule {
	/** The section the row is about, by the identity every other reader asks for. */
	id: SectionId;
	/** The one line a teaching surface prints: what this section's body owes, in the writer's words. */
	teaches: string;
	/**
	 * Every fault this section's body has, each naming the thing to fix.
	 *
	 * A row with no check is a shape nothing can be wrong about — `## Context` is prose, and any
	 * prose is a context. The reader is passed because two rules are the write path's alone: a plan
	 * written before a rule must not be corrected by a review that rule postdates.
	 */
	check?(body: string, reader: ShapeReader): string[];
}

/** The keys a `## Verification` first line may open with, and what each declares. */
export const KIND_KEYS = ["keeps", "reproduces"] as const;

/** The work a plan declares, or undefined for a plan that declares nothing — a feature. */
export type PlanKind = (typeof KIND_KEYS)[number];

/** A claimed reading and the reading it must become: the pair a reviewer compares. */
export interface Readings {
	/** What the command or the case shows now. */
	before: string;
	/** What it must show once the plan has landed. */
	after: string;
}

/**
 * The two readings a kind line carries, split on the arrow a person types.
 *
 * `→` is the frame's, and `->` is what a keyboard produces when the habit wins; both are read, and
 * a side that is blank is not a reading. This is the whole of what is checked in a kind line's
 * value: whether the reading is honest is the reviewer's question, never a parser's.
 */
export function readingsOf(value: string | undefined): Readings | undefined {
	if (value === undefined) return undefined;
	const at = value.search(/→|->/);
	if (at < 0) return undefined;
	const before = value.slice(0, at).trim();
	const after = value
		.slice(at)
		.replace(/^(→|->)/, "")
		.trim();
	return before === "" || after === "" ? undefined : { before, after };
}

/**
 * Whether a text holds something a reviewer can compare: a list, a fenced block, a capture, or the
 * one line that says there is nothing to compare.
 *
 * Two sections owe it — the contracts and the risks — because both are a list of facts a person
 * judges one by one, and a paragraph standing in for the list is the shape both refuse. A `— none:`
 * line is structure too: a declared absence is a sentence a reviewer reads, where silence is one
 * they have to interpret.
 */
function holdsStructure(text: string): boolean {
	if (itemsOf(text).length > 0) return true;
	return text.split("\n").some((line) => {
		if (FENCE.test(line)) return true;
		if (/^\s*!\[/.test(line)) return true;
		return lineAttributeOf(line)?.key === "none";
	});
}

/**
 * Whether a section holds a table row outside a fence: a `|` at the start of a line.
 *
 * The renderers draw a GFM table, and none of this mode's readers sees one — every projection is
 * `itemsOf(section)` — so a table is the one shape that looks right and reads as nothing. A fenced
 * `|` is a sketch and stays free.
 */
function holdsTableRow(text: string): boolean {
	let fenced = false;
	for (const line of text.split("\n")) {
		if (FENCE.test(line)) {
			fenced = !fenced;
			continue;
		}
		if (!fenced && line.trim().startsWith("|")) return true;
	}
	return false;
}

/** The first non-blank line of a section, trimmed, or undefined when the section is not there. */
function firstLineOf(body: string, title: string): string | undefined {
	return (sectionText(body, title) ?? "")
		.split("\n")
		.map((line) => line.trim())
		.find((line) => line !== "");
}

/**
 * The claim `## Outcome` owes, and the one section with no `— none` escape.
 *
 * A plan may not honestly claim nothing, and `planObjective` would fall back to the H1, setting the
 * session goal from the plan's title (`tools/approve.ts:147`). A section that is not there earns the
 * missing-section refusal instead, and a claim that merely mentions the word is a claim: only a line
 * that is the escape alone counts.
 */
function outcomeProblems(body: string): string[] {
	if (sectionText(body, sectionTitle("outcome")) === undefined) return [];
	const claim = firstLineOf(body, sectionTitle("outcome"));
	const escape = claim === undefined ? undefined : lineAttributeOf(claim);
	if (claim === undefined || (escape?.key === "none" && escape.text === "")) {
		return [
			`\`## ${sectionTitle("outcome")}\` is empty: one paragraph — what lands, and what this deliberately does not`,
		];
	}
	return [];
}

/**
 * `## Data & Interface Contracts`: the boundary this change settles, as bullets, or the line that says
 * nothing at it moves.
 *
 * No further grammar: a contract is prose a reviewer judges, and the only fault a parser can find is a
 * paragraph that reads as a contract and holds nothing to compare. A table is refused for the same
 * reason every projection is a list — no reader sees a row.
 */
function contractsProblems(body: string): string[] {
	const contracts = sectionText(body, sectionTitle("contracts"));
	if (contracts === undefined) return [];
	if (!holdsStructure(contracts)) {
		return [
			`\`## ${sectionTitle("contracts")}\` settles nothing: a bullet each, or \`— none: why\` nothing at the boundary moves`,
		];
	}
	return tableProblem(body, sectionTitle("contracts"));
}

/** `## Risks` is a risk or the line that says there is none, and never a paragraph saying nothing. */
function risksProblems(body: string): string[] {
	const risks = sectionText(body, sectionTitle("risks"));
	return risks !== undefined && !holdsStructure(risks)
		? [`\`## ${sectionTitle("risks")}\` states no risk: a bullet each, or \`— none: why\``]
		: [];
}

/**
 * The refusal a kind line earns when it names one reading: the specimen to copy, the value this body
 * carried, and — for `keeps` alone — the reading a plan that moves nothing writes twice.
 *
 * The specimen is the row's grammar printed back at the writer, because a refusal that named the
 * arrow and never a line sent every writer to read it twice (#1584). The value is clipped so a
 * paragraph pasted after the colon stays one line.
 */
function kindRefusal(declared: ItemAttribute): string {
	const said = declared.value === undefined ? "" : `; this line reads \`${clipText(declared.value, 60)}\``;
	const same = declared.key === "keeps" ? ", and a plan that changes nothing writes the same reading twice" : "";
	return `\`— ${declared.key}:\` names both readings, \`— ${declared.key}: <what it shows now> → <what it must show after>\`${said}${same}`;
}

/**
 * The two things `## Verification` can owe: a kind line that names both readings, and — on the write
 * path — at least one claim to prove.
 *
 * A key with no pair is the one refusal the first line earns: the readings are what a reviewer
 * compares, and an empty side is a comparison against nothing. The claim count moved here from the
 * composer because it is this section's shape, and a review has nothing to say about a stored plan's
 * count while `write` does.
 */
function verificationProblems(body: string, reader: ShapeReader): string[] {
	const problems: string[] = [];
	const first = firstLineOf(body, sectionTitle("verification"));
	const declared = first === undefined ? undefined : lineAttributeOf(first);
	if (declared !== undefined && (KIND_KEYS as readonly string[]).includes(declared.key)) {
		if (readingsOf(declared.value) === undefined) problems.push(kindRefusal(declared));
	}
	if (reader === "write" && extractChecks(body).length === 0) {
		problems.push(
			`\`## ${sectionTitle("verification")}\` holds no claim: each top-level item is a claim, ending \`— run: \`command\`\` or \`— judged\``,
		);
	}
	return [...problems, ...tableProblem(body, sectionTitle("verification"))];
}

/** `## Steps` owes a step on the write path, and no table on either: a stored plan's list is the writer's. */
function stepsProblems(body: string, reader: ShapeReader): string[] {
	const problems = tableProblem(body, sectionTitle("steps"));
	if (reader === "write" && extractPlanSteps(body).length === 0) {
		problems.push(
			`\`## ${sectionTitle("steps")}\` holds no step: one outcome per top-level item, nested bullets for detail`,
		);
	}
	return problems;
}

/** The three sections a reader parses as items must hold bullets, because no projection reads a row. */
function tableProblem(body: string, title: string): string[] {
	const section = sectionText(body, title);
	if (section === undefined || !holdsTableRow(section)) return [];
	return [
		`\`## ${title}\` holds a table: the readers read bullets, not rows — write one bullet per line, or a row once the projection lands`,
	];
}

/**
 * `## File changes`: a marked line per file, and no second list disagreeing with the marks.
 *
 * The section is composed from the surfaces' `— files:` marks, and a hand-written one is read too —
 * a refine or a hand edit keeps its own words, so the comparison below is the only place the two
 * spellings meet. Silent when only one of them says anything, which is the ordinary case.
 */
function fileChangesProblems(body: string): string[] {
	const problems: string[] = [];
	const files = sectionText(body, sectionTitle("files"));
	const items = files === undefined ? [] : itemsOf(files);
	for (const item of items) {
		if (isFileLine(item)) continue;
		problems.push(
			isMarkerOnly(item)
				? `\`## ${sectionTitle("files")}\` line \`—\` names no file: the path follows the marker, \`- ~ src/a.ts\` or with the path backticked`
				: `\`## ${sectionTitle("files")}\` has a line with no marker and path: \`- ~ src/a.ts\` — \`+\` added, \`~\` changed, \`−\` removed, then the path`,
		);
	}
	if (files !== undefined && items.length === 0 && !holdsStructure(files)) {
		problems.push(`\`## ${sectionTitle("files")}\` names no file: a marked line each, or \`— none: why\``);
	}
	problems.push(...tableProblem(body, sectionTitle("files")));

	const written = writtenFiles(body);
	const marked = markedFiles(body);
	if (written.length > 0 && marked.length > 0) {
		const onlyWritten = written.filter((path) => !marked.some((file) => file.path === path));
		const onlyMarked = marked.filter((file) => !written.includes(file.path));
		if (onlyWritten.length > 0 || onlyMarked.length > 0) {
			problems.push(
				`\`## ${sectionTitle("files")}\` and the surfaces' \`— files:\` marks disagree: ${[
					...(onlyWritten.length === 0 ? [] : [`only the section: ${onlyWritten.join(", ")}`]),
					...(onlyMarked.length === 0 ? [] : [`only the marks: ${onlyMarked.map((file) => file.path).join(", ")}`]),
				].join("; ")}`,
			);
		}
	}
	return problems;
}

/**
 * The shape a plan owes, one row per section, in the order a reviewer settles them.
 *
 * Eight rows and eight sections: `contract.ts`'s `SECTION_RULES` says what is missing, this says
 * what is wrong, and `shape.test.ts` holds the two to the same titles in the same order so a ninth
 * section cannot arrive with a shape nobody teaches.
 *
 * The order is the reviewer's, not the writer's, and it is fixed — the lead claim, then the change
 * and its surfaces, then the risks, the proof, the steps and the tree — so the same fault is met at
 * the same place twice.
 */
export const SHAPE_RULES: readonly ShapeRule[] = [
	{
		id: "outcome",
		teaches: "one paragraph: what lands, then `— not-doing:` a line each for what this leaves out",
		check: (body) => outcomeProblems(body),
	},
	{
		id: "context",
		teaches: "why now, what exists, what to mirror; files as `— files: ~ a.ts`",
	},
	{
		// The optional row: a plan with no invariants says so in one line, and a plan with them
		// says which — `INV-*`, `A -> B`, the role that may trigger it, the key a retry reuses.
		id: "rules",
		teaches: "a bullet each — invariant, `A -> B`, role, key — or `— none: why`",
	},
	{
		id: "contracts",
		teaches: "a bullet each: type, payload, event or schema; or `— none: why`",
		check: (body) => contractsProblems(body),
	},
	{
		id: "risks",
		// The guard is taught now and refused with the rename that brings the section's own name:
		// every stored fixture predates the mark, so the check lands with the sweep, not before it.
		teaches: "each with `— guard:`, or `— none: why`",
		check: (body) => risksProblems(body),
	},
	{
		id: "verification",
		teaches:
			"`— keeps:`/`— reproduces:` first, as `now → after`, then a claim each, `— run: <the area's command>` or `— judged`",
		check: verificationProblems,
	},
	{
		id: "steps",
		teaches: "one outcome each, `— gate:` each",
		check: stepsProblems,
	},
	{
		id: "files",
		teaches: "the marks' union; or `- ~ path`",
		check: (body) => fileChangesProblems(body),
	},
];

/**
 * Every fault a body has, from every row, in the order a reader meets them.
 *
 * The count is the list's own length: a refusal that names one fault costs a second write, and the
 * four refusals one plan earned are the reason this walks every row instead of stopping at the
 * first. A row's check is asked once; a row with no check has nothing to answer.
 */
export function shapeProblems(body: string, reader: ShapeReader = "review"): string[] {
	return SHAPE_RULES.flatMap((rule) => rule.check?.(body, reader) ?? []);
}
