/**
 * The review's document: the rail, the diff, and the review's own controls.
 *
 * The diff is drawn by `lib/diff` — the one renderer the page's diff uses — and
 * the page carries the review state as a JSON island; comments are painted by the
 * client from that island, so a comment body reaches the document as a
 * `textContent` write rather than as markup. Every file section names its path,
 * which is the anchor a comment's line number is read against.
 *
 * The shell is complete before the script runs: a slow frame shows the page it
 * read, not an empty one.
 */

import { renderDiffLines } from "../../../../lib/surface/diff/render.ts";
import type { DiffLine } from "../../../../lib/surface/diff/parse.ts";
import { HIGHLIGHT_PLAIN_NOTE } from "../../../../lib/base/highlight-scan.ts";
import { renderFileBody } from "../../../../lib/surface/page/file.ts";
import { detectLanguage } from "../../../../lib/base/highlight.ts";
import { escapeHtml } from "../../../../lib/base/escape.ts";
import { plural } from "../../../../lib/base/text.ts";
import { button, liveChip, reloadChip, tabTitle } from "../../../../lib/surface/page/atoms.ts";
import { renderPage, type PageView } from "../../shell/page.ts";
import { sheetFor } from "../../shell/keys.ts";
import { railHead, railRow as railRowOf } from "../../shell/rail.ts";
import { pageSheet } from "../../../../lib/surface/web/sheet.ts";
import type { ReviewSnapshot } from "../../diff/read.ts";
import type { Review, ReviewComment } from "../../comment/store.ts";
import { MAX_COMMENT_LENGTH, MAX_COMMENTS, MAX_QUOTE_LENGTH } from "../../comment/store.ts";
import { fileHref, newHref, reviewHref, wholeHref } from "../../transport/review/links.ts";
import type { DiffSide } from "../../../../lib/surface/diff/modes.ts";
import { type ReviewPreset, type ReviewScope, wireSide } from "../../diff/scope.ts";
import { compareControl } from "./compare.ts";
import { REVIEW_CSS, REVIEW_NARROW_PX } from "./styles.ts";
import { FILE_CLIENT_JS_PATH } from "./file-client.ts";
import { REVIEW } from "../../shell/views.ts";
import { wrapButton } from "../wrap.ts";
import { raw, type Html } from "../../../../lib/base/html.ts";

/** What the client is told about the page; the island carries it as one value. */
export interface ReviewData {
	/** The view's base inside the page, `/code/review`, as the page's own script reads it. */
	base: string;
	/** The page's write credential. */
	token: string;
	/** The review's id, or `""` before the first write. */
	id: string;
	scope: ReviewScope;
	/** The preset naming that scope, when one does. */
	preset?: ReviewPreset;
	rev: string;
	label: string;
	comments: ReviewComment[];
	reviewed: string[];
	/**
	 * How many files the scope holds — not how many this page draws. A focused page renders one
	 * file and still speaks for the whole scope, so the count cannot come from the rail's rows.
	 */
	files: number;
	limits: { comments: number; body: number; quote: number };
	/** The width the rail folds at, which is also where the page wraps unless the reader said no. */
	narrow: number;
	/** The footer's first clause, built from whatever commits the snapshot holds. */
	comparison: string;
}

/** One page render's inputs. */
export interface ReviewPageInput {
	/** The view's base inside the page, `/code/review`. */
	base: string;
	/** The repository's name, which the header shows. */
	repo: string;
	/** The repository's path, which the name's hover carries. */
	root: string;
	token: string;
	snapshot: ReviewSnapshot;
	/** The preset the page was opened by, when one names it; a pair a reader typed has none. */
	preset?: ReviewPreset;
	/**
	 * One file to draw, by root-relative path: the whole scope is still read and its
	 * fingerprint still covers every file, so a focused page and the full page accept each
	 * other's writes. An unknown path draws the whole scope rather than an error.
	 */
	file?: string;
	/**
	 * The pane's third mode: the selected file's whole text on one side, when the address asked for
	 * `whole` and named a file the comparison lists. Absent is the diff — the page's ordinary reading of
	 * a file, not a fallback: a mode nothing asked for draws nothing different.
	 */
	whole?: WholeBody;
	/**
	 * A refusal the address earned: the page still renders the review the reader is on, and one line
	 * says which comparison the address asked for and why it was not drawn (#1640).
	 */
	notice?: ReviewNotice;
	review?: Review;
}

