/**
 * HTML shell for the browser plan review (pure string building).
 *
 * The page is intentionally inert: it carries no plan text in its markup and
 * no inline script. Everything the review needs travels in one JSON data
 * island (`<script type="application/json">`), and `/client.js` renders it
 * with DOM text nodes, so plan- and comment-authored text is never parsed as
 * HTML. The client is a module: it imports the kit it needs from `/kit/`, so
 * the page's script and the bodies it calls are fetched separately and both
 * under this page's base. `<` is escaped in the island so a plan containing
 * `</script>` cannot close the tag.
 *
 * It shares the Bytefly shell, components, and syntax colours with
 * `file-browse` through `lib/web`; the server sets the CSP header, and the
 * page loads only same-origin scripts and its same-origin stylesheet.
 */

import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { liveBadge, tabTitle } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { keysSheet, menu, outline } from "@gavin-hu/pi-bytefly/lib/surface/page/controls.ts";
import { tabStrip } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";
import { pageFrame } from "@gavin-hu/pi-bytefly/lib/surface/page/frame.ts";
import { approveDialog, confirmDialog, refineDialog } from "./web-confirm.ts";
import { reviewKeys } from "./web-keys.ts";
import { finishBlock, reviewFacts } from "./web-outline.ts";
import { pageWords, type ReviewPageData } from "./web-payload.ts";

// The island's two types live with the code that builds it (`web-payload.ts`); they are
// re-exported here because a page's data and the page's markup are read from the same
// imports in every caller, and two declarations of one island is how its halves drift.
export type { ReviewOutlineItem, ReviewPageData } from "./web-payload.ts";

/**
 * Render the review page for `data`. The markup is a fixed shell; the client
 * fills every dynamic field, so this function is the only place that needs the
 * JSON-island escaping.
 */
