/**
 * The review page's island: every fact the browser renders, built from one read of the
 * plan.
 *
 * The page's markup is `web-page.ts` and its lifetime is `web.ts`; this module is the
 * data between them, so a fact the page grows — a per-block change mark, a count, a
 * flag — is added here and in one client module rather than inside the server's start
 * closure. Everything below is pure: the plan text, the baseline, and who is asking come
 * in, the island goes out.
 */

import { basename } from "node:path";
import { fenceLanguage, highlightLines } from "../../lib/core/highlight.ts";
import { codeBody, fenceInfo, type PlanBlock } from "./blocks.ts";
import {
	MAX_ANNOTATIONS,
	MAX_COMMENT_LENGTH,
	MAX_QUOTE_LENGTH,
	readFeedback,
	type PlanAnnotation,
} from "./feedback.ts";
import { planBody, sanitizePlanText } from "./plan-text.ts";
import { blockChangeMarks, changedSections, pageRevision, type SectionDigest } from "./plan-text.ts";
import { bands, type BandLine, type PlanComment } from "./record.ts";
import { gapBands, readPlanDocument } from "./document.ts";
import { extractPlanSteps } from "./steps.ts";
import { planTitle } from "./plans.ts";
import type { ReviewCaller, ReviewRole } from "./types.ts";
import type { ShareState } from "./web-share.ts";

/** A heading the outline can jump to. */
export interface ReviewOutlineItem {
	/** DOM id the client gives the heading. */
	id: string;
	/** 0-based source line. */
	line: number;
	/** Heading level, 1-6. */
	level: number;
	/** Heading text. */
	text: string;
	/** True when this section changed since the previous review of the plan. */
	changed?: boolean;
	/** Content blocks this section no longer holds, when the baseline can say so. */
	removed?: number;
}

/** Everything the browser needs to render one plan review. */
export interface ReviewPageData {
	/** The mount prefix the review answers under, so its own script is named from there. */
	base: string;
	/** Plan title: the document's H1, or the file-name slug when it has none. */
	title: string;
	/** The plan file as a reader sees it (`~`-shortened): the header's hover and the footer's line. */
	path: string;
	/** Source-line blocks of the feedback-stripped plan. */
	blocks: PlanBlock[];
	/** Absolute start lines of the blocks that are new or edited since the previous review. */
	changed?: number[];
	/** Whether the previous review's baseline carried block digests, so `changed` means something. */
	blockMarks?: boolean;
	/** Feedback already stored in the file. */
	annotations: PlanAnnotation[];
	/** The field notes a reader wrote about a promise row, which the plan already carries. */
	fieldNotes?: PlanComment[];
	/** Section outline, in document order. */
	outline: ReviewOutlineItem[];
	/**
	 * The promise, as the bands a reader judges before the work — the same lines the
	 * terminal review draws, from `record.bands()`. Empty when the file has no block.
	 */
	promise: BandLine[];
	/**
	 * The plan's step progress, from the same `extractPlanSteps` the approval and
	 * the `steps` action use: the `Steps` section when there is one, so the page
	 * agrees with what approval seeds rather than counting every checkbox.
	 */
	steps: { done: number; total: number };
	/** Highlighted HTML per line, keyed by the code block's 0-based start line. */
	code: Record<string, string[]>;
	/**
	 * The caps the server enforces, so the page does not retype them: comment
	 * count, comment length, and quote length, from `feedback.ts`.
	 */
	limits: { comments: number; comment: number; quote: number };
	/** Whether the review may approve the plan (only the `plan` tool's `exit` flow). */
	canApprove: boolean;
	/**
	 * Who is looking: `owner` may approve, `reviewer` may only comment, and `viewer`
	 * may do neither — the page is a reader's, so it carries no control that writes.
	 */
	role: ReviewRole;
	/**
	 * The name a reviewer's link posts under, once it has been bound. Absent for the
	 * owner and for a reviewer that has not written yet, which is what tells the page
	 * whether its name control is still a choice.
	 */
	author?: string;
	/** A running share, so a reload re-renders the link the owner already minted. */
	share?: ShareState;
	/**
	 * The token this page carries, which the client echoes on every request: the owner's,
	 * or the reviewer link's that opened the page, so its stream and its posts answer as
	 * the role the page was served for.
	 */
	token: string;
	/**
	 * A short digest of the plan text the page rendered. It keys the unsaved draft a
	 * tab keeps for itself, so a reload restores the comments this writer has not
	 * saved yet, and a plan that changed underneath drops them instead.
	 */
	rev: string;
}