/**
 * One file's whole text as the pane draws it: the side it was read on, and its rows.
 *
 * The side is data rather than decoration — the head names it and offers the other — because which
 * end of a comparison a reader is looking at changes what the lines mean, and the `from` side of a
 * deleted file is the only place its text still is.
 */
export interface WholeBody {
	side: DiffSide;
	lines: DiffLine[];
	/** The bytes are not text, so there is nothing to draw. */
	binary: boolean;
	/** The read hit its cap, so the file continues past the last line shown. */
	truncated: boolean;
	/** The file's whole line count; absent when the byte cap cut the read, so it is not known. */
	totalLines?: number;
	/** The sentence a side owes when it has no text to give, drawn where the body would be. */
	refusal?: string;
}

/** The word a side wears on the head: a commit's name, the index, or the tree. */
export function sideWord(side: DiffSide): string {
	if (side.kind === "rev") return side.ref;
	return side.kind === "index" ? "index" : "tree";
}

/** The other end of the comparison, which is the side the head offers beside the one it names. */
function otherSide(scope: ReviewScope, side: DiffSide): DiffSide {
	return wireSide(side) === wireSide(scope.from) ? scope.to : scope.from;
}

/**
 * The side the head offers: the same file on the other end of the comparison.
 *
 * A row of words rather than a control of its own — the mode is one line of the head, and the side is
 * the second half of it, so `whole · new` and `whole · main` are the same place twice.
 */
function sideLink(scope: ReviewScope, preset: ReviewPreset | undefined, rel: string, side: DiffSide): string {
	const other = otherSide(scope, side);
	const href = wholeHref(rel, scope, preset, { side: other });
	return ` · <a class="rv-file__side-link" href="${escapeHtml(href)}" title="Read this file on the other side">${escapeHtml(sideWord(other))}</a>`;
}

/**
 * The whole file in the kit's one numbered panel, drawn as the browse page draws a file.
 *
 * A file reads across the pane, so the mode draws it wrapped; the panel is absent when there are no
 * rows to draw, which is what a binary, an empty or a refused side leaves behind.
 */
function wholePanel(rel: string, whole: WholeBody): { html: string; plain: boolean } | undefined {
	if (whole.refusal !== undefined || whole.binary || whole.lines.length === 0) return undefined;
	return renderFileBody({ rel, lines: whole.lines.map((line) => line.text ?? "") }, { wrap: true });
}

/**
 * The sentences a whole file's state owes, in the order they are read.
 *
 * Binary, refused, truncated and empty are exclusive — a binary file has no lines, and an empty one is
 * never cut — so the four are one switch. A file that was drawn may add one more: the sentence a
 * highlight pass that ran out of steps earns.
 */
function wholeNotes(whole: WholeBody, plain: boolean): string[] {
	const notes: string[] = [];
	if (whole.refusal !== undefined) notes.push(whole.refusal);
	else if (whole.binary) notes.push("A binary file; there is no text to show.");
	else if (whole.truncated) {
		// A read cut at the byte cap knows how much it showed and not how much there is.
		if (whole.totalLines === undefined)
			notes.push(`Showing the first ${plural(whole.lines.length, "line")} of a larger file.`);
		else {
			const last = whole.totalLines === 1 ? "line" : "lines";
			notes.push(`Showing the first ${whole.lines.length} of ${whole.totalLines} ${last}.`);
		}
	} else if (whole.lines.length === 0) notes.push("This file is empty.");
	if (plain) notes.push(HIGHLIGHT_PLAIN_NOTE);
	return notes;
}

/** The sentence a refused switch leaves on the page it refused to leave. */
export interface ReviewNotice {
	/** The status the response answers with, so a client reading only the code still refuses. */
	status: number;
	title: string;
	message: string;
	/** What the address asked for, named for a reader: the comparison it did not get. */
	asked?: string;
}

/** The state a file wears in the rail and on its head. */
function fileState(rel: string, comments: readonly ReviewComment[], reviewed: ReadonlySet<string>): string {
	if (reviewed.has(rel)) return "reviewed";
	return comments.some((comment) => comment.rel === rel) ? "commented" : "new";
}

