/**
 * What a plan says: the promise, the steps, the checks, the item statuses (pure).
 *
 * A body holds the four things every surface needs — what lands, what proves it, what is out, what
 * else was considered — and the promise is *derived* from the sections rather than read from a second
 * copy in the file, so there is nothing for the prose to disagree with. A caller asks the document and
 * never the schema; the shape of the markdown it reads comes from `./scan.ts` and from nowhere else.
 *
 * Nothing here decides whether a plan is good. A missing section is a gap the review names and a
 * write refuses; a document that reached the review is one the writer accepted, and this reader's
 * job is to say what it holds.
 */

import { clipText, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { LedgerError, PlanLedger, PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { readPlanFile } from "@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts";
import { claimDigest } from "./sum.ts";
import { kindOf, scanVerification, type PlanKind, type Readings } from "./verification.ts";
import {
	lineAttributeOf,
	consideredOf,
	normalizeHeadingText,
	sectionBodyOf,
	sectionRange,
	sectionText,
	scanDoc,
	topLevel,
	itemsOf,
	type DocItem,
} from "./scan.ts";
import { sectionAliasHeadings, sectionHeadings, sectionTitle } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";

/** Who approved a plan, and what that approval covered: one digest per signed section. */
export interface DocumentApproval {
	at: string;
	/** The session that signed, when the record says so. */
	by?: string;
	sections?: Record<string, string>;
}

/** One thing that changed after approval, and why. */
export interface DocumentDeviation {
	section?: string;
	step?: number;
	did: string;
	because: string;
}

/** One thing the close must answer. */
export interface PlanCheck {
	/** The claim, in the words a person would check it by. */
	claim: string;
	/** The command that shows it. Absent: a person judges it. */
	run?: string;
	/** Whether the item is already ticked, as a close that ran before answers it. */
	proven: boolean;
	/** 1-based number of the item within the section, as the close and a ledger name it. */
	index: number;
}

/** One step, as the plan words it and as the surfaces show it. */
export interface PlanStep {
	content: string;
	status: "pending" | "completed";
}

/** One thing a promise says must be true, as the sections word it. */
export interface PromiseCheck {
	/** The claim, in the words a person would check it by. */
	claim: string;
	/** The command that shows it. Absent: a person judges it. */
	run?: string;
}

/** One approach that was not taken, and what was taken instead. */
export interface PlanAlternative {
	chose: string;
	over?: string;
	because: string;
}

/** The four things a review judges, projected from the sections a plan writes. */
export interface PlanPromise {
	outcome: string;
	/** The delta the plan declares, from its `## Verification` opener: `keeps` or `reproduces`, and the pair. */
	kind?: { key: PlanKind; readings: Readings };
	checks: PromiseCheck[];
	not_doing: string[];
	alternatives: PlanAlternative[];
}

/** A plan file as every surface reads it. */
export interface PlanDocument {
	/** The markdown a person reads: the file without its machine half. */
	body: string;
	/** The four things a review judges, projected from the sections. */
	promise: PlanPromise;
	/** The steps a plan asks a reader to take, in order. */
	steps: PlanStep[];
	/**
	 * The notes a review filed against the plan's sections, in the order they were made.
	 *
	 * The body carries none: a note lives in the ledger (`plan-note.ts` writes it) and names the
	 * section it is about, so a reader places it (`doc/notes.ts`) rather than finding it in the prose.
	 */
	notes: PlanNote[];
	approved?: DocumentApproval;
	deviations: DocumentDeviation[];
	/** The ledger this file was written with: the only machine half there is now. */
	ledger: PlanLedger;
}

/** A file as this build reads it, or the line to fix. */
export type DocumentRead = { ok: true; document: PlanDocument } | { ok: false; error: LedgerError };

/** Most steps seeded from one plan. */
export const MAX_STEPS = 50;
/** Longest seeded step text; longer lines are elided. */
export const MAX_STEP_LENGTH = 200;

/** A step's own checkbox, which an edit replaces rather than reading through the scan. */
const CHECKBOX = /^\[[ xX]\]\s*(.*)$/;

/** The first paragraph of a section: the one line a band has room for. */
function firstParagraph(text: string | undefined): string {
	if (text === undefined) return "";
	const paragraph = text
		.split(/\n\s*\n/)
		.map((block) => block.trim())
		.find((block) => block !== "");
	return paragraph === undefined ? "" : paragraph.replace(/\s+/g, " ");
}

/**
 * The `— not-doing:` lines under the goal, in the order the plan states them.
 *
 * The boundary is not a section: it is a line each under the claim, which is where the brief puts it
 * and one line shorter than a heading with a list under it. A line that leaves the value out is the
 * declared absence of a boundary, and a boundary is never absent — so it is dropped rather than read
 * as an empty exclusion.
 */
function exclusionsOf(body: string): string[] {
	return (sectionBodyOf(body, "outcome") ?? "")
		.split("\n")
		.map((line) => lineAttributeOf(line.trim()))
		.filter((attribute) => attribute?.key === "not-doing")
		.map((attribute) => attribute?.value ?? "")
		.filter((value) => value !== "");
}

/**
 * One `## Alternatives` line as the bands draw it.
 *
 * `because` is a string in the record because a band is drawn as three parts; a line that gives
 * no reason keeps its words and an empty reason, and `consideredOf` is what remembers that the
 * line said nothing rather than that it said "".
 */
function alternativeOf(line: string): PlanAlternative {
	const considered = consideredOf(line);
	return {
		chose: considered.chose,
		...(considered.over === undefined ? {} : { over: considered.over }),
		because: considered.because ?? "",
	};
}

/** The alternatives section's body under its current heading, or a stored heading it kept. */
function alternativesBody(body: string): string {
	const current = sectionBodyOf(body, "alternatives");
	if (current !== undefined) return current;
	for (const title of sectionAliasHeadings("alternatives")) {
		const stored = sectionText(body, title);
		if (stored !== undefined) return stored;
	}
	return "";
}

/**
 * The checks a plan's `## Verification` section lists, in order.
 *
 * The section stops at the next heading of any level, which is the rule every prose section
 * follows: a `###` under Verification is an explanation of the item above it, not more items.
 * Numbers are the section's own order, because that is what the close asks about and what a
 * ledger's `unproven` names.
 */
export function extractChecks(body: string): PlanCheck[] {
	return scanVerification(body).claims.map((claim) => ({
		claim: claim.claim,
		...(claim.run === undefined ? {} : { run: claim.run }),
		proven: claim.item.status === "completed",
		index: claim.index,
	}));
}

/** A schema-2 body's promise, derived from its sections. */
function promiseOf(body: string): { promise: PlanPromise; checks: PromiseCheck[] } {
	const checks = extractChecks(body);
	const kind = kindOf(body);
	return {
		promise: {
			outcome: firstParagraph(sectionBodyOf(body, "outcome")),
			...(kind === undefined ? {} : { kind }),
			checks: checks.map((check) =>
				check.run === undefined ? { claim: check.claim } : { claim: check.claim, run: check.run },
			),
			not_doing: exclusionsOf(body),
			alternatives: itemsOf(alternativesBody(body)).map((item) => alternativeOf(item.text)),
		},
		checks,
	};
}

/**
 * The source range of the plan's step list: `## Steps`, or the `## Approach` a stored plan kept.
 *
 * `Steps` is tried first, and that is the whole rule. A v1 plan may carry both — `## Approach` as
 * prose about the plan and `## Steps` as the list — so reading whichever comes first would hand a
 * reader the prose bullets as steps, which is the migration accident this ordering prevents.
 *
 * This is the one section that reads *through* a deeper heading: a step list groups its items
 * under `###`, and a group heading does not end the list.
 */
function stepsSection(markdown: string): { start: number; end: number } | undefined {
	return sectionHeadings("steps")
		.map((title) => sectionRange(markdown, title, { throughDeeper: true }))
		.find((range) => range !== undefined);
}

/** The plan's top-level steps in order: the shallowest list level of the step-list section, capped. */
function topLevelItems(
	markdown: string,
	cap: number = MAX_STEPS,
	section: ReturnType<typeof stepsSection> = stepsSection(markdown),
): DocItem[] {
	if (section === undefined) return [];
	const items = scanDoc(markdown).items.filter((item) => item.line > section.start && item.line < section.end);
	return topLevel(items).slice(0, cap);
}

/** One text's top-level list items, in order, for a caller that reads a list of its own. */
export function sectionItems(text: string): DocItem[] {
	return itemsOf(text);
}

/** A step shortened to one line's worth, for a surface that shows one line. */
export function elideStep(content: string): string {
	return content.length > MAX_STEP_LENGTH ? `${content.slice(0, MAX_STEP_LENGTH - 1).trimEnd()}…` : content;
}

/** Top-level steps from a plan, in order, as the file words them: the cap's view. */
export function extractPlanSteps(plan: string): PlanStep[] {
	return topLevelItems(plan, MAX_STEPS, stepsSection(plan)).map((item) => ({
		content: item.text,
		status: item.status,
	}));
}

/** The full cost of a plan's step list, for the warning the `write` action reports. */
export interface PlanStepSummary {
	/** Top-level items in the step list, before the {@link MAX_STEPS} cap. */
	total: number;
	/** Items longer than {@link MAX_STEP_LENGTH}, whose text is elided in the todo list. */
	elided: number;
}

/** Uncapped step count, elision count, and the source those counts came from. */
export function planStepSummary(plan: string): PlanStepSummary {
	const items = topLevelItems(plan, Number.POSITIVE_INFINITY, stepsSection(plan));
	return {
		total: items.length,
		elided: items.filter((item) => item.text.length > MAX_STEP_LENGTH).length,
	};
}

/**
 * One checkbox change: a 1-based step number and the state to set.
 *
 * A display projection, not a write: the review draws a plan with the rows' progress laid over it.
 * The file's own boxes are written from the list, by the store, when a row completes — see
 * `index.ts`'s tick, which is the one writer of them.
 */
export interface StepEdit {
	step: number;
	status: PlanStep["status"];
}

/**
 * A step's text as a comparison sees it: the inline markup, case and spacing are a projection of
 * the words, not part of the step's identity.
 */
export function normalizeStepText(text: string): string {
	return normalizeHeadingText(text).toLowerCase();
}

/**
 * Apply a batch of checkbox changes to the given top-level steps (1-based, matching
 * {@link extractPlanSteps}) and return the rewritten plan, or undefined when any step number is
 * out of range. All-or-nothing: every step is validated before any edit, so one bad entry changes
 * nothing. Only the marker changes, and only on the item's own first line — a wrapped step keeps
 * its continuation where the file put it.
 */
export function setStepStatuses(plan: string, updates: readonly StepEdit[]): string | undefined {
	const items = topLevelItems(plan);
	for (const update of updates) {
		if (!Number.isInteger(update.step) || update.step < 1 || !items[update.step - 1]) return undefined;
	}

	const lines = plan.split("\n");
	for (const update of updates) {
		const target = items[update.step - 1];
		if (target === undefined) return undefined;
		const existing = target.raw.match(CHECKBOX);
		const text = existing === null ? target.raw : existing[1];
		const checkbox = update.status === "completed" ? "[x]" : "[ ]";
		lines[target.line] = `${" ".repeat(target.indent)}${target.lead}${checkbox} ${text}`;
	}
	return lines.join("\n");
}

/** The command a claim names, normalised: backticks off, one space between words, trimmed. */
export function commandOf(run: string): string {
	return run.replace(/`/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * The 1-based indices of the `## Verification` claims whose `— run:` command is this one.
 *
 * Equality after normalisation, never a fuzzy match: a claim naming `bun test` is not answered by
 * `bun test one.test.ts`, and a command run with an extra flag is not ticked by guesswork (#1424).
 */
export function checkMarks(content: string, command: string): number[] {
	const wanted = commandOf(command);
	if (wanted === "") return [];
	return extractChecks(content)
		.filter((check) => check.run !== undefined && commandOf(check.run) === wanted)
		.map((check) => check.index);
}

/** The `## Verification` items, in order: the region a claim's tick edits. */
function checkItems(content: string): DocItem[] {
	const range = sectionRange(content, sectionTitle("verification"));
	if (range === undefined) return [];
	return topLevel(scanDoc(content).items.filter((item) => item.line > range.start && item.line < range.end));
}

/** Tick the claims at these 1-based indices, or undefined when one is out of range. */
export function setCheckStatuses(content: string, marks: readonly number[]): string | undefined {
	const items = checkItems(content);
	const lines = content.split("\n");
	for (const mark of marks) {
		const target = items[mark - 1];
		if (target === undefined) return undefined;
		const existing = target.raw.match(CHECKBOX);
		const text = existing === null ? target.raw : existing[1];
		lines[target.line] = `${" ".repeat(target.indent)}${target.lead}[x] ${text}`;
	}
	return lines.join("\n");
}

/** One step a completed todo row asks the plan to tick, and the words the row still reads. */
export interface StepMark {
	/** 1-based step number, as the plan's own list numbers it. */
	step: number;
	/** The row's words. Absent: the number alone is trusted. */
	expected?: string;
}

/** A body with the marked steps ticked, or the sentence that refused the whole batch. */
export type StepMarkResult = { ok: true; text: string } | { ok: false; message: string };

/**
 * Tick the steps a todo list completed, refusing the whole batch when one has moved.
 *
 * The row's words guard the number: a refinement that renumbered the list would otherwise tick the
 * sentence that moved into that number. Both sides are compared as the elided text a row is read
 * as — the list shortens a step to one line when it seeds it — and markdown, case and spacing are
 * a projection of the words rather than part of them.
 */
export function stepMarks(content: string, marks: readonly StepMark[], relativePath: string): StepMarkResult {
	const steps = extractPlanSteps(content);
	for (const mark of marks) {
		const step = steps[mark.step - 1];
		if (step === undefined) {
			const range = steps.length === 0 ? "it has no steps" : `valid steps are 1 to ${steps.length}`;
			return { ok: false, message: `Step ${mark.step} is out of range in ${relativePath}; ${range}.` };
		}
		if (mark.expected === undefined) continue;
		const fileText = elideStep(step.content);
		if (normalizeStepText(fileText) === normalizeStepText(mark.expected)) continue;
		return {
			ok: false,
			message: `Step ${mark.step} no longer reads "${mark.expected}" in ${relativePath}; the plan now reads "${fileText}". Markdown, case and spacing are ignored, so pass the plan's own line for that step.`,
		};
	}
	const updated = setStepStatuses(
		content,
		marks.map((mark) => ({ step: mark.step, status: "completed" as const })),
	);
	return updated === undefined
		? { ok: false, message: "Could not update the plan steps; pass steps from the plan file." }
		: { ok: true, text: updated };
}

/**
 * A plan file as the surfaces read it.
 *
 * The steps come from the schema's own heading — `## Approach` or `## Steps` — and are read from
 * the whole file rather than the body, so the two readers that already know a stored plan see the
 * same list.
 */
export function readPlanDocument(content: string): DocumentRead {
	const read = readPlanFile(content);
	if (!read.ok) return { ok: false, error: read.error };
	const body = read.file.body;
	const ledger = read.file.ledger;
	return {
		ok: true,
		document: {
			body,
			promise: promiseOf(body).promise,
			steps: extractPlanSteps(content),
			notes: ledger.notes ?? [],
			...(ledger.approved === undefined ? {} : { approved: ledger.approved }),
			deviations: ledger.deviations,
			ledger,
		},
	};
}

/**
 * The claims a plan still shows unticked, as digests — what a landing records as unproven.
 *
 * Read from the body rather than from a person's answer: a check the person ticked is proven, and
 * every other claim is what the ledger's close names. The digest is over the claim's words, so a
 * reordered or renumbered `## Verification` cannot re-point it at another check.
 */
export function unprovenClaims(content: string): string[] {
	const read = readPlanDocument(content);
	if (!read.ok) return [];
	return extractChecks(read.document.body)
		.filter((check) => !check.proven)
		.map((check) => claimDigest(check.claim));
}

/**
 * The checks a plan declares, as its promise carries them: the words and an optional command.
 *
 * Derived from `## Verification` through the one scanner, so a caller that needs the claims as a
 * list — the approval's judged count, the verification row seeded into the todo list — asks the
 * document rather than a second parse.
 */
export function planChecks(content: string): PromiseCheck[] {
	const read = readPlanDocument(content);
	if (!read.ok) return [];
	return extractChecks(read.document.body).map((check) =>
		check.run === undefined ? { claim: check.claim } : { claim: check.claim, run: check.run },
	);
}

/** The claims a person judges at the close: every claim with no `— run:` command. */
export function judgedClaimTexts(content: string): string[] {
	return planChecks(content)
		.filter((check) => check.run === undefined)
		.map((check) => check.claim);
}

/**
 * The claims a close left unproven, in the words a person reads.
 *
 * Read from the ledger's close when one exists — its digests are the snapshot the landing answered
 * — and from the unticked boxes otherwise. A digest that matches no claim the body still holds is
 * returned as itself: it names a claim the plan no longer carries, and the honest display says so.
 */
export function unprovenClaimTexts(content: string): string[] {
	const read = readPlanDocument(content);
	if (!read.ok) return [];
	const checks = extractChecks(read.document.body);
	const words = new Map(checks.map((check) => [claimDigest(check.claim), check.claim]));
	const digests =
		read.document.ledger.closed?.unproven ??
		checks.filter((check) => !check.proven).map((check) => claimDigest(check.claim));
	return digests.map((digest) => words.get(digest) ?? digest);
}

/**
 * The sentence a close states about its checks: every one proven, or the unproven claims in their
 * own words, each bounded so a long claim cannot crowd a notification past a screen.
 */
export function unprovenSummary(digests: readonly string[], words: readonly string[]): string {
	if (digests.length === 0) return "every check proven";
	return `${digests.length} check${digests.length === 1 ? "" : "s"} unproven: ${words
		.map((word) => `"${clipText(sanitizeLine(word), 80)}"`)
		.join("; ")}`;
}
