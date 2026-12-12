/**
 * The shell: two header rows over a body, one gutter, and the two media answers it ships.
 *
 * Held apart from `web-chrome.test.ts`, which had reached its 400-line bar: the shell is the half
 * the next work extends — the collapse and the narrow header are one body each, and the
 * container-query successor touches this file rather than the atoms. What is left there is the
 * markup the shell holds, the live line's painter, and the grammar of the kit's own parts.
 */

import { describe, expect, test } from "bun:test";
import { WEB_MEDIA_CSS } from "./media.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import {
	SIDEBAR_COLLAPSE_MAX,
	WEB_NOTES_CSS,
	WEB_NOTES_ROWS_CSS,
	WEB_SHELL_CSS,
	collapsedShell,
	narrowShell,
	narrowWarning,
} from "./shell.ts";
import { WEB_THEME_CSS } from "./tokens.ts";
import { WIDTH_WARNING_TEXT } from "../page/atoms.ts";
import { rule } from "../../../../../test/helpers/web-classes.ts";

describe("the shell's two rows", () => {
	test("warns below the collapse it speaks for, and stays quiet at the collapse itself", () => {
		// 859.98 and not 860: `max-width` is inclusive, and a window exactly at the collapse is not
		// narrower than it. The number in the sentence is one a reader is meant to reach.
		expect(narrowWarning(SIDEBAR_COLLAPSE_MAX)).toContain(`@media (max-width:${SIDEBAR_COLLAPSE_MAX - 0.02}px)`);
		expect(narrowWarning(860)).toContain("@media (max-width:859.98px){.bf-app__width-warning{display:block}}");
		// Hidden until then, and painted in the kit's warning tone rather than a colour of its own.
		expect(WEB_SHELL_CSS).toContain(".bf-app__width-warning{display:none");
		expect(WEB_SHELL_CSS).toContain("background:var(--search-soft)");
	});

	test("says the width its own warning fires at, and derives it", () => {
		// One floor, two statements: the query is the collapse minus two hundredths, and the sentence
		// every served page prints is the collapse itself. A literal in either half is the drift the
		// browser case in `file-browse` closed (#1496), held here without needing a browser.
		expect(WIDTH_WARNING_TEXT).toContain(`${SIDEBAR_COLLAPSE_MAX}px`);
		expect(narrowWarning(SIDEBAR_COLLAPSE_MAX)).toContain(`max-width:${SIDEBAR_COLLAPSE_MAX - 0.02}px`);
	});

	test("draws identity over controls, with a plain rule between and under them", () => {
		for (const selector of [".bf-app__id{", ".bf-app__rule{", ".bf-app__ctl{", ".bf-app__foot{"]) {
			expect(WEB_SHELL_CSS, selector).toContain(selector);
		}
		// A separator is a hairline in the border role, never a coloured segment: the signature
		// rule has two homes — the mark and a record — and a header separator is neither.
		expect(rule(WEB_SHELL_CSS, ".bf-app__rule{")).toBe(".bf-app__rule{height:1px;background:var(--border)");
		expect(rule(WEB_SHELL_CSS, ".bf-app__head{")).toContain("border-bottom:1px solid var(--border)");
		expect(rule(WEB_SHELL_CSS, ".bf-app__id{")).toContain("min-height:52px");
		expect(WEB_SHELL_CSS).not.toContain("linear-gradient");
		// The old bar retired: a page's own controls are the header's second row, not a third
		// strip between the header and the content.
		expect(WEB_SHELL_CSS).not.toContain(".bf-app__bar");
		expect(WEB_MEDIA_CSS).toContain(
			".bf-app__head,.bf-app__sidebar,.bf-app__foot,.bf-gauge,.skip,.bf-dialog{display:none!important}",
		);
	});

	test("draws the header's zones and the live line's parts", () => {
		for (const selector of [".bf-app__facts{", ".bf-app__chrome{", ".bf-app__chrome .bf-btn:hover{"]) {
			expect(WEB_SHELL_CSS, selector).toContain(selector);
		}
		for (const selector of [
			".bf-live{",
			".bf-live__glyph{",
			".bf-live__text{",
			".bf-reload{",
			".bf-reload:hover{",
			".bf-footer__facts{",
		]) {
			expect(WEB_COMPONENTS_CSS, selector).toContain(selector);
		}
	});

	test("takes the control row's height from its padding and its rhythm from three groups", () => {
		// 12 inside a role, 24 between roles: the switch, the meter and the prompt line are
		// three groups, so the gap carries the first step and the group's margin the second.
		expect(WEB_SHELL_CSS).toContain(
			".bf-app__ctl{display:flex;align-items:baseline;gap:var(--space-3);flex-wrap:wrap;padding:5px var(--space-6)}",
		);
		expect(WEB_SHELL_CSS).toContain(".bf-app__group{display:flex;align-items:baseline;gap:var(--space-3)");
		expect(WEB_SHELL_CSS).toContain(".bf-app__group+.bf-app__group{margin-left:var(--space-3)}");
		// The actions group is its own class rather than a second `.bf-app__group`, because the sibling
		// margin above wins at equal specificity and would re-own a push the row makes (#827).
		expect(WEB_SHELL_CSS).toContain(".bf-app__actions{display:flex;align-items:center;gap:var(--space-2)");
		expect(WEB_SHELL_CSS).toContain("margin-left:auto}");
		// The filter's push to the row's right end is the row's rule, not the field's: a filter in a
		// panel is a field at its own width, and the narrow counterpart below is the same variant (#830).
		expect(WEB_SHELL_CSS).toContain(".bf-app__ctl .bf-field--filter{margin-left:auto}");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-field--filter{width:15rem;margin-left:auto}");
	});

	test("runs every row of the shell on one gutter, at the viewport's width", () => {
		// The mark, the lane heads, the prompt's right edge and the footer are meant to land on
		// the same two verticals, so one rule pads all four and nothing centres a column.
		expect(WEB_SHELL_CSS).toContain("@media (min-width:1440px){");
		expect(WEB_SHELL_CSS).toContain(
			".bf-app__id,.bf-app__ctl,.bf-app__main,.bf-app__foot{padding-left:var(--space-7);padding-right:var(--space-7)}",
		);
		for (const selector of [".bf-app__id{", ".bf-app__ctl{", ".bf-app__main{", ".bf-app__foot{"]) {
			expect(rule(WEB_SHELL_CSS, selector), selector).toContain("var(--space-6)");
			expect(rule(WEB_SHELL_CSS, selector), selector).not.toContain("max-width");
		}
		expect(WEB_SHELL_CSS).not.toContain("margin:0 auto");
	});

	test("sends a long subject to a row of its own when the identity row runs out", () => {
		// A served root can be deeper than the identity row is wide: the subject takes the row
		// rather than squeezing the facts beside it into unreadable slivers.
		expect(WEB_SHELL_CSS).toContain(`@media (max-width:${SIDEBAR_COLLAPSE_MAX}px){`);
		expect(WEB_SHELL_CSS).toContain(".bf-app__id .bf-context--subject{flex:1 1 100%}");
		// The subject is also the splitter, and the one label whose head is cut: cutting the
		// end kept only `Users/gavin/Repositories/Github/` and lost the folder being read.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-context--subject{flex:1 1 auto;direction:rtl;text-align:left");
		expect(WEB_COMPONENTS_CSS).not.toContain("direction:ltr");
	});

	test("collapses the sidebar at the width the page asks for, its rules inside the query", () => {
		const shell = collapsedShell(900, ".page-rule{color:var(--accent)}");
		expect(shell.startsWith("@media (max-width:900px){")).toBe(true);
		expect(shell).toContain(".bf-app__body{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}");
		expect(shell).toContain("max-height:50vh");
		// A page's rule lands after the shell's in the same query, so it wins at equal specificity.
		expect(shell.indexOf(".page-rule{")).toBeGreaterThan(shell.indexOf("max-height:50vh"));
		// The collapse is the body's answer alone: a page that takes it early keeps its header.
		expect(shell).not.toContain("bf-context--subject");
		expect(shell.endsWith("}")).toBe(true);
	});

	test("answers a narrow identity row in its own query, at its own width", () => {
		const narrow = narrowShell(900);
		expect(narrow.startsWith("@media (max-width:900px){")).toBe(true);
		expect(narrow).toContain(".bf-app__id .bf-context--subject{flex:1 1 100%}");
		expect(narrow).toContain(".bf-app__ctl .bf-field--filter{width:100%;margin-left:0}");
		// The two answers are separate bodies: the header's is not part of the sidebar's.
		expect(narrow).not.toContain("bf-app__body");
	});

	test("pins the rail in the sidebar and releases it inside the fold's own query", () => {
		// A <details> lays its content out in a wrapper with no definite height, so the rail is
		// positioned rather than a flex child; the list under the head is the box that scrolls.
		expect(rule(WEB_SHELL_CSS, ".bf-app__sidebar{")).toContain("position:relative");
		expect(rule(WEB_SHELL_CSS, ".bf-app__sidebar{")).toContain("overflow:hidden");
		expect(rule(WEB_SHELL_CSS, ".bf-rail{")).toContain("position:absolute");
		expect(rule(WEB_SHELL_CSS, ".bf-rail__list{")).toContain("overflow:auto");
		for (const selector of [".bf-rail__head{", ".bf-rail__foot{"]) {
			expect(WEB_SHELL_CSS, selector).toContain(selector);
		}
		// A band is the page scrolling: the pinning goes and the collapse owns the band's chrome.
		const collapse = collapsedShell(900);
		expect(collapse).toContain(".bf-app__sidebar .bf-rail{position:static");
		expect(collapse).toContain(".bf-rail__list,.bf-rail__foot{overflow:visible");
	});

	test("gives the document one column, centred, with one left edge", () => {
		// A flex item with auto margins stops stretching, so the width is stated: a column that
		// shrank to its widest line would centre a narrow document in a wide pane.
		// The column takes the pane's width and states no measure of its own: the width a document reads
		// at is its page's (card 1522), so a page that wants one caps its own content box.
		expect(rule(WEB_SHELL_CSS, ".bf-pane__column{")).toBe(".bf-pane__column{width:100%;margin-inline:auto");
		// The prose is centred inside the column and capped on both sides; only the wide blocks
		// (a fence, a table frame, a row) take the column's whole width, and they state their own
		// margin because the prose rule no longer sets one for them. That list is written out rather
		// than `:is()`: a class inside `:is()` outranks the data rule and would take the block off
		// the card's padding (#1511). The rules are the prose family's, beside the per-block
		// centring they override: the components layer wins over the shell's whatever the selector's
		// specificity.
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-pane__column .bf-md>:is(");
		expect(WEB_COMPONENTS_CSS).not.toContain("--prose-cap");
		expect(WEB_SHELL_CSS).not.toContain(".bf-pane__column .bf-md");
		// The head row is on the same two verticals as the document it heads.
		expect(rule(WEB_SHELL_CSS, ".bf-pane__head{")).toContain("justify-content:center");
		expect(WEB_SHELL_CSS).toContain(".bf-pane__head>*{width:100%}");
		// The main stays the scroller: a page's client reads `#<mainId>` for its scroll.
		expect(rule(WEB_SHELL_CSS, ".bf-app__main{")).toContain("overflow-y:auto");
	});

	test("gives a page with no rail the whole body, at the desk and inside the collapse", () => {
		// `pageFrame` writes this class on every body with no rail (`frame.ts`): the review's file route
		// and its refusal page, and plan's single-column page. The body has one child, so without the rule
		// it lands in the railed body's 260px track — a 1280 window drew a 260px pane beside 1020px of
		// canvas.
		expect(rule(WEB_SHELL_CSS, ".bf-app__body--single{")).toBe(
			".bf-app__body--single{grid-template-columns:minmax(0,1fr)",
		);
		// The collapsed width states both tracks, and states them for this body too: a page may take the
		// collapse again in the `page` layer (the review's file route does, plan's page does), which no
		// rule of the shell's can outrank, so the answer has to ship inside the collapse it must obey.
		// Without it the single body kept the railed `auto minmax(0,1fr)` rows and its pane stopped at
		// 280px of a 727px body.
		const collapse = collapsedShell(900);
		expect(rule(collapse, ".bf-app__body--single{")).toBe(
			".bf-app__body--single{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr)",
		);
		expect(collapse.indexOf(".bf-app__body--single{")).toBeGreaterThan(collapse.indexOf(".bf-app__body{"));
	});

	test("puts the rail's head and the pane's head on one chrome row", () => {
		// The two rows wear the same height, so the hairline under each lands on one y and reads as one
		// rule across the window. The rail's head is a column: it centres with `justify-content`, and
		// `align-items` there would shrink the filter row to its content. The pane's head is a row.
		expect(rule(WEB_SHELL_CSS, ".bf-rail__head{")).toContain("min-height:var(--chrome-row)");
		expect(rule(WEB_SHELL_CSS, ".bf-rail__head{")).toContain("justify-content:center");
		expect(rule(WEB_SHELL_CSS, ".bf-rail__head{")).not.toContain("align-items:center");
		expect(rule(WEB_SHELL_CSS, ".bf-pane__head{")).toContain("min-height:var(--chrome-row)");
		expect(rule(WEB_SHELL_CSS, ".bf-pane__head{")).toContain("align-items:center");
		// One number, on the scale the rest of the kit's sizes live on, so a page reads it rather than
		// restating a height of its own.
		expect(WEB_THEME_CSS).toContain("--chrome-row:48px");
	});
});

describe("the notes column", () => {
	test("is a third track at the desk, and gives the pane its width up below it", () => {
		expect(WEB_NOTES_CSS).toContain(".bf-app__body--notes{grid-template-columns:232px minmax(0,1fr) 320px}");
		// The narrower answer: two tracks and an absolute column, with the pane padded by its width.
		// Between the collapse and the desk the rail keeps its column and the notes are raised; at and
		// below the shell's collapse the notes are a row the page sizes, which is why the shell states
		// the row's borders here and leaves its shares to the review's own sheet.
		const narrow = WEB_NOTES_CSS.slice(WEB_NOTES_CSS.indexOf("@media (min-width:861px) and (max-width:1359px)"));
		expect(narrow).toContain("grid-template-columns:232px minmax(0,1fr)");
		expect(narrow).toContain(".bf-app__body--notes>.bf-pane{padding-right:330px}");
		expect(narrow).toContain("position:absolute");
		expect(WEB_NOTES_CSS).toContain("@media (max-width:860px)");
	});

	test("keeps a thread a row of the column, not a part of the document", () => {
		// The measure and the gutter a thread borrowed to line up under its block belong to the pane,
		// so the column restates them: without this the cards would hang indented for a document
		// they no longer sit in.
		expect(WEB_NOTES_CSS).toContain(".bf-app__aside .bf-comments{max-width:none;margin:0;");
		// A thread beside its block needs the spacer the page measures, the slack that lets the column
		// follow the plan to its last line, and the arm that names the block.
		expect(WEB_NOTES_CSS).toContain(".bf-notes__pad{");
		expect(WEB_NOTES_CSS).toContain(".bf-notes__tail{");
		expect(WEB_NOTES_CSS).toContain(".bf-note__tether{");
	});

	test("is driven beside the pane and reader-scrolled only when it is stacked", () => {
		// The column is not a second document: the page writes its scrollTop from the plan's, so a
		// scrollbar beside the pane would be a second answer a wheel could use to desync the two.
		// Overflow stays hidden rather than visible because the box is still scrollable in script —
		// the focus that reveals a card below the fold uses exactly that.
		expect(WEB_NOTES_CSS).toContain(".bf-aside__list{flex:1 1 auto;min-height:0;overflow:hidden}");
		const phone = WEB_NOTES_CSS.slice(WEB_NOTES_CSS.indexOf("@media (max-width:860px)"));
		expect(phone, "stacked, the row is the reader's to scroll").toContain(
			".bf-app__body--notes>.bf-app__aside .bf-aside__list{overflow:auto}",
		);
	});

	test("gives the phone's body one flexible row, and it is the pane", () => {
		// A flex basis is a content height, and the pane's is the document's — thousands of pixels on a
		// long plan against a band's summary and a column's head. With all three flexible, shrink took
		// the band to 7px and the column to 8px at 390, its head's only door outside its own box (#1673).
		expect(WEB_NOTES_ROWS_CSS).toContain(".bf-app__body--notes>.bf-app__main{flex:1 1 auto;min-height:45%}");
		expect(WEB_NOTES_ROWS_CSS, "the band keeps its summary row, shut or open").toContain(
			".bf-app__body--notes>.bf-app__sidebar{flex:0 0 auto}",
		);
		expect(WEB_NOTES_ROWS_CSS, "the column keeps the height its cards need, up to 45%").toContain(
			".bf-app__body--notes>.bf-app__aside{flex:0 0 auto;min-height:0;max-height:45%}",
		);
		expect(WEB_NOTES_ROWS_CSS, "no row but the pane may shrink").not.toContain("flex:0 1 auto");
	});

	test("is a row under the plan at the shell's collapse, and not on paper at all", () => {
		const phone = WEB_NOTES_CSS.slice(WEB_NOTES_CSS.indexOf("@media (max-width:860px)"));
		expect(phone).toContain("position:static");
		// A shut fold is one row at every width, and the rail inside it is not laid out at all.
		expect(WEB_NOTES_CSS).toContain(
			".bf-app__body--notes .bf-app__sidebar:not([open]){max-height:44px;overflow:hidden}",
		);
		expect(WEB_NOTES_CSS).toContain(
			".bf-app__body--notes .bf-app__sidebar:not([open]) .bf-rail{display:none!important}",
		);
		expect(phone).toContain("padding-right:0");
		expect(WEB_NOTES_CSS).toContain("@media print{.bf-app__aside{display:none}}");
	});

	test("lands after the collapses, so a rule at their width is not beaten by an earlier layer", () => {
		// The collapse owns `.bf-app__body` at its widths; the notes rules are the later word.
		expect(WEB_SHELL_CSS).not.toContain(".bf-app__body--notes");
	});
});