export function renderReviewPage(data: ReviewPageData): string {
	const island = JSON.stringify(data).replace(/</g, "\\u003c");
	// One table for the page's own words, chosen by the language the island was built with: a reader
	// meets each door and the sentence under it in one language, or in none of them.
	const words = data.words ?? pageWords("en");
	const hasOutline = data.outline.length > 0;
	// The panel is the reader's own: the comment count, and the plan's step progress, because
	// approval seeds it and a viewer is reading the same steps. The switch and the outline are
	// the plan's, so every role gets them.
	// The rail is one fold, not a head above a fold: a 1180-wide window used to spend 170px of its
	// band on chrome no reader could put away, so the head joined the outline inside the details.
	// The summary carries what the rail showed above it — the pressed view and both counts — which
	// is the row a shut band costs, and the chips are painted from `web-client.ts` beside the
	// rail's own facts. At the desk the summary is the kit's hidden element and the details is
	// open, so the rail is unchanged there.
	// The rail's three parts: the shell's head carries the facts and the switch (so the band keeps
	// them), the list is the outline, and the foot is the key row. The band's one row is the summary.
	const railHead = hasOutline
		? `<div class="bf-panel review-panel review-panel--head">
${reviewFacts(data)}
${tabStrip({
	mode: "filter",
	id: "review-view",
	label: "Show in the plan",
	caption: "Show in the plan",
	selected: "all",
	items: [
		{ label: "All", value: "all" },
		{ label: "Changed", value: "changed" },
		{ label: "Comments", value: "comments" },
	],
})}
<p class="review-note" id="review-note"><span id="review-note-view" aria-live="polite"></span> <span id="review-view-why" hidden></span></p>
</div>`
		: undefined;
	const railList = outline({
		title: "Sections",
		titleId: "outline-title",
		listId: "outline-list",
		className: "review-outline",
	});
	const band = `<span class="review-sections__name">Sections</span><span class="review-band"><span class="review-band__chip review-band__chip--view" id="band-view">All</span><span class="review-band__chip" id="band-steps"></span><span class="review-band__chip" id="band-comments">0</span></span>`;
	// The plan's own history, beside the plan's own name: a revision is a property of the file, and the
	// header carries the page's condition (#1740).
	const revChip = menu({
		id: "rev-menu",
		className: "review-rev bf-menu--left bf-menu--up",
		hidden: true,
		trigger: { id: "rev-open", label: "Compare with an earlier revision", text: "rev \u25be" },
		listId: "rev-list",
		items: null,
	});
	const isOwner = data.role === "owner";
	const isViewer = data.role === "viewer";
	const approveButton = data.canApprove
		? `
<button type="button" class="bf-btn bf-btn--primary" id="approve" data-keyshortcut="a">${words.approve}</button>`
		: "";
	// A viewer's page writes nothing, so it gets no save control of either kind — and the bar
	// itself is left out below when every control in it is absent.
	// The row's verbs are one ladder, strongest disposition first: run it, change it, send these
	// notes. Refine sits between approve and save for that reason, and it is the one a reader who
	// may only comment still gets — a direction needs no approval (#1685).
	const refineControl = isViewer
		? ""
		: `<button type="button" class="bf-btn" id="refine" data-keyshortcut="r"><span class="review-door__word">${words.refine}</span></button>`;
	// A tab's unsent notes are marked on the control that would send them, not spelled out in the
	// header chip: the mark belongs beside the verb it is about, and the sentence behind it is the
	// button's own description rather than a second thing a reader has to read (#1739).
	const saveControl = isOwner
		? `<button type="button" class="${data.canApprove ? "bf-btn" : "bf-btn bf-btn--primary"}" id="save" data-keyshortcut="s" aria-describedby="save-unsaved"><span class="review-save__dot" aria-hidden="true" hidden>\u25cf</span><span class="review-door__word">${words.save}</span></button><span class="sr-only" id="save-unsaved">${words.unsaved}</span>`
		: "";
	// Closing is the one action a phone puts behind a second control: the details is
	// transparent above 640 (see REVIEW_CSS), so the wide row keeps the button, and below it
	// the menu opens over the document instead of growing the header.
	const moreControl = isOwner
		? menu({
				id: "review-more",
				className: "review-more bf-menu--right",
				open: true,
				trigger: { label: words.more, text: words.more },
				items: [{ label: words.back, id: "cancel", attrs: { "data-keyshortcut": "Escape" } }],
			})
		: "";
	const controls = `${approveButton}${refineControl}${saveControl}${moreControl}`;
	// The row's left half: the section the reader is in, and — on a page a shared link opened, where
	// there are no verbs at all — whose it is. An owner above the first heading has nothing to say yet,
	// so the span fills on the client's first pass and the row keeps its actions alone until then.
	const where =
		hasOutline || isViewer
			? `<div class="bf-app__group review-where">${isViewer ? `<span class="review-where__role">${words.viewOnly}</span>` : ""}<span id="reading-section" aria-live="off"></span></div>`
			: "";
	// The kit owns the actions group, so the page writes the controls inside it rather than
	// styling its own row: `bf-app__actions` carries the right-end push that `controlsClass` used
	// to spell here.
	const actions = controls === "" ? "" : `<div class="bf-app__actions">${controls}</div>`;
	const row = `${where}${actions}`;
	// One name for the page, and one word: the tab and the lockup say `plan` for both roles. The role says
	// who is looking where it belongs — the row's left half, the finish block, the dialogs (#1738).
	const pageName = "plan";
	const tail = `${keysSheet(reviewKeys(data.role, data.canApprove))}
${isViewer ? "" : confirmDialog()}
${isViewer ? "" : refineDialog()}
${data.canApprove ? approveDialog(data.approval, data.notes.filter((placed) => placed.note.draft !== true).length) : ""}
<script type="application/json" id="review-data">${island}</script>
<script type="module" src="${data.base}/client.js"></script>`;
	return String(
		pageFrame({
			doc: {
				title: tabTitle(pageName, data.title),
				base: data.base,
				heading: raw(`<h1 class="sr-only">${escapeHtml(pageName)} — ${escapeHtml(data.title)}</h1>`),
			},
			// The review's own widths are below the shell's 860: its band, its notes row and its More
			// menu are a phone's layout, so the shell's "needs a wider window" sentence would be false.
			widthWarning: false,
			head: {
				product: pageName,
				subject: { id: "plan-title", label: data.title, title: data.path },
				facts:
					raw(`${liveBadge({ id: "review-state", label: "connecting\u2026", reloadTitle: isViewer ? "Reload to read the plan again" : "Reload to review the plan again" })}
<span class="bf-status" id="status"></span>
<p class="sr-only" id="review-announce" role="status" aria-live="polite"></p>`),
				controls: row === "" ? undefined : raw(row),
				identityClass: "review-bar",
				// The control row is the page's own row, and the page spends 2px of its padding here (#1708).
				controlsClass: "review-ctl",
			},
			body: {
				...(hasOutline
					? {
							rail: {
								id: "review-sections",
								label: "Plan sections",
								summary: raw(band),
								head: raw(railHead ?? ""),
								list: raw(railList),
								foot: raw(finishBlock(data.role, data.canApprove, words)),
							},
						}
					: {}),
				// The document's column is where the client writes; `bf-review` gives it the page's
				// measure and its gutter.
				pane: {
					mainId: "plan-main",
					label: "the plan",
					contentId: "plan",
					contentClass: "bf-review bf-md",
					body: raw(""),
				},
				aside: {
					id: "review-notes",
					label: "Notes",
					// A writer gets the column's own door: the reading line decides the block, so a note can be
					// written without hunting for the block's own control. A viewer's page has neither.
					head: raw(
						data.role === "viewer"
							? `<p class="review-notes__title">Notes <span id="notes-count">0</span><span id="notes-open"></span></p>`
							: `<p class="review-notes__title">Notes <span id="notes-count">0</span><span id="notes-open"></span> <button type="button" class="bf-btn" id="note-add">+ note</button></p>`,
					),
					list: raw(""),
					foot: raw(""),
				},
			},
			tail: { footer: { facts: `plan ${data.path}`, extra: raw(revChip) }, after: raw(tail) },
		}),
	);
}

/**
 * The review facts panel lives in `web-outline.ts`, beside the painter that fills it.
 */
