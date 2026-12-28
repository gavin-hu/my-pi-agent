/**
 * The page: one frame, drawn once, for both drawings.
 *
 * `pageFrame` and `appHead` were already the kit's, and both drawings called them — each assembling
 * its own head, its own facts, its own controls, its own rail and its own tail. Two envelopes over
 * one idea, which is why the tree's tab read `browse` and the diff's `review`, why only one page had
 * an `h1`, and why the fold came in two sizes.
 *
 * This module is the one caller. A view says what it is *about* — its subject, the facts under it,
 * the actions it adds, the rows in its rail, the body of its pane, and the overlays it needs — and
 * the frame says where those go. The switch between the views is the frame's, not a view's: a page
 * that could draw its own switch could also forget the other one.
 *
 * Nothing here knows what a listing or a diff is; the two views do, and they are the only things a
 * change to a drawing touches.
 */

import { raw, type Html } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { keysSheet, type KeyHint } from "@gavin-hu/pi-bytefly/lib/surface/page/controls.ts";
import { tabStrip } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";
import { pageFrame } from "@gavin-hu/pi-bytefly/lib/surface/page/frame.ts";
import { CODEBASE, LANDING_PATH, switchHref, VIEWS, type View } from "./views.ts";

/** What a view names itself by, in the identity row. */
export interface PageSubject {
	/** The `id` the identity's own line carries, when a suite or a client reads it. */
	id?: string;
	/** The word the subject prints. */
	label: string;
	/** The full subject, for a hover and for assistive tech. */
	title: string;
}

/** The rail a view asks for: its name, its head, its rows, and the foot only a diff has. */
export interface PageRail {
	/** The word the aside is announced by: the tree's entries, the diff's changed files. */
	label: string;
	/** The word on the rail's disclosure. */
	summary: Html;
	/** The filter row: the field, the strip and the count. */
	head?: Html;
	/** The rows, already drawn by `shell/rail.ts`. */
	list: Html;
	/** A foot under the list — the diff's progress lives there. */
	foot?: Html;
}

/** The pane a view asks for. */
export interface PagePane {
	/** The id the skip link lands on, and the box a client scrolls. */
	mainId: string;
	/** The word a screen reader announces for the landmark. */
	label: string;
	/** The page's own class on the pane, when it has one. */
	mainClass?: string;
	/** The id the pane's column carries, when a client scrolls it by name. */
	contentId?: string;
	/** A sticky head above the body. */
	head?: Html;
	/** The body itself. */
	body: Html;
}

/** One view, as the frame consumes it. */
export interface PageView<Input> {
	/** Which row of the table this is. */
	id: View["id"];
	/** The `h1` a document owes: one per page, and the frame never writes it for a view. */
	heading(input: Input): Html;
	/** What the identity row says this page is about. */
	subject(input: Input): PageSubject;
	/** The facts under the subject: the branch, the change count, the live state, the reload. */
	facts(input: Input): Html;
	/** The view's own actions, after the switch. */
	controls(input: Input): Html;
	/**
	 * Markup that must precede the shell — a sprite, a live region, a no-script rule set. It sits
	 * where the frame puts the rail, so a page's invisible furniture stays out of its regions.
	 */
	before?(input: Input): Html;
	/** The page's own class on the control row, when it has one. */
	controlsClass?: string;
	/** Whether the page serves the key sheet; absent means it does. A no-rail document does not. */
	sheet?: boolean;
	/** The rail, or nothing when the view has none (the diff's file view). */
	rail?(input: Input): PageRail;
	/** The pane. */
	pane(input: Input): PagePane;
	/** The footer's line: where the content came from. */
	footer(input: Input): Html;
	/** The overlays after the footer — the island, the dialogs, the script. */
	tail?(input: Input): Html;
}

/** What every view's input shares, and what the frame owns rather than a view. */
export interface PageFrameInput {
	/** The document's title. */
	title: string;
	/** The prefix every URL on the page is built from. */
	base: string;
	/** The same-origin stylesheet path; defaults to `${base}${PAGE_CSS_PATH}`. */
	styleHref?: string;
	/** The keys this view answers, from `shell/keys.ts`. */
	keys: readonly KeyHint[];
	/** The change count the switch prints on the review's end; absent when nothing is changed. */
	changed?: number;
	/**
	 * The address a view's own end of the switch leads to, when the page is a place inside it.
	 *
	 * Absent is the table's door — `/code/browse`, `/code/review` — which is right for a view with no
	 * place of its own. A page that *is* a place hands the address of that place, so leaving for the
	 * other drawing and coming back lands where the reader was rather than at the top (#1640).
	 */
	switchTo?: Partial<Record<View["id"], string>>;
}

