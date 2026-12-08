/**
 * The browse pages' chrome: the subject, the live chip and its reload, the footer's line.
 *
 * Held apart from the six suites beside it — page, file-page, markdown, raw-html, sanitizer,
 * client — which own what the pages *contain*; this one owns the shell around the content and the
 * script that keeps its state true. The fixtures both read are in `test/helpers/file-browse-view.ts`.
 */

import { describe, expect, test } from "bun:test";
import { paintLive } from "../../../lib/surface/page/client/status.ts";
import { CODE_WRAP_MAX_PX } from "../../../lib/surface/web/components/code.ts";
import { kitNamesIn, rulesClass, sourcesUnder } from "../../../test/helpers/web-classes.ts";
import { CLIENT_JS } from "./client.ts";
import { directoryPage } from "../../../test/helpers/file-browse-view.ts";
import { LIVE_CLIENT_JS } from "./live-client.ts";
import { BROWSE_CSS } from "./styles.ts";
import { WEB_SHELL_CSS } from "../../../lib/surface/web/shell.ts";

describe("the header", () => {
	test("keeps the served folder's tail when the path is cut", () => {
		// A left ellipsis names the root; cutting the end kept only
		// `Users/gavin/Repositories/Github/` and lost the folder being browsed. The rule is the
		// kit's now, and this page wears it with the path itself.
		expect(directoryPage()).toContain('<span class="bf-context bf-context--subject"');
		expect(BROWSE_CSS).not.toContain("browse-root");
		expect(BROWSE_CSS).not.toContain("direction:ltr");
	});

	test("renders the live chrome only when the channel is on", () => {
		const live = directoryPage({ live: { intervalMs: 3000 } });
		expect(live).toContain('id="live-state"');
		expect(live).toContain('data-interval="3000"');
		// The reload control has one comparison — the identity of the path the page drew — and
		// the chip carries it: a file page has one exactly as a folder page does.
		const identified = directoryPage({ live: { intervalMs: 3000, path: "sub", rev: "d:1700000000000" } });
		expect(identified).toContain('data-path="sub"');
		expect(identified).toContain('data-rev="d:1700000000000"');
		expect(identified).toContain('title="This page changed on disk"');
		// The chip is the kit's, and the server's accounting of the stream is its hover.
		expect(live).toContain('class="bf-live bf-tone--accent" id="live-state"');
		expect(live).toContain('<span class="bf-live__text">connecting</span>');
		expect(live).toContain('id="reload-hint"');
		expect(live).toContain('id="browse-changes"');
		// A count, not a way into the diff: the review page is its own entry.
		expect(live).not.toContain('href="/review');

		const off = directoryPage();
		expect(off).not.toContain("live-state");
		expect(off).not.toContain("reload-hint");
		// The footer carries the page's facts and nothing the header already owns.
		expect(off).toContain('<footer class="bf-app__foot"><span class="bf-footer__facts">served from ');
		expect(off).not.toContain("read-only · ");
	});
});

describe("the wrap control", () => {
	test("means no wrap everywhere, and starts on the mode the server drew", () => {
		// The kit wraps a code panel below a phone's width, so "off" has to be a class of its
		// own: dropping a class would leave the lines wrapped and the button doing nothing.
		expect(CLIENT_JS).toContain('code.classList.toggle("bf-code--wrap", on)');
		expect(CLIENT_JS).toContain('code.classList.toggle("bf-code--nowrap", !on)');
		// With no choice stored, the button starts on the mode the page drew — the panel's own class —
		// so it never says "wrap" over wrapped lines. The window is nobody's to read here: the page
		// picks the mode once and the client only remembers a reader's refusal.
		expect(CLIENT_JS).toContain('saved === null ? code.classList.contains("bf-code--wrap") : saved === "1"');
		// The theme fragment reads the window for the reader's colour scheme, so the check is the wrap
		// query itself: the sheet wraps a phone, and no fragment asks how wide the window is.
		expect(CLIENT_JS).not.toContain(`(max-width:${CODE_WRAP_MAX_PX}px)`);
		expect(CLIENT_JS).not.toContain("narrowWindow");
	});
});

