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
 * column, so a page that renders prose sets `--pane-column` on its own class and every block inside
 * it starts on that column's left edge.
 *
 * A page with no rail gets `--single` and one column: the review's file view and its refusal are
 * pages without a list, and neither carries a branch of the shell for it.
 *
 * Every dynamic value is escaped; `doc.css` and the four slot bodies are compiled markup.
 *
 * Value-only, like every `lib/` module: the state is the caller's.
 */

import { escapeHtml } from "../../kernel/core/escape.ts";
import { type Html, raw } from "../../kernel/core/html.ts";
import {
	appHead,
	type AppHeadOptions,
	type PageFooterOptions,
	baseAttribute,
	docHead,
	pageFooter,
	widthWarning,
} from "./atoms.ts";

/** The document itself: the tab's title, the page's sheet, and its one `h1`. */
export interface PageFrameDoc {
	/** The browser tab's title, as `tabTitle` words it. */
	title: string;
	/** The page's sheet, composed by `pageSheet`. */
	css: Html;
	/** The mount prefix this page answers under; `""` for the origin's root. */
	base: string;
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
	/** What the band says when the rail folds, at maxWidth and below. */
	summary: Html;
	/** The page's own id for its fold, where a client toggles it at the fold width. */
	id?: string;
	/** The viewport width this page folds its rail at, and the page's rules for it. */
	maxWidth: number;
	own?: string;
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
	/** A page's own class on `<main>`, where its rules and its `--pane-column` live. */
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

/** The body: what must precede the shell, the rail, and the pane. */
export interface PageFrameBody {
	/** Markup that must land before the shell: a sprite, a noscript style, a live region. */
	before?: Html;
	/** The list beside the pane; absent for a page that is one document. */
	rail?: PageFrameRail;
	pane: PageFramePane;
}

/** The tail: the footer's one line, and everything the page puts after it. */
export interface PageFrameTail {
	footer: PageFooterOptions;
	/** The page's own tail: its key sheet, dialogs, JSON island and client. */
	after?: Html;
}

/** What a page hands the frame: four slots, and no envelope. */
export interface PageFrameOptions {
	doc: PageFrameDoc;
	head: AppHeadOptions;
	body: PageFrameBody;
	tail: PageFrameTail;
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

/**
 * One served page's document.
 *
 * The order is the document's: the skip link before anything focusable, the `h1` and the markup that
 * must precede the shell, then the header, the rail and the pane, then the footer and the page's own
 * tail. Nothing here is optional except the slots a page leaves out.
 */
export function pageFrame(options: PageFrameOptions): Html {
	const { doc } = options;
	const bodyClass = options.body.rail === undefined ? "bf-app__body bf-app__body--single" : "bf-app__body";
	return raw(`<!doctype html>
<html lang="en"${baseAttribute(doc.base)}>
<head>
${docHead({ title: doc.title, css: doc.css, base: doc.base })}
</head>
<body class="bf-app">
${widthWarning()}
<a class="skip" href="#${escapeHtml(options.body.pane.mainId)}">Skip to ${escapeHtml(options.body.pane.label)}</a>
${doc.heading ?? ""}
${options.body.before ?? ""}
${appHead(options.head)}
<div class="${bodyClass}">
${options.body.rail === undefined ? "" : railMarkup(options.body.rail)}
${paneMarkup(options.body.pane)}
</div>
${pageFooter(options.tail.footer)}
${options.tail.after ?? ""}
</body>
</html>
`);
}