/**
 * The switch: both views, one of them current, each a link.
 *
 * It is the frame's because it is the page's — a view that drew its own switch could forget the
 * other one, and a reader who is in the tree would have no way back to the diff. The change count
 * rides the review's end, so the switch also says how much there is to read; and a view that is a
 * place inside itself overrides its own end, so the switch carries the reader's place (#1640).
 */
function switchStrip(input: PageFrameInput, current: View["id"]): Html {
	return tabStrip({
		mode: "links",
		id: "cb-view",
		label: "View",
		selected: current,
		items: VIEWS.map((view) => ({
			label: view.label,
			value: view.id,
			href: input.switchTo?.[view.id] ?? switchHref(view),
			...(view.id === "review" && input.changed !== undefined && input.changed > 0
				? { count: String(input.changed) }
				: {}),
		})),
	});
}

/**
 * The landing decision, as the one tag the frame writes for it.
 *
 * Every served page carries `script-src 'self'`, so an inline script never runs — the decision is a
 * served file (`LANDING_PATH`, answered by the page's router), and it is **not** deferred: a deferred
 * script paints the tree first and replaces it a frame later, which is the wrong-view paint this
 * exists to prevent. A parser-blocking script before the page's own content is the one place that is
 * genuinely before paint.
 */
function landingTag(base: string): Html {
	return raw(`<script src="${escapeHtml(base)}${LANDING_PATH}"></script>`);
}

/**
 * Draw the page.
 *
 * One `pageFrame` call, one `appHead` inside it, one `h1`, one footer with the id a client reads, and
 * the two regions the views fill. The switch leads the controls so every page has the same way out.
 */
export function renderPage<Input>(view: PageView<Input>, input: Input, frame: PageFrameInput): Html {
	const rail = view.rail?.(input);
	const pane = view.pane(input);
	const shown = switchStrip(frame, view.id);
	return pageFrame({
		doc: {
			title: frame.title,
			base: frame.base,
			...(frame.styleHref === undefined ? {} : { styleHref: frame.styleHref }),
			heading: view.heading(input),
		},
		head: {
			product: CODEBASE.label,
			subject: view.subject(input),
			facts: view.facts(input),
			...(view.controlsClass === undefined ? {} : { controlsClass: view.controlsClass }),
			...(view.sheet === false ? { keys: false } : {}),
			// The switch first, then the view's own actions: a reader's way between drawings does not
			// move because one drawing has more buttons than the other.
			controls: raw(`<div class="bf-app__group">${shown}</div>${String(view.controls(input))}`),
		},
		body: {
			// The landing first: it runs while the body is still being parsed, so the address it chooses is
			// the address the document is read at.
			before: raw(`${landingTag(frame.base)}${view.before === undefined ? "" : String(view.before(input))}`),
			...(rail === undefined
				? {}
				: {
						rail: {
							label: rail.label,
							summary: rail.summary,
							// The frame owns the boxes around the rail's parts and the pane's row, so a view hands
							// its markup, not a wrapper: a view that wrapped too drew two `bf-rail__foot`s.
							...(rail.head === undefined ? {} : { head: rail.head }),
							list: rail.list,
							...(rail.foot === undefined ? {} : { foot: rail.foot }),
						},
					}),
			pane: {
				mainId: pane.mainId,
				label: pane.label,
				...(pane.mainClass === undefined ? {} : { mainClass: pane.mainClass }),
				...(pane.contentId === undefined ? {} : { contentId: pane.contentId }),
				...(pane.head === undefined ? {} : { head: pane.head }),
				body: pane.body,
			},
		},
		tail: {
			footer: { facts: String(view.footer(input)), factsId: "cb-facts" },
			after: raw(
				`${view.sheet === false ? "" : keysSheet(frame.keys)}${view.tail === undefined ? "" : String(view.tail(input))}`,
			),
		},
		// Both drawings fold at 900 and stack below it — the rail becomes a band and the header gives up
		// its line — so the shell's "needs a device width above 860px" sentence describes nothing a
		// reader can act on here (#1640).
		widthWarning: false,
	});
}