describe("the diff's keys", () => {
	test("left for the review page with the pages that read them", () => {
		// The hunk anchors and `n`/`p` were this page's while it drew a diff. The review page
		// steps hunks now (its own `n`/`p`, beside `[`/`]`), and a second bundle claiming the
		// same keys is how two pages answer one press differently.
		expect(CLIENT_JS).not.toContain("[data-hunk]");
		expect(CLIENT_JS).not.toContain("hunkAnchors");
		expect(CLIENT_JS).not.toContain("moveHunk");
	});
});

describe("the live script", () => {
	test("paints the chip through the kit, and offers the reload when the stream goes", () => {
		// One painter, written once: the tone is a modifier and the state's word is the chip's
		// child, so a page never builds the shape. The states are the shared client's; what this
		// page adds is the words, and the hover that names the way back once they are spent.
		expect(CLIENT_JS).toContain(String(paintLive));
		expect(LIVE_CLIENT_JS).toContain('paintLive(liveChip, "warn", "stale", STALE_TITLE)');
		expect(LIVE_CLIENT_JS).toContain(
			'if (state === "dead") return "The server stopped — restart /browse, then reload"',
		);
		// A stream that dropped is stale, not dead: the chip says so while the browser retries,
		// through the kit's one table rather than a word of this page's.
		expect(LIVE_CLIENT_JS).toContain("paintLiveState(liveChip, state");
		expect(LIVE_CLIENT_JS).not.toContain('paintLiveState("reconnecting"');
		// Every paint's first argument is the chip: a string there is a receiver the kit cannot
		// write to, and the snapshot handler threw on its first line — no branch, no marks, no
		// hover — while every assertion above stayed green.
		expect(LIVE_CLIENT_JS).toContain('paintLiveState(liveChip, "live", "", liveTitle("live"))');
		expect(LIVE_CLIENT_JS).not.toContain('paintLiveState("');
		expect(LIVE_CLIENT_JS).toContain("liveServer =");
		expect(LIVE_CLIENT_JS).toContain("showLiveReload();");
		// The page's own copy of the pill, and of its word, are gone: a second shape is how the
		// two pages drift apart again.
		expect(CLIENT_JS).not.toContain('"bf-chip browse-live"');
		expect(CLIENT_JS).not.toContain("browse-live__text");
	});

	test("names no token, and leaves the stream's close to the kit", () => {
		// This page mints none — it answers on the loopback socket only — so it says so rather
		// than leaving the reader to guess; and the teardown is the shared client's, so its own
		// `pagehide` has only its timers left to clear.
		expect(LIVE_CLIENT_JS).toContain("token: undefined");
		expect(LIVE_CLIENT_JS).not.toContain("?token=");
		expect(LIVE_CLIENT_JS).toContain('addEventListener("pagehide"');
		expect(LIVE_CLIENT_JS).not.toContain(".close()");
	});
});

describe("the kit's names", () => {
	test("every kit class the pages write is one the CSS they ship still rules", () => {
		// ef01313c deleted the .bf-card family and .bf-chip and renamed .bf-segmented to .bf-tabs,
		// and all of those names stayed in the markup and the scripts: the head, both mode controls
		// and the header chips drew with no rule at all while every suite stayed green. The kit's
		// own suite holds the inward half (it still names no removed class); this is the outward
		// half, read from the text rather than from imports because the failure is a string no
		// type checker sees.
		expect(
			kitNamesIn(sourcesUnder(import.meta.dir, ["styles.ts"])).filter((name) => !rulesClass(BROWSE_CSS, name)),
		).toEqual([]);
	});
});