/** The word a file's own line says about its state. */
function stateWord(state: string): string {
	if (state === "reviewed") return "marked reviewed";
	// A file without a comment is not "unread": the page cannot know that. The `commented`
	// case never reaches here — a file with comments prints its count instead.
	return "no comment";
}

/** A comment count as words: the one number a row shows, and it says what it counts. */
function commentWords(count: number): string {
	return plural(count, "comment");
}

/**
 * What a row says about itself on its title, now that its own line does not spend one on the state.
 *
 * The count first, because it is the fact the row's paper cannot carry; the state second, and only
 * where the count would otherwise hide it. `stateWord`'s judgement survives in full — a file without
 * a comment is not "unread" — as the sentence a screen reader and a hover hear, rather than a third
 * line a reader sees. The client holds the same rule (`client.ts`'s `railNote`): a spliced body
 * cannot import, and the markup case and the browser case hold the two to one answer.
 */
function railNote(state: string, count: number): string {
	if (count === 0) return stateWord(state);
	return state === "reviewed" ? `${commentWords(count)}, marked reviewed` : commentWords(count);
}

/** A path split for the rail: its directory and its name. */
function splitPath(rel: string): { dir: string; name: string } {
	const cut = rel.lastIndexOf("/");
	return cut < 0 ? { dir: "", name: rel } : { dir: rel.slice(0, cut), name: rel.slice(cut + 1) };
}

/**
 * One rail row: the shared shape, filled with what a changed file knows.
 *
 * The row is `shell/rail.ts`'s. The state is the title's rather than a line's (#817), and a file
 * with no comments leaves the notes cell out rather than emptying it, so no row is taller for
 * having nothing to say.
 */
function railRow(
	file: ReviewSnapshot["files"][number],
	index: number,
	comments: readonly ReviewComment[],
	reviewed: ReadonlySet<string>,
): Html {
	const state = fileState(file.rel, comments, reviewed);
	const count = comments.filter((comment) => comment.rel === file.rel).length;
	const { dir, name } = splitPath(file.rel);
	return railRowOf({
		path: file.rel,
		kind: "change",
		state,
		mark: file.status,
		name,
		dir,
		// The cell is always drawn, and hidden when it has nothing to say: a client that sets its text
		// needs a box to set it on, and an empty one costs no line.
		notes: count === 0 ? "" : commentWords(count),
		meta: { add: file.add, del: file.del },
		href: `#rv-file-${index}`,
		current: index === 0,
		note: `${file.rel} — ${railNote(state, count)}`,
	});
}

/**
 * The way back from a focused page: the scope alone, never `?file=`, so the reader lands on
 * the review they were already in — the held page, its comments and its token — instead of a
 * page that still names the file. It is not a `.rv-rail` row: the client's rail helpers are
 * keyed on those, and a link among them that names no file would be counted as one.
 */
function backToAll(current: { scope: ReviewScope; preset?: ReviewPreset }, total: number): string {
	return `<p class="rv-side__back"><a class="bf-btn" id="rv-all-files" href="${escapeHtml(newHref(current.scope, current.preset))}">all ${plural(total, "file")}</a></p>`;
}

/** What one file's section needs: the review it is drawn in, and the state it wears. */
interface FileSectionInput {
	file: ReviewSnapshot["files"][number];
	index: number;
	comments: readonly ReviewComment[];
	reviewed: ReadonlySet<string>;
	scope: ReviewScope;
	preset?: ReviewPreset;
	/** Whether this page draws only this file, which decides where its whole-file link returns. */
	focused: boolean;
	/** Whether this is the page's last section, which is the one that carries the tail's room. */
	last: boolean;
	/** The page's token, so the whole-file link can hold the page it belongs to. */
	token: string;
	/** The pane's third mode, when this is the file it was asked for. */
	whole?: WholeBody;
}

/**
 * The line a whole-file link lands on when the page has no cursor to offer: the file's first changed
 * row.
 *
 * The client sharpens the link to the cursor as it moves (`client-place.ts`'s `syncViewFile`), so this
 * is the least the link can promise rather than the most: a stale link is imprecise, never wrong.
 */
function firstChangedLine(file: ReviewSnapshot["files"][number]): number | undefined {
	for (const line of file.lines) {
		if (line.kind !== "add" && line.kind !== "del") continue;
		const number = line.newNo ?? line.oldNo;
		if (number !== undefined) return number;
	}
	return undefined;
}

