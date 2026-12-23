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

import { clipText } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { isFileLine, isMarkerOnly, malformedFileMarks, markedFiles, writtenFiles } from "./files.ts";
import { extractPlanSteps } from "./projections.ts";
import { attributeOf, consideredOf, FENCE, itemsOf, lineAttributeOf, sectionBodyOf, sectionRange } from "./scan.ts";
import { type SectionId, sectionById, sectionTitle } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { scanVerification } from "./verification.ts";
import { surfaceAdvisories, surfaceBlocks } from "./surface.ts";

export { KIND_KEYS, type PlanKind, type Readings, readingsOf } from "./verification.ts";

/** Which reader asks the rows: `write`'s refusal, or the review's gap row above the document. */
export type ShapeReader = "review" | "write";

/** One section's shape: what a writer is told it owes, and every fault the body earns. */
export interface ShapeRule {
	/** The section the row is about, by the identity every other reader asks for. */
	id: SectionId;
	/** The one line a teaching surface prints: what this section's body owes, in the writer's words. */
	teaches: string;
	/**
	 * The minimal body this section accepts, so the teaching is executable.
	 *
	 * The eight are assembled into one plan by `shape.test.ts` and written through `composeSchemaTwo`:
	 * a prompt, a description or a page that teaches a shape the gate refuses is then a red run rather
	 * than a refusal a writer meets at 00:16.
	 */
	specimen?: string;
	/**
	 * Every fault this section's body has, each naming the thing to fix.
	 *
	 * A row with no check is a shape nothing can be wrong about — `## Context` is prose, and any
	 * prose is a context. The reader is passed because two rules are the write path's alone: a plan
	 * written before a rule must not be corrected by a review that rule postdates.
	 */
	check?(body: string, reader: ShapeReader): ShapeFault[];
}

/**
 * One fault a body earns: the section it is in, the words that fix it, and the line a reader counts to.
 *
 * The section and the line are carried rather than printed, because three readers print a fault — the
 * refusal `write` answers, the review's gap row, and the page — and one sentence was spelled three
 * ways: `\`## Verification\` line 2 …` here, `\`## Files\` …` there. `faultText` is the one spelling.
 */
export interface ShapeFault {
	/** The section the fault is in, by the identity every other reader asks for. */
	section: SectionId;
	/** One sentence naming the shape the line owes — never its section or number. */
	words: string;
	/** The 1-based line a reviewer counts to, when the fault is about a line rather than a section. */
	line?: number;
	/**
	 * The line's own words, clipped: what a reader compares against the fix.
	 *
	 * The words are the rule; this is the fact. A fault that printed only its rule taught the shape
	 * and hid the line — the `## Files` refusal said `- ~ src/a.ts` ten times for ten different lines,
	 * because the specimen was the only text it had (#1743). Absent when the fault is about a section
	 * as a whole, and reprinted by `faultText`, the one spelling.
	 */
	saw?: string;
	/**
	 * How many adjacent lines one fault covers, when a block is one fix rather than N.
	 *
	 * `coalesce` sets it: a wrapped paragraph and a list of unmarked lines are one thing to write,
	 * and a count of lines is not the count a writer needs to drive to zero.
	 */
	spans?: number;
}

/** The line reference a fault prints: one line, a span of lines, or none for a section. */
function linesOf(fault: ShapeFault): string | undefined {
	if (fault.line === undefined) return undefined;
	const spans = fault.spans ?? 1;
	return spans > 1 ? `lines ${fault.line}–${fault.line + spans - 1}` : `line ${fault.line}`;
}

/** The one sentence a fault prints as: its section, its lines when it has them, its words, and what it read. */
export function faultText(fault: ShapeFault): string {
	const head = `\`## ${sectionTitle(fault.section)}\``;
	const lines = linesOf(fault);
	const read = fault.saw === undefined || fault.saw === "" ? "" : ` — read \`${fault.saw}\``;
	return lines === undefined ? `${head} ${fault.words}${read}` : `${head} ${lines}: ${fault.words}${read}`;
}

/** One section's fault, built in one place so none forgets the section it belongs to. */
function fault(section: SectionId, words: string, line?: number, saw?: string): ShapeFault {
	return {
		section,
		words,
		...(line === undefined ? {} : { line }),
		...(saw === undefined || saw === "" ? {} : { saw }),
	};
}

/**
 * Adjacent faults of one class, in one section, as one fault with a span.
 *
 * The walker reports a line at a time because that is what it reads, and a writer fixes a block at a
 * time because that is what they wrote: ten unmarked `## Files` lines and a wrapped paragraph each
 * arrived as a run of identical sentences, and the refusal counted lines where it owed a count of
 * fixes (#1743). Only neighbours merge — a fault separated by a line the class does not cover is a
 * second place to look, not the same one.
 */