describe("the header's control row", () => {
	test("draws the quick-open as the kit's prompt line, not a box of its own", () => {
		// The bar speaks in prompt lines, as the board's does: one control that finds a file. A bordered
		// control would read as an action beside that field.
		expect(directoryPage()).toContain('class="bf-field bf-field--button" id="quick-open"');
		expect(BROWSE_CSS).not.toContain(".browse-quick-open");
		expect(BROWSE_CSS).toContain("#quick-open{gap:var(--space-2)}");
	});

	test("puts nothing above the tree, and no outline below it", () => {
		const html = directoryPage();
		// The rail's head was the path filter's row and its foot the document's outline: both went with
		// the rows they served, so the rail is the tree and one control.
		expect(html).not.toContain('<div class="bf-rail__head">');
		expect(html).not.toContain('<div class="bf-rail__foot">');
		expect(BROWSE_CSS).not.toContain(".browse-side__filters{");
		expect(BROWSE_CSS).not.toContain(".bf-rail__foot .bf-outline");
		// What the rail keeps is the fold control, and it rides the root row's far end: the row is the
		// tree's own header, so a head row above the tree would be chrome for one button.
		expect(BROWSE_CSS).toContain(".bf-tree__fold{margin-left:auto}");
	});
});

describe("the rail and the column", () => {
	test("takes no third track and keeps its one wide column", () => {
		// The file's facts are a row on the pane's head, so the page has no third column to own and
		// no body grid to re-declare: the shell ships one body, with one or two tracks.
		expect(BROWSE_CSS).not.toContain("260px minmax(0,1fr) 260px");
		expect(BROWSE_CSS).not.toContain(".browse-rail{");
		// 148 columns of 13px mono, and no further: past it the code reads sparse.
		expect(BROWSE_CSS).toContain("@media (min-width:2000px){");
		expect(BROWSE_CSS).toContain("--column:1200px");
	});

	test("leaves the collapse and its band to the shell", () => {
		// The shell's collapse owns the summary chrome now, in the shell layer, so the band keeps its
		// one row at every page's width and this page stops copying a kit rule into its own layer.
		// One body of that rule in the sheet: the shell's collapse, and no page copy beside it.
		expect(BROWSE_CSS.match(/\.bf-app__sidebar \.bf-panel__summary/g)?.length).toBe(1);
		expect(BROWSE_CSS).not.toContain("collapsedShell(");
		expect(WEB_SHELL_CSS).toContain(".bf-app__sidebar .bf-panel__summary{display:flex");
	});

	test("sets the one column every page of the browse is read in", () => {
		// The column is the page's, not the document's: a folder's table wants a line a reader can
		// follow as much as a paragraph does, and at 2k an uncapped listing ran 1692px. The kit states
		// no measure, so the cap is this page's own content box; the code page asks for the pane.
		expect(BROWSE_CSS).toContain(".browse-page{--column:var(--measure-wide);padding:0 var(--space-6) var(--space-5)}");
		expect(BROWSE_CSS).toContain(
			".browse-page .bf-pane__content{padding-top:var(--space-5);max-width:var(--column);margin-inline:auto}",
		);
		expect(BROWSE_CSS).toContain(".browse-doc--code .bf-pane__content{max-width:none}");
		// The pane has no head row — the breadcrumbs and the facts that rode it went — so the document's
		// air is the content's own: there is no chrome row above it to be flush with.
		expect(BROWSE_CSS).not.toContain(".browse-pane-head{");
		expect(BROWSE_CSS).not.toContain(".browse-file-facts{");
		// A document reads at the prose measure while its fences and tables reach the page's wide
		// column; a listing keeps that wide column throughout.
		expect(BROWSE_CSS).toContain(".browse-doc{--column:var(--measure-wide)}");
		// 148 columns of 13px mono at 2k, and no further, for the listing alone.
		expect(BROWSE_CSS).toContain(".browse-page:not(.browse-doc){--column:1200px}");
		// The page no longer states an edge of its own: one wrapper, one left edge, the shell's.
		expect(BROWSE_CSS).not.toContain(".browse-doc .bf-md>*");
	});

	test("leaves the document's code plane to the kit", () => {
		// The record is the `--surface` plane and the kit drew a code block in `--surface` too, so this
		// page stepped the block and the span both up to `--raised`. The kit draws them on `--md-code`
		// now, which is visible over whichever plane the document sits on, so a page copy is a second
		// answer to a question the kit owns.
		expect(BROWSE_CSS).not.toContain(".browse-page .bf-md code{");
		expect(BROWSE_CSS).not.toContain(".browse-page .bf-md pre code{");
	});
});