/** One file's head, its diff, the two notes a cap leaves, and — last — the room the tail needs. */
function fileSection(input: FileSectionInput): string {
	const { file, index, comments, reviewed, scope, preset, focused, last, token, whole } = input;
	const state = fileState(file.rel, comments, reviewed);
	const count = comments.filter((comment) => comment.rel === file.rel).length;
	const { dir, name } = splitPath(file.rel);
	// Where the whole file opens: the file's first changed row is the least the link can promise, and
	// the client sharpens it to the cursor as it moves (`syncViewFile`).
	const openAt = firstChangedLine(file);
	// The head's one act is the mode. A diff still opens the document beside it, which the pane's own
	// mode replaces when it takes the link over; a whole file offers the diff back, keeping the file.
	const act =
		whole === undefined
			? `<a class="bf-btn" href="${escapeHtml(fileHref(file.rel, scope, preset, token, { back: focused ? "focus" : String(index), ...(openAt === undefined ? {} : { line: openAt }) }))}" title="Read this file's whole text">view file</a>`
			: `<a class="bf-btn" href="${escapeHtml(newHref(scope, preset, file.rel))}" title="Back to this file's diff">diff</a>`;
	// The mode names itself and the side it is drawn on, and offers the other side beside it — the same
	// file twice, never another file.
	const mode =
		whole === undefined
			? ""
			: `  <span class="rv-file__mode">whole · ${escapeHtml(sideWord(whole.side))}${sideLink(scope, preset, file.rel, whole.side)}</span>`;
	const head = `<div class="rv-file__head">
  <span class="rv-file__mark" aria-hidden="true">${escapeHtml(file.status)}</span>
  <h2 class="rv-file__path"><span class="rv-file__dir">${escapeHtml(dir ? `${dir}/` : "")}</span>${escapeHtml(name)}</h2>${mode}
  <span class="rv-file__stats"><span class="rv-add">+${file.add}</span><span class="rv-del">−${file.del}</span></span>  <span class="rv-file__acts">
    ${act}
    <span class="bf-tag" data-count>${count === 0 ? "" : plural(count, "comment")}</span>
    <label class="rv-file__check"><input type="checkbox" data-reviewed="${escapeHtml(file.rel)}" aria-label="Mark ${escapeHtml(file.rel)} reviewed"${reviewed.has(file.rel) ? " checked" : ""}> reviewed</label>
  </span>
</div>`;
	const notes: string[] = [];
	let body = "";
	if (whole === undefined) {
		// The header already names the path and the stats, so the diff's own `diff --git`,
		// `index`, and `---`/`+++` lines are the page repeating itself.
		const rows = file.lines.filter((line) => line.kind !== "meta");
		if (file.unmerged) {
			notes.push('<p class="rv-file__note">This file is unmerged — resolve it in your tree, then reload the page.</p>');
		} else if (file.binary) {
			notes.push('<p class="rv-file__note">A binary or unreadable change; there is no text diff for it.</p>');
		} else if (rows.length === 0) {
			notes.push('<p class="rv-file__note">No text change is shown for this file.</p>');
		} else if (file.truncated) {
			notes.push(`<p class="rv-file__note">Showing the first ${rows.length} diff lines for this file.</p>`);
		}
		body = rows.length === 0 ? "" : diffPre(file.rel, rows);
	} else {
		const panel = wholePanel(file.rel, whole);
		notes.push(
			...wholeNotes(whole, panel === undefined).map(
				(sentence) => `  <p class="rv-file__note">${escapeHtml(sentence)}</p>`,
			),
		);
		body = panel?.html ?? "";
	}
	// The last section carries the room a row in the last screenful needs to reach the reading
	// line, whatever that section drew: a scope whose last file is binary, unmerged or empty would
	// otherwise leave the rows above it unable to reach the line the page places them on. It is the
	// section's own child, not a sibling, so the file stays `:last-child` — the bar's inset rule and
	// the cases that query it keep the box they measure (#930).
	const tail = last ? '\n<div class="rv-tail" id="rv-tail" aria-hidden="true"></div>' : "";
	return `<section class="rv-file" id="rv-file-${index}" data-path="${escapeHtml(file.rel)}" data-state="${state}">
${head}
${notes.join("\n")}
${body}${tail}
</section>`;
}

