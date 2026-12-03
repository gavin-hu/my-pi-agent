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

import { sectionText } from "./headings.ts";
import type { LedgerError, PlanLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import type { PlanAlternative, PlanCheck, PlanComment, PlanPromise, PlanRecord } from "./record.ts";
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
			comments: [],
			...(ledger.approved === undefined ? {} : { approved: ledger.approved }),
			deviations: ledger.deviations,
			ledger,
		},
	};
}
