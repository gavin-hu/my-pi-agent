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
import { fenceLanguage, highlightLines } from "../../../lib/kernel/core/highlight.ts";
import { codeBody, fenceInfo, type PlanBlock } from "../blocks.ts";
import { beforeByBlock } from "../doc/diff.ts";
import { type BandLine } from "../doc/contract.ts";
import { blockChangeMarks, pageRevision, planBody, type SectionDigest, sanitizePlanText } from "../doc/digest.ts";
import {
	MAX_ANNOTATIONS,
	MAX_COMMENT_LENGTH,
	MAX_QUOTE_LENGTH,
	type PlanAnnotation,
	readFeedback,
} from "../feedback.ts";
import type { PlanComment } from "../ledger.ts";
import { planTitle } from "../plans.ts";
import { type Primitive, primitiveFor, rowOf } from "../render/primitives.ts";
import { type ReviewSection, reviewModel } from "../review/model.ts";

import type { ReviewCaller, ReviewRole } from "../types.ts";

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

/** One block as the page is given it: its source range, and the drawing the server decided. */
export interface PageBlock extends PlanBlock {
	/** How the block's section is drawn, when it is a required section. */
	primitive?: Primitive;
	/** The cells a single-line block already spells — a claim and its proof, a mark and its path. */
	rowCells?: readonly [string, string];
	/**
	 * The blocks this one replaced, as the last review drew them.
	 *
	 * Blocks, not markup: two surfaces read one island, the client renders them through the same
	 * markdown half that draws the plan, and plan text never becomes HTML on its way to the page.
	 * Absent when the baseline carried no text, which is a page that draws today's mark and no diff.
	 */
	before?: PlanBlock[];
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
	blocks: PageBlock[];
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
	 * The gaps a reader meets before the work — the same lines the terminal review draws, from
	 * `gapBands()`. Empty when the plan is whole.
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
	/** Whether the review may approve the plan (only the `plan` tool's `present` flow). */
	canApprove: boolean;
	/**
	 * Who is looking: `owner` may approve and write, and `viewer` may do neither — the
	 * page is a reader's, so it carries no control that writes.
	 */
	role: ReviewRole;
	/**
	 * The token this page carries, which the client echoes on every request, so its stream
	 * and its posts answer as the role the page was served for.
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
	/**
	 * The plan's words as that review showed them, so this page can draw what a block replaced.
	 *
	 * Both come from the branch's baseline entry: the digests say where it moved and this says what it
	 * said. Absent on a baseline an earlier build wrote, or one past the entry's text bound.
	 */
	baselineText?: string;
	/** Who is asking; the role decides what the page offers. */
	caller: ReviewCaller;
	/** The token the request that asked for this page carried: the page's own credential. */
	token: string;
	/** Whether this review may approve the plan. */
	canApprove: boolean;
}

/**
 * Build the island for one page request.
 *
 * One call asks the model for what the plan says — the title, the sections the outline lists, the
 * gaps, the stored notes and the step counts — so the page cannot be a fourth reading of the same
 * document. Everything below that line is what the model is deliberately not: the blocks as the
 * page draws them (with `readFeedback`'s markers intact, because an annotation names one), the
 * highlighted code, the per-block change marks the page paints, and the caps it enforces.
 */
