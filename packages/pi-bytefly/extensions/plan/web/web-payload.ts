/**
 * The review page's island: every fact the browser renders, built from one read of the
 * plan.
 *
 * The page's markup is `web-page.ts` and its lifetime is `web/server.ts`; this module is the
 * data between them, so a fact the page grows — a per-block change mark, a count, a
 * flag — is added here and in one client module rather than inside the server's start
 * closure. Everything below is pure: the plan text, the baseline, and who is asking come
 * in, the island goes out.
 */

import { basename } from "node:path";
import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import type { InteractionLanguage } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import { fenceLanguage, highlightLines } from "@gavin-hu/pi-bytefly/lib/base/highlight.ts";
import { codeBody, fenceInfo, planBlocks, type PlanBlock } from "../blocks.ts";
import { beforeByBlock } from "../doc/diff.ts";
import { type BandLine } from "../doc/contract.ts";
import { sectionIdOf } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import {
	blockChangeMarks,
	pageRevision,
	planBody,
	type SectionDigest,
	sanitizePlanText,
	taskMarker,
} from "../doc/digest.ts";
import type { PlacedNote } from "../doc/notes.ts";
import { MAX_NOTE_LENGTH, MAX_NOTES, MAX_QUOTE_LENGTH } from "@gavin-hu/pi-bytefly/lib/record/plans/note.ts";
import type { ApprovalEffects } from "../types.ts";
import { planTitle } from "../plans.ts";
import { FILE_GROUPS, type Primitive, groupOf, primitiveFor, rowOf } from "../render/primitives.ts";
import { type ReviewSection, reviewModel } from "../review/model.ts";

import type { ReviewCaller, ReviewFrame, ReviewRole } from "../types.ts";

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
	/**
	 * How many content blocks the section holds, derived here so the rail never parses the plan.
	 *
	 * The rail draws a section's size as its row's height (card 1515), and a number the browser counted
	 * would be a second reading of the document; it is counted once, beside the blocks it counts.
	 */
	size?: number;
}

/** One block as the page is given it: its source range, and the drawing the server decided. */
export interface PageBlock extends PlanBlock {
	/**
	 * The section a note on this block is filed under: the id of the heading above it.
	 *
	 * Absent for a block above the first section — the plan's H1 and the preamble — because a note
	 * names a section, so the page draws no control there. It is the id rather than the heading, so a
	 * renamed heading moves the note with the section rather than orphaning it.
	 */
	section?: string;
	/** How the block's section is drawn, when it is a required section. */
	primitive?: Primitive;
	/** The cells a single-line block already spells — a claim and its proof, a mark and its path. */
	rowCells?: readonly [string, string];
	/** The plan's task box for a `## Verification` claim row: `unchecked` for `[ ]`, `checked` for `[x]`. */
	check?: "unchecked" | "checked";
	/**
	 * The head this row opens, when it is the first of a `## File changes` group.
	 *
	 * The count is the whole group's, read here rather than counted by the browser: the page draws the
	 * number it is handed, so a filtered view cannot make the head disagree with itself.
	 */
	group?: { mark: string; label: string; count: number };
	/**
	 * The blocks this one replaced, as the last review drew them.
	 *
	 * Blocks, not markup: two surfaces read one island, the client renders them through the same
	 * markdown half that draws the plan, and plan text never becomes HTML on its way to the page.
	 * Absent when the baseline carried no text, which is a page that draws today's mark and no diff.
	 */
	before?: PlanBlock[];
}

