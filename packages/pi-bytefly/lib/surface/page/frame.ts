/**
 * The one document body a served page is.
 *
 * A page composes four slots — the document head, the head's rows, the body's rail and pane, and the
 * tail's footer and scripts — and this atom writes the envelope they sit in: the doctype, the skip
 * link, the page's `h1`, the markup that must precede the shell, `appHead`, `.bf-app__body` with its
 * rail and its pane, `pageFooter`, and whatever the page puts after the footer.
 *
 * The anatomy is the shell's (`lib/surface/web/shell.ts`), never a page's: the rail is
 * `.bf-app__sidebar` over `.bf-rail` (head, list, optional foot), the pane is `.bf-app__main.bf-pane`
 * with one optional head row over `.bf-pane__content`, and the content box is also the document's one
 * column: the kit gives it the pane's width, and a page that wants a measure caps it on its own
 * class, so every block inside starts on that column's left edge.
 *
 * A page with no rail gets `--single` and one column: the review's file view and its refusal are
 * pages without a list, and neither carries a branch of the shell for it.
 *
 * Every dynamic value is escaped; `doc.css` and the four slot bodies are compiled markup.
 *
 * Value-only, like every `lib/` module: the state is the caller's.
 */

import { escapeHtml } from "../../base/escape.ts";
import { type Html, raw } from "../../base/html.ts";
import {
	appHead,
	type AppHeadOptions,
	type PageFooterOptions,
	baseAttribute,
	docHead,
	pageFooter,
	widthWarning,
} from "./atoms.ts";

/** The document itself: the tab's title, the stylesheet path, and its one `h1`. */
export interface PageFrameDoc {
	/** The browser tab's title, as `tabTitle` words it. */
	title: string;
	/** The mount prefix this page answers under; `""` for the origin's root. */
	base: string;
	/** The same-origin stylesheet path; defaults to `${base}${PAGE_CSS_PATH}`. */
	styleHref?: string;
	/** The page's one `h1`, visible or `sr-only`. */
	heading?: Html;
}

/**
 * The rail: the list beside the pane.
 *
 * The head is the only chrome above the fold, so a filter or a count that scopes the list lives
 * there and survives the sidebar becoming a band; an action belongs in the head's control row
 * instead. The list is the box that scrolls; the foot sits under it and does not.
 */
export interface PageFrameRail {
	/** The list's accessible name, e.g. "Changed files". */
	label: string;
	/** What the band says when the rail folds: the shell's collapse, which the page's sheet states. */
	summary: Html;
	/** The page's own id for its fold, where a client toggles it at the fold width. */
	id?: string;
	/** Filters and counts, above the fold; absent for a rail that is only a list. */
	head?: Html;
	/** The page's rows. */
	list: Html;
	/** The page's foot: an outline, a key row, a finish block; absent for most pages. */
	foot?: Html;
}

/** The pane: the document, and its one optional row. */
export interface PageFramePane {
	/** The `<main>`'s id, which is also the skip link's target and the client's scroll box. */
	mainId: string;
	/** The pane's accessible name; the skip link reads `Skip to <label>`. */
	label: string;
	/** A page's own class on `<main>`, where its rules live. */
	mainClass?: string;
	/** One row above the document: a record's head, a breadcrumb trail. */
	head?: Html;
	/** The content box's id, for a client that reads into it. */
	contentId?: string;
	/** A page's own class on the content box — the document's, where the page's script writes into it. */
	contentClass?: string;
	/** The page's own units. */
	body: Html;
}

/**
 * The notes column: the third region, beside the pane, on a page that has one.
 *
 * A page with no aside writes the same markup it always did: the region is a slot, not a rule inside
 * the document, so a page that has nothing to put beside its document pays nothing for the others.
 * `head` is the only chrome above the fold, `list` is the box that scrolls, and `foot` sits under it
 * with the notes no block can hold any more.
 */
/**
 * The notes beside the pane: one region of its own, with no row that folds it.
 *
 * The rail folds to one row on a narrow window because a reader still needs the document; the notes
 * never do, because the shell's ladder gives them a column, then a raised column, then a bottom sheet,
 * each one always drawn. A summary field here would be markup no page supplies and no reader opens.
 */
export interface PageFrameAside {
	/** The client's own handle for the region, e.g. `review-notes`. */
	id: string;
	/** The region's accessible name. */
	label: string;
	/** The page's own chrome above the scroll box: a count, an action. */
	head?: Html;
	/** The page's rows. */
	list: Html;
	/** The page's foot: what belongs to no row, drawn once. */
	foot?: Html;
}

/** The body: what must precede the shell, the rail, the pane, and the notes beside it. */
export interface PageFrameBody {
	/** Markup that must land before the shell: a sprite, a noscript style, a live region. */
	before?: Html;
	/** The list beside the pane; absent for a page that is one document. */
	rail?: PageFrameRail;
	/** The notes beside the pane; absent for every page but the review. */
	aside?: PageFrameAside;
	pane: PageFramePane;
}

