/**
 * What a plan file *says*, in one shape, whichever schema it is written in (pure).
 *
 * Two dialects hold the same four things — what lands, what proves it, what is out, what else was
 * considered — and every surface (the review, the browser page, the close, the goal) needs those
 * four rather than a block or a ledger. This module is the one place that knows both dialects, so
 * a caller asks the document and never the schema:
 *
 * - schema 1 reads the promise block it has always read;
 * - schema 2 reads the sections, and the promise is *derived* from them — there is no second copy
 *   in the file to disagree with the prose.
 *
 * Nothing here decides whether a plan is good. A missing section is a gap the review names and a
 * write refuses; a document that reached the review is one the writer accepted, and this reader's
 * job is to say what it holds.
 */

import { extractSections, sectionText } from "./headings.ts";
import type { LedgerError, PlanLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import type { BandLine, PlanAlternative, PlanCheck, PlanComment, PlanPromise, PlanRecord } from "./record.ts";
import { extractPlanSteps, sectionItems, type PlanStep } from "./steps.ts";
import { extractChecks } from "./verification.ts";

/** Who approved a plan, and what that approval covered. One shape for both schemas. */
export interface DocumentApproval {
	at: string;
	/** The session that signed, when the record says so. */
	by?: string;
	/** Schema 2: one digest per signed section. */
	sections?: Record<string, string>;
	/** Schema 1: the digest of the four promise fields. */
	promises?: string;
}

/** One thing that changed after approval, and why. */
export interface DocumentDeviation {
	section?: string;
	step?: number;
	did: string;
	because: string;
}

/** A plan file as every surface reads it. */
export interface PlanDocument {
	/** Which dialect this file is written in. */
	schema: 1 | 2;
	/** The markdown a person reads: the file without its machine half. */
	body: string;
	/** The four things a review judges, derived from whichever dialect the file uses. */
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
	/** Schema 1's record, for the code that still writes a block. */
	record?: PlanRecord;
	/** Schema 2's ledger, for the code that writes one. */
	ledger?: PlanLedger;
}

/** A file as this build reads it, or the line to fix. */
export type DocumentRead = { ok: true; document: PlanDocument } | { ok: false; error: LedgerError };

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
	const text = sectionText(body, title);
	return text === undefined ? [] : sectionItems(text).map((item) => item.step.content);
}

/** A `## Considered` line split into the three parts the bands draw, when it says all three. */
function alternativeOf(line: string): PlanAlternative {
	const withOver = /^(.*?)\s+over\s+(.*?)\s+[—–-]\s+because\s+(.*)$/.exec(line);
	if (withOver !== null) return { chose: withOver[1].trim(), over: withOver[2].trim(), because: withOver[3].trim() };
	const alone = /^(.*?)\s+[—–-]\s+because\s+(.*)$/.exec(line);
	if (alone !== null) return { chose: alone[1].trim(), because: alone[2].trim() };
	return { chose: line, because: "" };
}

/** A schema-2 body's promise, derived from its sections. */
function promiseOf(body: string): { promise: PlanPromise; checks: PlanCheck[] } {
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
 * A plan file as the surfaces read it.
 *
 * The steps come from the schema's own heading — `## Approach` or `## Steps` — and are read from
 * the whole file rather than the body, so the two readers that already know a stored plan see the
 * same list.
 */
export function readPlanDocument(content: string): DocumentRead {
	const read = readPlanFile(content);
	if (!read.ok) return { ok: false, error: read.error };
	if (read.file.schema === 1) {
		const record = read.file.record;
		return {
			ok: true,
			document: {
				schema: 1,
				body: read.file.body,
				promise: {
					outcome: record.outcome,
					checks: record.checks,
					not_doing: record.not_doing,
					alternatives: record.alternatives,
				},
				steps: extractPlanSteps(content),
				comments: record.comments,
				...(record.approved === undefined
					? {}
					: { approved: { at: record.approved.at, promises: record.approved.promises } }),
				deviations: record.deviations,
				record,
			},
		};
	}
	const body = read.file.body;
	const ledger = read.file.ledger;
	return {
		ok: true,
		document: {
			schema: 2,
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
	return extractSections(body).some((section) => section.title.toLowerCase().replace(/\s+/g, " ") === wanted);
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

/** Why each section a review expects is worth having, in the words a gap row uses. */
const GAP_REASONS: Record<string, string> = {
	Design: "the shape is only visible in the steps",
	Visual: 'no capture, diagram, or "no visible surface" line',
	Risks: "what could go wrong is not stated",
	Considered: "what this beat is not stated",
};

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
	if (document.schema === 1) return [];
	const gaps = sectionGaps(document.body);
	return [
		...gaps.required.map((title) => ({ kind: "gap" as const, text: `\`## ${title}\` is required and missing` })),
		...gaps.expected.map((title) => ({
			kind: "gap" as const,
			text: `no \`## ${title}\`: ${GAP_REASONS[title] ?? "not stated"}`,
		})),
	];
}