/** How much of a plan a machine can prove: the checks whose row names a command, and the rest. */
export interface ProofCounts {
	/** Checks a `— run:` line proves. */
	run: number;
	/** Checks a person judges at the close. */
	judged: number;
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
	/** The notes the plan carries, each with the line it is drawn under. */
	notes: PlacedNote[];
	/** Section outline, in document order. */
	outline: ReviewOutlineItem[];
	/**
	 * The gaps a reader meets before the work — the same lines the terminal review draws, from
	 * `bandRows()`. Empty when the plan is whole and declares nothing.
	 */
	promise: BandLine[];
	/**
	 * The rail's Proof fact, counted once where the promise is read.
	 *
	 * The page paints this field on the first request and on every repaint, so the server's HTML and the
	 * client's frame cannot word two different counts. A plan that names no check still names its proof:
	 * its steps' `— gate:` lines answer for it.
	 */
	proof: ProofCounts;
	/**
	 * The plan's step progress, from the same `extractPlanSteps` the approval and
	 * the `steps` action use: the `Steps` section when there is one, so the page
	 * agrees with what approval seeds rather than counting every checkbox.
	 */
	steps: {
		done: number;
		total: number;
	} /** Highlighted HTML per line, keyed by the code block's 0-based start line. */;
	code: Record<string, string[]>;
	/**
	 * The caps the server enforces, so the page does not retype them: how many notes one save may
	 * carry, how long one may be, and how much of a selection it may quote.
	 */
	limits: { notes: number; note: number; quote: number };
	/** Whether the review may approve the plan (only the `plan` tool's `present` flow). */
	canApprove: boolean;
	/** The page's own sentences, from the table this island was built with. */
	words?: PageWords;
	/** What approving would do, in the words the page's dialog draws: `approvalFacts`' input. */
	approval: ApprovalEffects;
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
	/**
	 * Which round of this review the island answers: the session's count when the page was built.
	 *
	 * The page compares it with the round a frame carries, which is how a parked page knows the
	 * reviewer's turn came back. The revision cannot answer that: a round's write lands in the plan's
	 * ledger, and `pageRevision` hashes the body alone.
	 */
	round: number;
}

/** What one island build reads. */
export interface ReviewPayloadInput {
	/** The mount prefix the review answers under, e.g. `/plan/3f9c21aa`. */
	base: string;
	/** The plan's path as the user sees it (`~`-shortened): the title's fallback, and the page's own where. */
	path: string;
	/** The plan as stored, feedback markers included. */
	content: string;
	/** Which round of this review the page is being built for; absent reads as the first. */
	round?: number;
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
	/** The chat's language, so the page's own words are the session's. Absent means English. */
	language?: InteractionLanguage;
	/**
	 * What approving would do, so the page words the same sentence the screen does.
	 *
	 * Absent on a review that cannot approve, and on one whose session keeps no todo list or goal to
	 * offer: the dialog then names the plan-mode change alone, which is the whole of what it knows.
	 */
	approval?: ApprovalEffects;
}

/**
 * Build the island for one page request.
 *
 * One call asks the model for what the plan says — the title, the sections the outline lists, the
 * gaps, the stored notes and the step counts — so the page cannot be a fourth reading of the same
 * document. Everything below that line is what the model is deliberately not: the blocks as the
 * page draws them (with the notes placed on the blocks they name), the
 * highlighted code, the per-block change marks the page paints, and the caps it enforces.
 */
