/**
 * What a plan says: the promise, the steps, the checks, the item statuses (pure).
 *
 * Two dialects hold the same four things — what lands, what proves it, what is out, what else was
 * considered — and every surface (the review, the browser page, the close, the goal) needs those
 * four rather than a block or a ledger. This module is the one place that knows both dialects, so
 * a caller asks the document and never the schema; the shape of the markdown it reads comes from
 * `./scan.ts` and from nowhere else.
 *
 * - schema 1 reads the promise block it has always read;
 * - schema 2 reads the sections, and the promise is *derived* from them — there is no second copy
 *   in the file to disagree with the prose.
 *
 * Nothing here decides whether a plan is good. A missing section is a gap the review names and a
 * write refuses; a document that reached the review is one the writer accepted, and this reader's
 * job is to say what it holds.
 */

import type { LedgerError, PlanComment, PlanLedger } from "../ledger.ts";
import type { PlanRecord } from "../migrate.ts";
import { readPlanFile } from "../plan-file.ts";
import { claimDigest } from "./digest.ts";
import {
	attributeOf,
	consideredOf,
	hasSection,
	itemsOf,
	normalizeHeadingText,
	scanDoc,
	sectionText,
	sectionRange,
	topLevel,
	type DocItem,
} from "./scan.ts";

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
	 * The notes a review drew under a promise row.
	 *
	 * Schema 1 keeps them in the block; schema 2 keeps a comment in the body, beside the words it
	 * is about, so this is empty there and the document carries them as quotes instead.
	 */
	comments: PlanComment[];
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
/** A completion marker written by a build that ticked steps in the text. */
const DONE_MARKER = /\[DONE:\d+\]/gi;

/** The first paragraph of a section: the one line a band has room for. */
function firstParagraph(text: string | undefined): string {
	if (text === undefined) return "";
	const paragraph = text
		.split(/\n\s*\n/)
		.map((block) => block.trim())
		.find((block) => block !== "");
	return paragraph === undefined ? "" : paragraph.replace(/\s+/g, " ");
}

/** The bullets of a section, as the file words them. */
function bulletsOf(body: string, title: string): string[] {
	return itemsOf(sectionText(body, title) ?? "").map((item) => item.text);
}

/**
 * One `## Considered` line as the bands draw it.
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

/**
 * The checks a plan's `## Verification` section lists, in order.
 *
 * The section stops at the next heading of any level, which is the rule every prose section
 * follows: a `###` under Verification is an explanation of the item above it, not more items.
 * Numbers are the section's own order, because that is what the close asks about and what a
 * ledger's `unproven` names.
 */
export function extractChecks(body: string): PlanCheck[] {
	return itemsOf(sectionText(body, "Verification") ?? "").map((item, at) => {
		const attribute = attributeOf(item.text);
		const suffix =
			attribute !== undefined && (attribute.key === "run" || attribute.key === "judged") ? attribute : undefined;
		return {
			claim: suffix === undefined ? item.text : suffix.text,
			...(suffix?.key === "run" && suffix.value !== undefined ? { run: suffix.value } : {}),
			proven: item.status === "completed",
			index: at + 1,
		};
	});
}

/** A schema-2 body's promise, derived from its sections. */
function promiseOf(body: string): { promise: PlanPromise; checks: PromiseCheck[] } {
	const checks = extractChecks(body);
	return {
		promise: {
			outcome: firstParagraph(sectionText(body, "Outcome")),
			checks: checks.map((check) =>
				check.run === undefined ? { claim: check.claim } : { claim: check.claim, run: check.run },
			),
			not_doing: bulletsOf(body, "Not doing"),
			alternatives: bulletsOf(body, "Considered").map(alternativeOf),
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
	return (
		sectionRange(markdown, "Steps", { throughDeeper: true }) ??
		sectionRange(markdown, "Approach", { throughDeeper: true })
	);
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
		let text = existing === null ? target.raw : existing[1];
		// A reopened step must lose its done marker too: the marker alone reads as completed, so
		// keeping it would contradict the checkbox.
		if (update.status === "pending") text = text.replace(DONE_MARKER, "").trimEnd();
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
	const range = sectionRange(content, "Verification");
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
			comments: ledger.comments ?? [],
			...(ledger.approved === undefined ? {} : { approved: ledger.approved }),
			deviations: ledger.deviations,
			ledger,
		},
	};
}

/** One section as the file writes it. */
function sectionOf(title: string, lines: readonly string[]): string {
	return [`## ${title}`, "", ...lines].join("\n");
}

/** The sections a v1 promise becomes, for the ones the body does not already hold. */
function transposed(record: PlanRecord, body: string): string[] {
	const blocks: string[] = [];
	if (!hasSection(body, "Outcome")) blocks.push(sectionOf("Outcome", [record.outcome.trim()]));
	if (!hasSection(body, "Verification") && record.checks.length > 0) {
		blocks.push(
			sectionOf(
				"Verification",
				record.checks.map((check) =>
					check.run === undefined ? `- [ ] ${check.claim} — judged` : `- [ ] ${check.claim} — run: \`${check.run}\``,
				),
			),
		);
	}
	if (!hasSection(body, "Not doing") && record.not_doing.length > 0) {
		blocks.push(
			sectionOf(
				"Not doing",
				record.not_doing.map((item) => `- ${item}`),
			),
		);
	}
	if (!hasSection(body, "Considered") && record.alternatives.length > 0) {
		blocks.push(
			sectionOf(
				"Considered",
				record.alternatives.map((alternative) =>
					alternative.over === undefined
						? `- **${alternative.chose}** — because ${alternative.because}`
						: `- **${alternative.chose}** over ${alternative.over} — because ${alternative.because}`,
				),
			),
		);
	}
	return blocks;
}

/**
 * A v1 file's promise written into the body it came with: the sections it lacks, added around the
 * body — `## Outcome` under the title, where a reader starts, and the rest at the end.
 */
export function upgradePromiseSections(record: PlanRecord, body: string): string {
	return upgrade(record, body);
}

/** The sections a v1 promise becomes, written into the body it came with. */
function upgrade(record: PlanRecord, body: string): string {
	const blocks = transposed(record, body);
	const [outcome, ...rest] = blocks;
	let text = body;
	if (outcome !== undefined) {
		const title = /^#\s+.+$/m.exec(text);
		text =
			title === null
				? `${outcome}\n\n${text}`
				: `${text.slice(0, title.index + title[0].length)}\n\n${outcome}\n${text.slice(title.index + title[0].length)}`;
	}
	for (const block of rest) text = `${text.trimEnd()}\n\n${block}\n`;
	return text.trim();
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