/** The tail: the footer's one line, and everything the page puts after it. */
export interface PageFrameTail {
	footer: PageFooterOptions;
	/** The page's own tail: its key sheet, dialogs, JSON island and client. */
	after?: Html;
}

/** What a page hands the frame: four slots, no envelope, and one shell rule it may not want. */
export interface PageFrameOptions {
	doc: PageFrameDoc;
	head: AppHeadOptions;
	body: PageFrameBody;
	tail: PageFrameTail;
	/**
	 * Whether the shell's narrow-width sentence is drawn. A page that takes its own narrow layout —
	 * the review, whose band and notes row are built for a phone — says no: the sentence names a
	 * width the page does not need.
	 */
	widthWarning?: boolean;
}

/** The rail's markup: the shell's sidebar, the kit's panel, and the page's three parts. */
function railMarkup(rail: PageFrameRail): Html {
	const head = rail.head === undefined ? "" : `\n<div class="bf-rail__head">${rail.head}</div>`;
	const foot = rail.foot === undefined ? "" : `\n<div class="bf-rail__foot">${rail.foot}</div>`;
	const id = rail.id === undefined ? "" : ` id="${escapeHtml(rail.id)}"`;
	return raw(`<details class="bf-app__sidebar"${id} open>
<summary class="bf-panel__summary">${rail.summary}</summary>
<aside class="bf-panel bf-rail" aria-label="${escapeHtml(rail.label)}">${head}
<div class="bf-rail__list">${rail.list}</div>${foot}
</aside>
</details>`);
}

/** The pane's markup: one optional head row over the document's one column. */
function paneMarkup(pane: PageFramePane): Html {
	const mainClass = pane.mainClass === undefined ? "" : ` ${pane.mainClass}`;
	const id = escapeHtml(pane.mainId);
	const head = pane.head === undefined ? "" : `\n<div class="bf-pane__head">${pane.head}</div>`;
	const contentId = pane.contentId === undefined ? "" : ` id="${escapeHtml(pane.contentId)}"`;
	const contentClass = pane.contentClass === undefined ? "" : ` ${pane.contentClass}`;
	return raw(`<main class="bf-app__main bf-pane${mainClass}" id="${id}" tabindex="-1" aria-label="${escapeHtml(pane.label)}">${head}
<div class="bf-pane__content bf-pane__column${contentClass}"${contentId}>${pane.body}</div>
</main>`);
}

/** The notes column's markup: one region, its head, its scroll box and its foot. */
function asideMarkup(aside: PageFrameAside): Html {
	const head = aside.head === undefined ? "" : `\n<div class="bf-aside__head">${aside.head}</div>`;
	const foot = aside.foot === undefined ? "" : `\n<div class="bf-aside__foot">${aside.foot}</div>`;
	return raw(`<aside class="bf-app__aside" id="${escapeHtml(aside.id)}" aria-label="${escapeHtml(aside.label)}">${head}
<div class="bf-aside__list">${aside.list}</div>${foot}
</aside>`);
}

/**
 * One served page's document.
 *
 * The order is the document's: the skip link before anything focusable, the `h1` and the markup that
 * must precede the shell, then the header, the rail and the pane, then the footer and the page's own
 * tail. Nothing here is optional except the slots a page leaves out.
 */
export function pageFrame(options: PageFrameOptions): Html {
	const { doc } = options;
	// The aside marks the body it needs; a page without one writes exactly the markup it always did.
	const bodyClass =
		options.body.aside !== undefined
			? "bf-app__body bf-app__body--notes"
			: options.body.rail === undefined
				? "bf-app__body bf-app__body--single"
				: "bf-app__body";
	return raw(`<!doctype html>
<html lang="en"${baseAttribute(doc.base)}>
<head>
${docHead({
	title: doc.title,
	base: doc.base,
	...(doc.styleHref === undefined ? {} : { styleHref: doc.styleHref }),
})}
</head>
<body class="bf-app">
${options.widthWarning === false ? "" : widthWarning()}
<a class="skip" href="#${escapeHtml(options.body.pane.mainId)}">Skip to ${escapeHtml(options.body.pane.label)}</a>
${doc.heading ?? ""}
${options.body.before ?? ""}
${appHead(options.head)}
<div class="${bodyClass}">
${options.body.rail === undefined ? "" : railMarkup(options.body.rail)}
${paneMarkup(options.body.pane)}
${options.body.aside === undefined ? "" : asideMarkup(options.body.aside)}
</div>
${pageFooter(options.tail.footer)}
${options.tail.after ?? ""}
</body>
</html>
`);
}