/**
 * The `<pre>` the diff is drawn in.
 *
 * One body for the classes the renderer's rules and the page's stylesheet both read, and for the
 * one `<code>` the rendered rows go inside: a second copy of the opening tag is how the class list
 * drifts from the rules that draw it. A whole file is not a diff and has its own body —
 * `lib/surface/page/file.ts` — so the two gutters this page draws are the comparison's only.
 */
function diffPre(rel: string, lines: DiffLine[]): string {
	const inner = renderDiffLines(lines, detectLanguage(rel));
	return `<pre class="bf-code bf-diff rv-diff" data-path="${escapeHtml(rel)}"><code>${inner}</code></pre>`;
}

/**
 * The footer's comparison clause: both shas when both ends name a commit, the label alone
 * otherwise. Never `undefined` — the absent form is a comparison with no commit at one end
 * (the index or the working tree), not a hole in the sentence.
 */
export function comparisonLine(snapshot: Pick<ReviewSnapshot, "label" | "fromSha" | "toSha">): string {
	if (snapshot.fromSha === undefined || snapshot.toSha === undefined) return snapshot.label;
	return `${snapshot.fromSha} → ${snapshot.toSha}`;
}

/** The island: the review as data, with `<` escaped so a body cannot end the script. */
export function reviewData(input: ReviewPageInput): ReviewData {
	return {
		base: input.base,
		token: input.token,
		id: input.review?.id ?? "",
		scope: input.snapshot.scope,
		...(input.preset === undefined ? {} : { preset: input.preset }),
		rev: input.snapshot.fingerprint,
		label: input.snapshot.label,
		comments: input.review?.comments ?? [],
		reviewed: input.review?.reviewed ?? [],
		files: input.snapshot.files.length,
		limits: { comments: MAX_COMMENTS, body: MAX_COMMENT_LENGTH, quote: MAX_QUOTE_LENGTH },
		narrow: REVIEW_NARROW_PX,
		comparison: comparisonLine(input.snapshot),
	};
}