export function reviewPageData(input: ReviewPayloadInput): ReviewPageData {
	const { caller } = input;
	const role = caller.role;
	// Normalized the way the baseline is, so a block's digest here is the one the baseline wrote: the
	// page and the baseline must read the plan the same way, or every tabbed plan would come back
	// marked as changed. The body, not the file: the ledger is the page's data, and a reader never sees
	// YAML in the plan they are reviewing.
	const current = planBody(sanitizePlanText(input.content));
	const blocks = planBlocks(current);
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
	// A section's size is the content blocks between its line and the next outline item's: the rail's
	// one fact about length, read from the blocks the island already carries. The heading at the
	// section's own line is its name rather than its content, so a `Files` section holding four files
	// says 4 and not 5 (#1723).
	outline.forEach((item, index) => {
		const until = outline[index + 1]?.line ?? Number.POSITIVE_INFINITY;
		item.size = blocks.filter(
			(block) => block.start > item.line && block.start < until && block.kind !== "blank",
		).length;
	});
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
		// The section a note written on this block is filed under: the heading above it, by the id the
		// ledger and a signature key on. A block above the first section files nothing.
		const section = sectionIdOf(titleAt(block.start));
		// The text the last review showed, by the block that replaced it: one pairing for the page,
		// over the body it is already drawing, so the diff and the marks read the same document.
		const before = replaced.get(block.start);
		const replacedField = before === undefined ? {} : { before };
		if (rule === undefined) return { ...block, ...replacedField, ...(section === undefined ? {} : { section }) };
		const rows = rule.kind === "claim-rows" || rule.kind === "by-mark";
		const row = rows && block.lines.length === 1 ? rowOf(block.lines[0] ?? "") : undefined;
		// A Verification line is a task item: the box is not part of the claim text, so it leaves the
		// first cell and the state travels beside the cells for the page to draw.
		const task = rule.kind === "claim-rows" && block.lines.length === 1 ? taskMarker(block.lines[0] ?? "") : null;
		const box = task === null || row === undefined ? null : /^\[[ xX]\]\s*/.exec(row.cells[0]);
		const cells: readonly [string, string] | undefined =
			row === undefined ? undefined : box === null ? row.cells : [row.cells[0].slice(box[0].length), row.cells[1]];
		const check: PageBlock["check"] =
			task === null || box === null ? undefined : task.checked ? "checked" : "unchecked";
		return {
			...block,
			...replacedField,
			...(section === undefined ? {} : { section }),
			primitive: rule.kind,
			...(cells === undefined ? {} : { rowCells: cells }),
			...(check === undefined ? {} : { check }),
		};
	});
	// The file section as an index: its rows are a set, not a sequence, so they are ordered by the mark
	// they carry and each group's first row names the group and how many rows it holds. Every row keeps
	// its own line and its own block, so a comment on a path still lands on that path.
	const ordered = fileGroups(pageBlocks, spans);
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
		blocks: ordered,
		...(blockMarks.starts.length === 0 ? {} : { changed: blockMarks.starts }),
		...(blockMarks.compared ? { blockMarks: true } : {}),
		// The plan's own notes, placed: a page opened after one was written draws it where it belongs.
		notes: model.notes,
		outline,
		promise: model.bands,
		// The one count behind the rail's Proof fact: the promise's checks, or the steps' gates when a
		// plan names none. The client paints this rather than reading the band a second time.
		proof: proofOf(model.promise, current),
		steps: { done: model.counts.done, total: model.counts.steps },
		code,
		limits: { notes: MAX_NOTES, note: MAX_NOTE_LENGTH, quote: MAX_QUOTE_LENGTH },
		token: input.token,
		role,
		// What the page keys this tab's unsaved draft on, and what every save posts back: the
		// revision this page rendered, computed the way the save guard computes it.
		rev: pageRevision(input.content),
		// The ask this island answers, kept beside `rev` and not the same fact: one says whether to
		// repaint, the other whether the reader's turn is back.
		round: input.round ?? 0,
		canApprove: role === "owner" && input.canApprove,
		// The page's own words, chosen once: the island carries them so the markup and the client read
		// one table, and a page cannot say two things about one control.
		...(input.language === undefined ? {} : { words: pageWords(input.language) }),
		// A page that cannot approve still carries the facts: the dialog is absent, and a viewer's page
		// says nothing it would have to take back.
		approval: input.approval ?? { steps: 0, judged: 0, setsGoal: false },
	};
}

/**
 * The page's sentences, in the chat's language.
 *
 * One table rather than a string per call site: a reader who is told which door approves and which one
 * refines must not meet one of them in another language, and a later string is a row here rather than a
 * literal somewhere in the markup.
 *
 * The boundary this wave draws is the page's *decisions* — the doors, the sentences under them, and the
 * role chip. The rail's captions and the client's status lines stay English, which is its own step.
 */
export interface PageWords {
	approve: string;
	refine: string;
	save: string;
	back: string;
	more: string;
	/** The mark's sentence: what a tab's unsent notes mean, read as the Save button's description. */
	unsaved: string;
	viewOnly: string;
	approveSentence: string;
	saveSentence: string;
	viewSentence: string;
}