export function reviewPageData(input: ReviewPayloadInput): ReviewPageData {
	const { caller } = input;
	const role = caller.role;
	// Normalized the way the baseline is, so a block's digest here is the one the baseline
	// wrote: the page and the baseline must read the plan the same way, or every tabbed plan
	// would come back marked as changed. Not stripped, because the comments have to survive
	// for `readFeedback` to parse them.
	// The body, not the file: the ledger is the page's data, and a
	// reader never sees YAML in the plan they are reviewing.
	const read = readFeedback(planBody(sanitizePlanText(input.content)));
	const current = read.body;
	const blocks = read.blocks;
	// One reading for every fact the page states. The display body is what the page draws, so the
	// model's section lines are the lines the page's blocks are numbered by.
	const model = reviewModel({
		content: input.content,
		display: current,
		...(input.baseline === undefined ? {} : { baseline: input.baseline }),
	});
	// Which blocks moved, in the document's own numbering: the page draws these, and the model's
	// sections already carry the shrinkage a document cannot place in its own flow.
	const blockMarks = blockChangeMarks(input.baseline, current);
	// What each of those replaced, when the baseline still holds the words: an empty answer for a
	// text that did not change, a baseline an earlier build wrote, or a plan past the entry's bound.
	const replaced =
		input.baselineText === undefined ? new Map<number, PlanBlock[]>() : beforeByBlock(input.baselineText, current);
	// The heading that names the page is the document, not one of its sections: the rail lists
	// what a reader can jump between below it. The same model feeds both, so the header and the
	// list cannot disagree, and a plan whose only heading is its title has no rail at all.
	const heading = titleSection(model.sections);
	const outline = model.sections.flatMap((section) =>
		section.title === "" || section.line === heading?.line ? [] : [outlineItem(section)],
	);
	// What each block is drawn as, and the cells a single line already spells. The page is a drawer of
	// the fields it is handed and parses no plan text, so the decision travels with the data: computed
	// once, from the section the block sits under. A block of more than one line never becomes a row,
	// because a comment anchored to it would move onto the line the cells were not read from.
	const spans = model.sections.map((section) => ({ title: section.title, line: section.line }));
	const titleAt = (start: number): string => {
		let title = "";
		for (const span of spans) {
			if (span.line > start) break;
			title = span.title;
		}
		return title;
	};
	const pageBlocks: PageBlock[] = blocks.map((block) => {
		const rule = primitiveFor(titleAt(block.start));
		// The text the last review showed, by the block that replaced it: one pairing for the page,
		// over the body it is already drawing, so the diff and the marks read the same document.
		const before = replaced.get(block.start);
		const replacedField = before === undefined ? {} : { before };
		if (rule === undefined) return { ...block, ...replacedField };
		const rows = rule.kind === "claim-rows" || rule.kind === "by-mark";
		const row = rows && block.lines.length === 1 ? rowOf(block.lines[0] ?? "") : undefined;
		return { ...block, ...replacedField, primitive: rule.kind, ...(row === undefined ? {} : { rowCells: row.cells }) };
	});
	// Highlight code blocks once, at the boundary: the client copies only the tok-*
	// spans out of the server-escaped HTML.
	const code: Record<string, string[]> = {};
	for (const block of blocks) {
		if (block.kind !== "code") continue;
		const language = fenceLanguage(fenceInfo(block.lines[0] ?? ""));
		if (language) code[String(block.start)] = highlightLines(codeBody(block), language);
	}
	return {
		base: input.base,
		// The document's own H1 reads better than the file-name slug, and the slug is
		// still the fallback for a plan that starts with something else.
		title: heading?.title || planTitle(basename(input.path)),
		path: input.path,
		blocks: pageBlocks,
		...(blockMarks.starts.length === 0 ? {} : { changed: blockMarks.starts }),
		...(blockMarks.compared ? { blockMarks: true } : {}),
		annotations: read.annotations,
		// The plan's own list, so a page opened after a note was written shows it.
		fieldNotes: model.comments,
		outline,
		promise: model.gaps,
		steps: { done: model.counts.done, total: model.counts.steps },
		code,
		limits: { comments: MAX_ANNOTATIONS, comment: MAX_COMMENT_LENGTH, quote: MAX_QUOTE_LENGTH },
		token: input.token,
		role,
		// What the page keys this tab's unsaved draft on, and what every save posts back: the
		// revision this page rendered, computed the way the save guard computes it.
		rev: pageRevision(input.content),
		canApprove: role === "owner" && input.canApprove,
	};
}

/** The section that names the page: the document's H1, when it has one. */
function titleSection(sections: readonly ReviewSection[]): ReviewSection | undefined {
	return sections.find((section) => section.level === 1);
}

/** One outline row: what a reader jumps to, and what the rail says about it. */
function outlineItem(section: ReviewSection): ReviewOutlineItem {
	return {
		id: `s-${section.line}`,
		line: section.line,
		level: section.level,
		text: section.title,
		...(section.changed ? { changed: true } : {}),
		...(section.removed === undefined ? {} : { removed: section.removed }),
	};
}