/** The document, ready to serve. */
export function renderReviewPage(input: ReviewPageInput): string {
	const { base, snapshot } = input;
	const comments = input.review?.comments ?? [];
	const reviewed = new Set(input.review?.reviewed ?? []);
	const drafts = comments.filter((comment) => comment.state === "draft");
	const done = reviewed.size;
	const data = reviewData(input);
	const island = JSON.stringify(data).replaceAll("<", "\\u003c");
	const all = snapshot.files;
	const focused = input.file === undefined ? undefined : all.find((file) => file.rel === input.file);
	const files = focused === undefined ? all : [focused];
	// One selection, one mode: a whole body belongs to the file the page is focused on, so an address
	// whose file the comparison does not list draws the diff rather than a mode over nothing.
	const whole = focused === undefined ? undefined : input.whole;
	const stale = input.review !== undefined && input.review.rev !== snapshot.fingerprint;
	// One home per fact: the rail's head carries everything about files (shown/total, the totals and
	// how far the review has got), the footer carries only the comparison, and the draft count is on
	// the Send button. The facts zone is the page's state: the stream it follows, and the way out of a
	// page the tree moved under.
	const facts = `${liveChip({ id: "rv-live", label: "connecting…" })}${reloadChip({ title: "The diff moved — reload the page" })}`;
	// The control row is the page's actions and its mode: the six comparisons change what the pane
	// *is*, and a filter that narrows the rail inside it lives in the rail's head.
	const controls = `<div class="bf-app__group">
    ${String(compareControl({ scope: snapshot.scope, ...(input.preset === undefined ? {} : { preset: input.preset }) }))}
  </div>
  <div class="bf-app__actions">
    ${wrapButton({ id: "rv-wrap", pressed: false })}
    ${button({ label: "copy all", id: "rv-copy", title: "Copy every comment as Markdown" })}
    ${button({ label: `Send feedback ${drafts.length}`, variant: "primary", id: "rv-send", title: "Send these comments back to the session", attrs: { "data-count": String(drafts.length) } })}
  </div>`;
	const main =
		files.length === 0
			? `<div class="bf-empty"><p class="bf-empty__title">No changes in this scope.</p><p class="bf-empty__sub">Nothing differs between ${escapeHtml(snapshot.label)} and the tree. Switch the scope, or edit something first.</p></div>`
			: files
					.map((file, index) =>
						fileSection({
							file,
							index,
							comments,
							reviewed,
							scope: snapshot.scope,
							...(input.preset === undefined ? {} : { preset: input.preset }),
							focused: focused !== undefined,
							last: index === files.length - 1,
							token: input.token,
							...(whole === undefined ? {} : { whole }),
						}),
					)
					.join("\n");
	const omitted =
		snapshot.omitted > 0
			? `<p class="rv-banner" role="status"><b>${snapshot.omitted} more file${snapshot.omitted === 1 ? "" : "s"}</b> changed in this scope — the page lists the first ${all.length}. Review the rest in a narrower scope.</p>`
			: "";
	const banner = stale
		? `<p class="rv-banner" role="status"><b>The diff moved</b> since this review started — comments stay on the line they named.</p>`
		: "";
	// The rail's head is the shell's — one field, one strip, one count above the fold, on both
	// drawings. The diff answers All and Commented: every file in it is changed, so a Changed segment
	// would be a control that does nothing.
	const railHeadHtml = railHead({
		count: `${files.length} of ${all.length} files`,
		selected: "all",
		segments: ["all", "commented"],
		progress: `${done} of ${all.length} reviewed`,
	});
	// The rail's list. `rv-side-scroll` is the page's own padding inside the shell's list, and the box
	// that scrolls it is the shell's: a client walks up from a row to the ancestor whose overflow made
	// it a scroller (`railBox`), because the fold moves that box from the list to the sidebar.
	const railList = `<div class="rv-side-scroll">
        ${focused === undefined ? "" : backToAll({ scope: snapshot.scope, preset: input.preset }, all.length)}
        <div class="rv-side-head"><span>${focused === undefined ? "changed" : "changed in scope"}</span><span id="rv-totals">+${snapshot.insertions} −${snapshot.deletions}</span></div>
        <nav class="rv-files" id="rv-rail" aria-label="Changed files">${files.map((file, index) => railRow(file, index, comments, reviewed)).join("\n")}</nav>
        <p class="bf-note" id="rv-rail-empty" hidden><span id="rv-rail-empty-text"></span> <button type="button" class="bf-btn bf-btn--sm" id="rv-rail-clear">Clear filter</button></p>
      </div>`;
	const refused =
		input.notice === undefined
			? ""
			: `<p class="rv-banner rv-banner--refused" role="status"><b>${escapeHtml(input.notice.title)}</b> ${escapeHtml(input.notice.message)}${input.notice.asked === undefined ? "" : ` Asked for ${escapeHtml(input.notice.asked)}.`}</p>`;
	const paneBody = `${refused}
      <p class="rv-filter-note" id="rv-filter-note" hidden><span id="rv-filter-note-text"></span> <button type="button" class="bf-btn" id="rv-filter-clear">Clear</button></p>
      ${banner}
      <div class="rv-orphans" id="rv-orphans" hidden>
        <p class="rv-orphans__head" id="rv-orphans-head" role="status"></p>
        <div class="rv-orphans__list" id="rv-orphans-list"></div>
      </div>
      ${omitted}
      ${main}`;
	// The page's tail: the floating bar, the toast, the dialog, the key sheet, the island, the client.
	const after = `<div class="rv-selbar" id="rv-selbar" data-open="false" role="toolbar" aria-label="Selected lines">
  <span class="rv-selbar__ref" id="rv-selbar-ref"></span>
  <button type="button" class="bf-btn" id="rv-sel-comment">comment</button>
  <button type="button" class="bf-btn" id="rv-sel-copy" title="Copy as path:line">copy ref</button>
  <button type="button" class="bf-btn bf-btn--ghost" id="rv-sel-clear" title="Clear selection">×</button>
</div>

<div class="rv-toast" id="rv-toast" role="status"></div>

<div class="bf-dialog" id="rv-send-dialog" hidden>
  <div class="bf-dialog__panel" role="dialog" aria-modal="true" aria-labelledby="rv-send-title">
    <div class="bf-dialog__head"><h2 id="rv-send-title">Send comments to the session</h2><span class="bf-spacer"></span><button type="button" class="bf-btn" id="rv-send-close">Close</button></div>
    <div class="bf-dialog__body">
      <p class="bf-dialog__hint">They arrive as one message; the model reads them at its next turn. Nothing is written to your tree.</p>
      <div class="rv-dialog-list" id="rv-send-list"></div>
    </div>
    <div class="bf-dialog__actions">
      <button type="button" class="bf-btn" id="rv-send-cancel">Cancel</button>
      <button type="button" class="bf-btn bf-btn--primary" id="rv-send-confirm">Send to pi</button>
    </div>
  </div>
</div>

<script type="application/json" id="rv-data">${island}</script>
<script src="${escapeHtml(base)}${REVIEW.client}" defer></script>`;
	// The diff's page, as the frame consumes it: what it is about, and the regions it fills. The
	// locals above are built once and read here, so the view costs no second pass over the diff.
	const view: PageView<ReviewPageInput> = {
		id: REVIEW.id,
		heading: () => raw(`<h1 class="sr-only">review — a code review of ${escapeHtml(input.repo)}</h1>`),
		subject: () => ({ id: "rv-repo", label: input.repo, title: input.root }),
		facts: () => raw(facts),
		controls: () => raw(controls),
		rail: () => ({ label: "Changed files", summary: raw("Files"), head: railHeadHtml, list: raw(railList) }),
		pane: () => ({
			mainId: "rv-main",
			label: "diff",
			mainClass: "rv-main",
			contentId: "rv-diff",
			body: raw(paneBody),
		}),
		// The footer is text: the frame escapes it once.
		footer: () => raw(comparisonLine(snapshot)),
		tail: () => raw(after),
	};
	return String(
		renderPage(view, input, {
			title: tabTitle(REVIEW.id, input.repo, drafts.length > 0 ? plural(drafts.length, "draft") : undefined),
			base,
			css: pageSheet(REVIEW_CSS),
			keys: sheetFor(REVIEW.id),
			changed: snapshot.files.length,
			// The switch's own end leads back to this comparison, and to the file when one is drawn: leaving
			// for the tree and pressing Review again lands where the reader was (#1640).
			switchTo: { review: reviewHref(base, snapshot.scope, input.preset, focused?.rel) },
		}),
	);
}