const WORDS: Record<InteractionLanguage, PageWords> = {
	en: {
		approve: "Approve & run",
		refine: "Refine",
		save: "Save feedback",
		back: "Back to Pi",
		more: "More",
		unsaved: "Unsaved notes \u2014 save to file them.",
		viewOnly: "View only",
		approveSentence: "runs the plan and returns these comments; keeps planning.",
		saveSentence: "returns these comments to the plan and keeps planning.",
		viewSentence: "reading the plan in the browser. Open it again to keep up as the plan changes.",
	},
	zh: {
		approve: "批准并运行",
		refine: "修改",
		save: "保存反馈",
		back: "返回 Pi",
		more: "更多",
		unsaved: "笔记尚未保存。",
		viewOnly: "只读",
		approveSentence: "运行计划并带回这些评论；继续规划。",
		saveSentence: "把这些评论交回计划，并继续规划。",
		viewSentence: "在浏览器中阅读计划。再次打开即可跟上计划的变化。",
	},
};

/** The words a page draws, for the language it was served with. */
export function pageWords(language: InteractionLanguage): PageWords {
	return WORDS[language] ?? WORDS.en;
}

/**
 * The proof a plan declares, from the one reading that draws its checks (pure).
 *
 * A promise's `check` row is a claim and a `run` row at its index is its proof, which is the pairing
 * `promiseBand` draws a tick from. A plan that names no check still names its proof: every step ends
 * `— gate: <command | judged>`, and that line is the fallback here rather than a second count in the
 * client.
 */
function proofOf(promise: readonly BandLine[], body: string): ProofCounts {
	const checks = promise.filter((line) => line.kind === "check").length;
	if (checks > 0) {
		const run = new Set(
			promise.filter((line) => line.kind === "run" && line.index !== undefined).map((line) => line.index),
		).size;
		return { run, judged: checks - run };
	}
	const gates = (body.match(/\u2014 gate:/g) ?? []).length;
	const judged = (body.match(/\u2014 gate:\s*judged/g) ?? []).length;
	return { run: Math.max(0, gates - judged), judged };
}

/** The section that names the page: the document's H1, when it has one. */
function titleSection(sections: readonly ReviewSection[]): ReviewSection | undefined {
	return sections.find((section) => section.level === 1);
}

/** One heading's span: the title a block sits under, and the line it starts at. */
interface Span {
	title: string;
	line: number;
}

/**
 * The page's blocks with `## File changes` read as an index.
 *
 * A file row is a member of a set rather than a step in a sequence, and plans write their marks as they
 * come — this store's own plans interleave them — so the section's rows are ordered by the mark they
 * carry, stably, keeping the plan's order inside each group. Each group's first row then names the group
 * and its count; nothing else on the page moves, and no row leaves its own block, its line or the anchor
 * a comment on that path is stored against.
 */
