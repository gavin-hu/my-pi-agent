/**
 * What a review shows, derived once (pure).
 *
 * Three surfaces used to derive the same facts: the terminal screen read the document for its
 * gaps and the baseline for its marks, the remote digest counted the steps again, and the browser
 * page derived its own copy. This is the one reading they ask; a renderer draws it and decides
 * nothing about what a plan says.
 *
 * The facts already had owners — `bands` and `gapBands` in `doc/contract.ts`, `changedFlags`,
 * `planDisplayText` and `reviewText` in `doc/digest.ts`, `extractPlanSteps` and
 * `readPlanDocument` in `doc/projections.ts` — so this module composes them rather than spelling
 * a fourth grammar. It is width-free and theme-free on purpose: a model that knew a column would
 * be a renderer.
 *
 * Value-only: no host, no filesystem, no terminal.
 */

import { bands, gapBands, type BandLine } from "../doc/contract.ts";
import { blockChangeMarks, changedSections, planDisplayText, reviewText, type SectionDigest } from "../doc/digest.ts";
import { extractPlanSteps, readPlanDocument, type PlanStep } from "../doc/projections.ts";
import { scanDoc } from "../doc/scan.ts";
import { placeNotes, type PlacedNote } from "../doc/notes.ts";
import type { ApprovalEffects } from "../types.ts";

/**
 * One heading section as a review draws it: its words, where it sits, and whether it moved since
 * the last review.
 *
 * The line and the level are the drawn text's own, so a surface that lists sections — the browser
 * page's outline, one link per heading — reads them here instead of scanning the document a second
 * time. `removed` is the half a markdown document cannot place in its flow: a section that shrank
 * has no block to draw the loss beside, so it states the count on the heading's row.
 */
export interface ReviewSection {
	/** The heading text, normalized the way every reader names a section. */
	title: string;
	/** 0-based source line of the heading, in the text the review draws. */
	line: number;
	/** How many hashes the heading carries. */
	level: number;
	/** True when the section differs from the baseline the last review recorded. */
	changed: boolean;
	/** Content blocks the section no longer holds, when the baseline can say so. */
	removed?: number;
	/** The section's markdown, as the screen renders it. */
	text: string;
}

/** The counts a review states, from the same parsing as its rows. */
export interface ReviewCounts {
	/** Top-level steps in the plan's step list. */
	steps: number;
	/** Steps the file itself marks completed (the run's progress is the todo list's). */
	done: number;
	/** Notes stored beside the plan's sections, wherever a surface draws them. */
	notes: number;
}

/** Everything a review draws, from one reading of one plan. */
export interface ReviewModel {
	/** The plan's H1, or `""` when it has none. */
	title: string;
	/** The text a review sends and draws: the display body when the caller gave one, else the file. */
	body: string;
	/** The sections a review expects and the plan lacks, as the rows it draws. */
	gaps: BandLine[];
	/** The promise's rows, for the surface that draws them (#1301's page today). */
	promise: BandLine[];
	/** The notes filed against the sections, each with the line a surface may draw it under. */
	notes: PlacedNote[];
	/** The body's sections in document order, each with its change mark. */
	sections: ReviewSection[];
	/** The plan's steps, for the compact digest's preview. */
	steps: PlanStep[];
	counts: ReviewCounts;
	/** What approving will do, when the caller knows; absent for a review that cannot approve. */
	approval?: ApprovalEffects;
	/** True when the plan file has no body to draw. */
	empty: boolean;
}

/** What a review is built from: the file, the body a surface draws, the baseline, and the approval. */
export interface ReviewInput {
	/** The plan file's content — the words a signature covers. */
	content: string;
	/** The body to draw when it is not the file's own text: the steps with their rows' progress. */
	display?: string;
	/** The sections the previous review showed, when this branch has one. */
	baseline?: readonly SectionDigest[];
	/** What approving will do, for the screen's confirm. */
	approval?: ApprovalEffects;
}

/**
 * One plan's review facts.
 *
 * The sections come from the display text (a stored comment reads as the quote it is) and the
 * change marks from the file the baseline was recorded from — the two parses are paired by index
 * only when they hold the same count, so a document that changed shape marks nothing rather than
 * the wrong section. The shrinkage a section cannot draw in place comes from the same marks, read
 * off the heading line each one names. Gaps and promise rows come from the document; both are
 * derived on every draw, so a hand-added section clears its gap with no tool write.
 */
export function reviewModel(input: ReviewInput): ReviewModel {
	const read = readPlanDocument(input.content);
	const shown = scanDoc(planDisplayText(input.display ?? input.content)).sections;
	// The marks are the file's — the text the baseline was recorded from — and they carry their
	// sections, so the shrinkage can be read off the heading line each mark names rather than off a
	// second parse that might have numbered the document differently.
	const marks = changedSections(input.baseline, reviewText(input.content));
	// Paired by index only when the two parses hold the same count: a document that changed shape
	// marks nothing and claims no shrinkage, rather than blaming the wrong section.
	const paired = marks.length === shown.length;
	const shrunk = paired ? blockChangeMarks(input.baseline, reviewText(input.content)) : undefined;
	const steps = extractPlanSteps(input.content);
	const notes = read.ok ? placeNotes(read.document.body, read.document.notes) : [];
	const title = /^ {0,3}#\s+(.+)$/m.exec(input.content)?.[1]?.trim() ?? "";
	return {
		title,
		body: input.display ?? input.content,
		gaps: read.ok ? gapBands(read.document) : [],
		promise: read.ok ? bands(read.document.promise) : [],
		notes,
		sections: shown.map((section, at) => {
			const line = marks[at]?.section.line;
			const removed = line === undefined ? undefined : shrunk?.removed[line];
			return {
				title: section.title,
				line: section.line,
				level: section.level,
				changed: paired ? marks[at]?.changed === true : false,
				...(removed === undefined ? {} : { removed }),
				text: section.text,
			};
		}),
		steps,
		counts: {
			steps: steps.length,
			done: steps.filter((step) => step.status === "completed").length,
			notes: notes.length,
		},
		...(input.approval === undefined ? {} : { approval: input.approval }),
		empty: input.content.trim() === "",
	};
}