export function coalesce(faults: readonly ShapeFault[]): ShapeFault[] {
	const merged: ShapeFault[] = [];
	for (const each of faults) {
		const last = merged[merged.length - 1];
		const endsAt = last?.line === undefined ? undefined : last.line + (last.spans ?? 1) - 1;
		const joins =
			last !== undefined &&
			each.line !== undefined &&
			endsAt !== undefined &&
			each.line === endsAt + 1 &&
			last.section === each.section &&
			last.words === each.words;
		if (joins && last !== undefined) {
			merged[merged.length - 1] = { ...last, spans: (last.spans ?? 1) + 1 };
			continue;
		}
		merged.push({ ...each });
	}
	return merged;
}

/** The keys a plan's opener may carry, the kind it declares, and the pair it compares. See `./verification.ts`. */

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
	if (text.split("\n").some((line) => FENCE.test(line) || /^\s*!\[/.test(line))) return true;
	return declaresNone(text);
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
function firstLineOf(body: string, id: SectionId): string | undefined {
	return (sectionBodyOf(body, id) ?? "")
		.split("\n")
		.map((line) => line.trim())
		.find((line) => line !== "");
}

/** A section body's 0-based line as the 1-based document line a reviewer counts to. */
function documentLineOf(body: string, id: SectionId, relative: number, throughDeeper = false): number {
	const range = sectionRange(body, sectionTitle(id), throughDeeper ? { throughDeeper: true } : {});
	return (range === undefined ? 0 : range.start + 2) + relative;
}

/** Whether a section carries the line that declares it has nothing to say, with its reason. */
function declaresNone(text: string): boolean {
	return text.split("\n").some((line) => {
		const attribute = lineAttributeOf(line.trim());
		return attribute?.key === "none" && attribute.text === "" && attribute.value !== undefined;
	});
}

/**
 * The claim `## Outcome` owes, and the one section with no `— none` escape.
 *
 * A plan may not honestly claim nothing, and `planObjective` would fall back to the H1, setting the
 * session goal from the plan's title (`tools/approve.ts:147`). A section that is not there earns the
 * missing-section refusal instead, and a claim that merely mentions the word is a claim: only a line
 * that is the escape alone counts.
 */
function outcomeProblems(body: string): ShapeFault[] {
	if (sectionBodyOf(body, "outcome") === undefined) return [];
	const claim = firstLineOf(body, "outcome");
	const escape = claim === undefined ? undefined : lineAttributeOf(claim);
	if (claim === undefined || (escape?.key === "none" && escape.text === "")) {
		return [fault("outcome", "is empty: one paragraph — what lands, and what this deliberately does not")];
	}
	return [];
}

/**
 * `## Contracts`: the boundary this change settles, as bullets, or the line that says
 * nothing at it moves.
 *
 * No further grammar: a contract is prose a reviewer judges, and the only fault a parser can find is a
 * paragraph that reads as a contract and holds nothing to compare. A table is refused for the same
 * reason every projection is a list — no reader sees a row.
 */
function contractsProblems(body: string): ShapeFault[] {
	const contracts = sectionBodyOf(body, "contracts");
	if (contracts === undefined) return [];
	if (!holdsStructure(contracts)) {
		return [fault("contracts", "settles nothing: a bullet each, or `— none: why` nothing at the boundary moves")];
	}
	return tableProblem(body, "contracts");
}

/** `## Risks` is a risk or the line that says there is none, and never a paragraph saying nothing. */
function risksProblems(body: string, reader: ShapeReader): ShapeFault[] {
	const risks = sectionBodyOf(body, "risks");
	if (risks === undefined) return [];
	if (!holdsStructure(risks)) return [fault("risks", "states no risk: a bullet each, or `— none: why`")];
	if (reader !== "write") return [];
	return itemsOf(risks)
		.filter((item) => {
			const guard = attributeOf(item.text);
			return guard?.key !== "guard" || guard.value === undefined;
		})
		.map((item) =>
			fault(
				"risks",
				"has no guard: end the risk with `— guard: <what stops it>`",
				documentLineOf(body, "risks", item.line),
				clipText(item.raw, 60),
			),
		);
}

/** `## Alternatives` is optional, and when written names what was chosen over what, and why. */
function alternativesProblems(body: string, reader: ShapeReader): ShapeFault[] {
	if (reader !== "write") return [];
	const alternatives = sectionBodyOf(body, "alternatives");
	if (alternatives === undefined) return [];
	const items = itemsOf(alternatives);
	if (items.length === 0 && !declaresNone(alternatives)) {
		return [fault("alternatives", "states no alternative: a bullet each, or `— none: why`")];
	}
	return items.flatMap((item) => {
		const parsed = consideredOf(item.text);
		if ((parsed.chose ?? "").trim() !== "" && (parsed.over ?? "").trim() !== "" && (parsed.because ?? "").trim() !== "")
			return [];
		return [
			fault(
				"alternatives",
				"names the choice, what it was chosen over, and why: `- <chosen> over <rejected> — because <reason>`",
				documentLineOf(body, "alternatives", item.line),
				clipText(item.raw, 60),
			),
		];
	});
}

/** `## Rules` is optional, and when written it owes bullets or a declared absence; a table reads as nothing. */
function rulesProblems(body: string, reader: ShapeReader): ShapeFault[] {
	if (reader !== "write") return [];
	const rules = sectionBodyOf(body, "rules");
	if (rules === undefined) return [];
	const problems = tableProblem(body, "rules");
	if (itemsOf(rules).length === 0 && !declaresNone(rules)) {
		problems.push(fault("rules", "states no rule: a bullet each, or `— none: why` there are none"));
	}
	return problems;
}

/**
 * `## Context`'s surface sketches and `— files:` marks.
 *
 * The surface grammar is structural for both readers: a caption, its single `wireframe` or `text`
 * fence, and a closed fence, refused on `write` and shown as a gap on a hand edit. The soft checks
 * — a drawing that marks nothing, a surface no Verification claim names — belong to the review's
 * gap rows alone, so a write accepts a sketch whose wording a person still wants to tighten.
 */
function contextProblems(body: string, reader: ShapeReader): ShapeFault[] {
	const context = sectionBodyOf(body, "context");
	if (context === undefined) return [];
	const scanned = surfaceBlocks(context);
	const problems: ShapeFault[] = scanned.problems.map((problem) =>
		fault(
			"context",
			problem.words,
			documentLineOf(body, "context", problem.line),
			problem.saw === undefined ? undefined : clipText(problem.saw, 60),
		),
	);
	if (reader !== "write") {
		const claims = scanVerification(body).claims.map((claim) =>
			[claim.claim, claim.judged, claim.run]
				.filter((part): part is string => part !== undefined && part !== "")
				.join(" "),
		);
		for (const advisory of surfaceAdvisories(scanned.surfaces, claims)) {
			problems.push(fault("context", advisory.words, documentLineOf(body, "context", advisory.line)));
		}
		return problems;
	}
	for (const mark of malformedFileMarks(context)) {
		problems.push(
			fault(
				"context",
				mark.second === true
					? "has a second — files: line: one line only — join the entries with `·`"
					: "has a malformed file mark: one — files: line per plan, entries joined by `·` — — files: ~ `<path>` · + `<path>` — each entry a +, ~ or − then a concrete file path (backticks when the path has a space)",
				documentLineOf(body, "context", mark.line),
				clipText(mark.text, 60),
			),
		);
	}
	return problems;
}

/**
 * `## Verification`: every line the one scanner accepts or refuses, from `./verification.ts`.
 *
 * The section had two parsers and a count; the scanner answers all three questions in one pass — the
 * opener, the claims, and every other line with its number. The count stays the write path's: a
 * stored plan's claim list is not re-litigated by a review that cannot add to it.
 */
function verificationProblems(body: string, reader: ShapeReader): ShapeFault[] {
	return scanVerification(body)
		.faults.filter((each) => each.reader === undefined || each.reader === reader)
		.map((each) => fault("verification", each.words, each.line === undefined ? undefined : each.line + 1, each.text));
}

/** `## Steps` owes a step on the write path, and no table on either: a stored plan's list is the writer's. */
function stepsProblems(body: string, reader: ShapeReader): ShapeFault[] {
	const problems = tableProblem(body, "steps");
	if (reader !== "write") return problems;
	if (extractPlanSteps(body).length === 0) {
		problems.push(fault("steps", "holds no step: one outcome per top-level item, nested bullets for detail"));
	}
	const steps = sectionBodyOf(body, "steps", { throughDeeper: true });
	if (steps === undefined) return problems;
	for (const item of itemsOf(steps)) {
		const gate = attributeOf(item.text);
		if (gate?.key === "gate" && gate.value !== undefined) continue;
		problems.push(
			fault(
				"steps",
				"has no gate: end the step with `— gate: <command>` or `— gate: judged`",
				documentLineOf(body, "steps", item.line, true),
				clipText(item.raw, 60),
			),
		);
	}
	return problems;
}

/** The three sections a reader parses as items must hold bullets, because no projection reads a row. */
function tableProblem(body: string, id: SectionId): ShapeFault[] {
	const section = sectionBodyOf(body, id);
	if (section === undefined || !holdsTableRow(section)) return [];
	return [
		fault(
			id,
			"holds a table: the readers read bullets, not rows — write one bullet per line, or a row once the projection lands",
		),
	];
}

/**
 * `## File changes`: a marked line per file, and no second list disagreeing with the marks.
 *
 * The section is composed from the surfaces' `— files:` marks, and a hand-written one is read too —
 * a refine or a hand edit keeps its own words, so the comparison below is the only place the two
 * spellings meet. Silent when only one of them says anything, which is the ordinary case.
 */
function fileChangesProblems(body: string): ShapeFault[] {
	const problems: ShapeFault[] = [];
	const files = sectionBodyOf(body, "files");
	const items = files === undefined ? [] : itemsOf(files);
	for (const item of items) {
		if (isFileLine(item)) continue;
		const saw = clipText(item.raw, 60);
		problems.push(
			isMarkerOnly(item)
				? fault("files", "names no file: a file line is `- ~ path`, the path after the marker", item.line + 1, saw)
				: fault(
						"files",
						"has no marker and path: a file line is `- ~ path` — `+` added, `~` changed, `−` removed",
						item.line + 1,
						saw,
					),
		);
	}
	if (files !== undefined && items.length === 0 && !holdsStructure(files)) {
		problems.push(fault("files", "names no file: a marked line each, or `— none: why`"));
	}
	problems.push(...tableProblem(body, "files"));

	const written = writtenFiles(body);
	const marked = markedFiles(body);
	if (written.length > 0 && marked.length > 0) {
		const onlyWritten = written.filter((path) => !marked.some((file) => file.path === path));
		const onlyMarked = marked.filter((file) => !written.includes(file.path));
		if (onlyWritten.length > 0 || onlyMarked.length > 0) {
			problems.push(
				fault(
					"files",
					`and the surfaces' \`— files:\` marks disagree: ${[
						...(onlyWritten.length === 0 ? [] : [`only the section: ${onlyWritten.join(", ")}`]),
						...(onlyMarked.length === 0 ? [] : [`only the marks: ${onlyMarked.map((file) => file.path).join(", ")}`]),
					].join("; ")}`,
				),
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
/**
 * A row's shape words, from the one table: this file holds only the checks.
 *
 * The prose lives in `SECTION_TABLE` so a section is described once — the specimen a writer copies
 * and the sentence a fault quotes are the same row the refusal and the skeleton read.
 */
function taught(id: SectionId): Pick<ShapeRule, "teaches" | "specimen"> {
	const row = sectionById(id);
	return { teaches: row?.rule ?? "", specimen: row?.specimen ?? "" };
}

export const SHAPE_RULES: readonly ShapeRule[] = [
	{ id: "outcome", ...taught("outcome"), check: (body) => outcomeProblems(body) },
	{ id: "context", ...taught("context"), check: contextProblems },
	{ id: "alternatives", ...taught("alternatives"), check: alternativesProblems },
	{ id: "rules", ...taught("rules"), check: rulesProblems },
	{ id: "contracts", ...taught("contracts"), check: (body) => contractsProblems(body) },
	{ id: "risks", ...taught("risks"), check: risksProblems },
	{ id: "verification", ...taught("verification"), check: verificationProblems },
	{ id: "steps", ...taught("steps"), check: stepsProblems },
	{ id: "files", ...taught("files"), check: (body) => fileChangesProblems(body) },
];

/**
 * Every fault a body has, from every row, in the order a reader meets them.
 *
 * The count is the list's own length: a refusal that names one fault costs a second write, and the
 * four refusals one plan earned are the reason this walks every row instead of stopping at the
 * first. A row's check is asked once; a row with no check has nothing to answer.
 */
export function shapeFaults(body: string, reader: ShapeReader = "review"): ShapeFault[] {
	return coalesce(SHAPE_RULES.flatMap((rule) => rule.check?.(body, reader) ?? []));
}

/**
 * Every fault a body has, as the sentence a caller prints, in the order a reader meets them.
 *
 * The records are the door — `shapeFaults` — and this is `faultText` over them, so a surface that
 * wants the line a fault sits on asks for the record instead of parsing its own sentence back.
 */
export function shapeProblems(body: string, reader: ShapeReader = "review"): string[] {
	return shapeFaults(body, reader).map(faultText);
}