function fileGroups(blocks: readonly PageBlock[], spans: readonly Span[]): PageBlock[] {
	const at = spans.findIndex((span) => sectionIdOf(span.title) === "files");
	if (at < 0) return [...blocks];
	const from = (spans[at] as Span).line;
	const until = spans[at + 1]?.line ?? Number.POSITIVE_INFINITY;
	// A row is a line that spells a mark and a path: the section's heading carries the same primitive and
	// is not one, and neither is the prose a hand-written section may keep above its list.
	const isRow = (block: PageBlock): boolean =>
		block.primitive === "by-mark" && block.rowCells !== undefined && block.start >= from && block.start < until;
	const slots = blocks.flatMap((block, index) => (isRow(block) ? [index] : []));
	const rankOf = (block: PageBlock | undefined): number => {
		const mark = block?.rowCells?.[0];
		const group = mark === undefined ? undefined : groupOf(mark);
		return group === undefined ? FILE_GROUPS.length : FILE_GROUPS.findIndex((entry) => entry.mark === group.mark);
	};
	// Stable: two rows of one mark keep the order the file wrote, and a mark with no group sorts last.
	const ranked = [...slots].sort((left, right) => rankOf(blocks[left]) - rankOf(blocks[right]) || left - right);
	const ordered = [...blocks];
	slots.forEach((slot, index) => {
		ordered[slot] = blocks[ranked[index] as number] as PageBlock;
	});
	const counts = new Map<string, number>();
	for (const slot of ranked) {
		const mark = (ordered[slot] as PageBlock).rowCells?.[0];
		const group = mark === undefined ? undefined : groupOf(mark);
		if (group !== undefined) counts.set(group.mark, (counts.get(group.mark) ?? 0) + 1);
	}
	let opened: string | undefined;
	for (const slot of slots) {
		const block = ordered[slot] as PageBlock;
		const mark = block.rowCells?.[0];
		const group = mark === undefined ? undefined : groupOf(mark);
		if (group === undefined || group.mark === opened) continue;
		opened = group.mark;
		ordered[slot] = { ...block, group: { mark: group.mark, label: group.label, count: counts.get(group.mark) ?? 1 } };
	}
	return ordered;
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

/**
 * One frame, as the bytes an event stream carries. A payload is one line, so this must not wrap.
 *
 * The frame is the island's other half: what the page renders, and what tells it there is something
 * to fetch. It carries the one fact that decides that — the revision for a plan, the comment count
 * for a comment — and never plan text, because the island stays the one contract.
 */
export function frameText(frame: ReviewFrame): string {
	return JSON.stringify(frame);
}

/**
 * A frame as the page reads it, from the payload an event carried.
 *
 * Answers `undefined` for anything this build does not know — an empty payload, another event name's
 * data, a kind a later build added — and the page then does nothing, which is the one safe answer for
 * a frame it cannot act on. A field it cannot trust is dropped rather than passed on: the page
 * compares these values, so a revision that is not a string or a count that is not a number leaves the
 * frame saying "something changed" without a claim it cannot keep.
 *
 * A bare kind is still read as that kind: a page loaded from a cached response, or a tab from before
 * this build, must refetch rather than throw — the old behaviour is never a broken one.
 *
 * This function and `frameIsNews` are spliced into a page's bundle, so they are JavaScript on their
 * own: no imports, no helper they do not carry.
 */
export function parseFrame(data: string | undefined): ReviewFrame | undefined {
	if (typeof data !== "string") return undefined;
	const text = data.trim();
	if (text === "") return undefined;
	if (text.charAt(0) !== "{") {
		if (text !== "plan" && text !== "comment" && text !== "closed") return undefined;
		return { kind: text };
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (!parsed || typeof parsed !== "object" || !("kind" in parsed)) return undefined;
	const kind = parsed.kind;
	if (kind !== "plan" && kind !== "comment" && kind !== "closed") return undefined;
	const frame: ReviewFrame = { kind };
	if ("round" in parsed && typeof parsed.round === "number" && Number.isFinite(parsed.round) && parsed.round >= 0) {
		frame.round = parsed.round;
	}
	if ("rev" in parsed && typeof parsed.rev === "string" && parsed.rev !== "") frame.rev = parsed.rev;
	if ("count" in parsed && typeof parsed.count === "number" && Number.isFinite(parsed.count) && parsed.count >= 0) {
		frame.count = parsed.count;
	}
	return frame;
}

/**
 * Whether a frame tells this page anything it does not already hold.
 *
 * The one rule about a frame that has to be true on both sides of the wire: a plan frame is news
 * unless the page already renders that revision, and a comment frame is news unless the page already
 * lists that many comments. A frame that omits its fact cannot say the page is current, so it is news;
 * a close is always news, because it is the page's last frame.
 *
 * A note another tab settles changes no comment's number and no word of the plan, so a page that
 * already lists the count is not re-read for it; the tab that settled it is the one that asked.
 *
 * The round comes first, because it is the one fact that is news about the *ask* rather than about the
 * document: a later round is a page's turn returning however little the plan moved, and a round the
 * page already holds is not news even when a revision it never read is named beside it.
 */
export function frameIsNews(frame: ReviewFrame, held: { rev: string; count: number; round?: number }): boolean {
	if (frame.kind === "closed") return true;
	// A page from before the round existed holds none, and every round it is then told of is later.
	if (frame.round !== undefined && frame.round > (held.round ?? -1)) return true;
	if (frame.kind === "plan") return frame.rev === undefined || frame.rev !== held.rev;
	return frame.count === undefined || frame.count !== held.count;
}

/** The codec as source, for the client bundle: a page parses the frame it is sent, and reads it. */
export const WEB_FRAMES_JS = [parseFrame, frameIsNews].map(pageSource).join("\n\n");