/**
 * The document a review-served page without a rail renders: the file view, and a refusal.
 *
 * One envelope, because the two pages carry the same head, footer and one script, and neither
 * serves the key sheet. The zones the header and footer draw stay the page's own: what this
 * owns is the pair of facts those two pages must not disagree about — `keys: false` for a
 * sheet they do not include, and the file view's client, which is what makes the theme toggle
 * on either page a control that does something.
 */
export function renderReviewDocument(options: {
	base: string;
	/** The page's subject: the tab title's, the heading's, and the identity row's one label. */
	subject: string;
	/** The header's facts zone, as trusted markup. */
	facts: string;
	/** The footer's one line. */
	footer: string;
	/** The page's own control row, when it has one. */
	controls?: string;
	/** The page's main content, already markup. */
	main: string;
}): string {
	const { base, subject } = options;
	// The same frame, with no rail and no sheet: a document is a page of the same site, and only its
	// regions differ. A view that drew its own envelope here is how the two drawings drifted apart.
	const view: PageView<typeof options> = {
		id: REVIEW.id,
		sheet: false,
		heading: () => raw(`<h1 class="sr-only">review — ${escapeHtml(subject)}</h1>`),
		subject: () => ({ label: subject, title: subject }),
		facts: () => raw(options.facts),
		controls: () => raw(options.controls ?? ""),
		pane: () => ({
			mainId: "rv-main",
			label: "review",
			mainClass: "rv-document",
			body: raw(options.main),
		}),
		// Text, because the frame escapes it once.
		footer: () => raw(options.footer),
		tail: () => raw(`<script src="${escapeHtml(base)}${FILE_CLIENT_JS_PATH}" defer></script>`),
	};
	return String(
		renderPage(view, options, {
			title: tabTitle(REVIEW.id, subject),
			base,
			css: pageSheet(REVIEW_CSS),
			keys: [],
		}),
	);
}

/** The document a scope with no answer serves: the reason, and how to leave it. */
export function renderReviewProblem(base: string, title: string, message: string): string {
	return renderReviewDocument({
		base,
		subject: title,
		facts: "",
		footer: "review",
		main: `  <div class="bf-empty">
    <p class="bf-empty__title">${escapeHtml(title)}</p>
    <p class="bf-empty__sub">${escapeHtml(message)}</p>
    <p class="bf-empty__sub"><a href="${escapeHtml(base)}/new">Back to the review</a></p>
  </div>`,
	});
}