/** What one island build reads. */
export interface ReviewPayloadInput {
	/** The mount prefix the review answers under, e.g. `/plan/3f9c21aa`. */
	base: string;
	/** The plan's path as the user sees it (`~`-shortened): the title's fallback, and the page's own where. */
	path: string;
	/** The plan as stored, feedback markers included. */
	content: string;
	/** The section digests the previous review showed, so this page can mark what moved. */
	baseline?: readonly SectionDigest[];
	/** Who is asking; the role decides what the page offers. */
	caller: ReviewCaller;
	/** The token the request that asked for this page carried: the page's own credential. */
	token: string;
	/** Whether this review may approve the plan. */
	canApprove: boolean;
	/** The running share, read lazily: sharing can start after the page is first served. */
	share: () => ShareState | undefined;
}

/**
 * Build the island for one page request.
 *
 * The plan is read once, and the blocks, the comments, and the outline all come out of
 * that same parse: an annotation names a block from this read, so the island cannot mark
 * a comment onto a line the page never rendered.
 */
export function reviewPageData(input: ReviewPayloadInput): ReviewPageData {
	const { caller } = input;
	const role = caller.role;
	// Normalized the way the baseline is, so a block's digest here is the one the baseline
	// wrote: the page and the baseline must read the plan the same way, or every tabbed plan
	// would come back marked as changed. Not stripped, because the comments have to survive
	// for `readFeedback` to parse them.
	// The body, not the file: the promise block is the page's data — drawn as bands — and a
	// reader never sees YAML in the plan they are reviewing.
	const read = readFeedback(planBody(sanitizePlanText(input.content)));
	const current = read.body;
	const blocks = read.blocks;
	// Per-section change marks, each carrying its own section: the same shape the
	// terminal review renders, so a heading and its mark cannot be paired wrongly.
	const marks = changedSections(input.baseline, current);
	// Which blocks moved, in the document's own numbering: the page draws these, and a
	// section's shrinkage is the half of a diff a document cannot place in the flow.
	const blockMarks = blockChangeMarks(input.baseline, current);
	// The heading that names the page is the document, not one of its sections: the rail lists
	// what a reader can jump between below it. The same mark feeds both, so the header and the
	// list cannot disagree, and a plan whose only heading is its title has no rail at all.
	const titleMark = marks.find((mark) => mark.section.level === 1);
	const outline = marks.flatMap(({ section, changed }) =>
		section.title === "" || section.line === titleMark?.section.line
			? []
			: [
					{
						id: `s-${section.line}`,
						line: section.line,
						level: section.level,
						text: section.title,
						...(changed ? { changed: true } : {}),
						...(blockMarks.removed[section.line] === undefined ? {} : { removed: blockMarks.removed[section.line] }),
					},
				],
	);
	// The same step list approval seeds and the `steps` action indexes, so the page's
	// progress cannot disagree with the todo list.
	const stepList = extractPlanSteps(current);
	// Highlight code blocks once, at the boundary: the client copies only the tok-*
	// spans out of the server-escaped HTML.
	const code: Record<string, string[]> = {};
	for (const block of blocks) {
		if (block.kind !== "code") continue;
		const language = fenceLanguage(fenceInfo(block.lines[0] ?? ""));
		if (language) code[String(block.start)] = highlightLines(codeBody(block), language);
	}
	const record = readPlanDocument(input.content);
	return {
		base: input.base,
		// The document's own H1 reads better than the file-name slug, and the slug is
		// still the fallback for a plan that starts with something else.
		title: titleMark?.section.title || planTitle(basename(input.path)),
		path: input.path,
		blocks,
		...(blockMarks.starts.length === 0 ? {} : { changed: blockMarks.starts }),
		...(blockMarks.compared ? { blockMarks: true } : {}),
		annotations: read.annotations,
		// The plan's own list, so a page opened after a note was written shows it.
		fieldNotes: record.ok ? record.document.comments : [],
		outline,
		promise: record.ok
			? record.document.schema === 2
				? gapBands(record.document)
				: bands(record.document.promise)
			: [],
		steps: {
			done: stepList.filter((step) => step.status === "completed").length,
			total: stepList.length,
		},
		code,
		limits: { comments: MAX_ANNOTATIONS, comment: MAX_COMMENT_LENGTH, quote: MAX_QUOTE_LENGTH },
		token: input.token,
		role,
		// What the page keys this tab's unsaved draft on, and what every save posts back: the
		// revision this page rendered, computed the way the save guard computes it.
		rev: pageRevision(input.content),
		...(caller.name === undefined ? {} : { author: caller.name }),
		canApprove: role === "owner" && input.canApprove,
		share: role === "owner" ? input.share() : undefined,
	};
}
