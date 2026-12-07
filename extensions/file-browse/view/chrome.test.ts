/**
 * The browse pages' chrome: the subject, the live chip and its reload, the footer's line.
 *
 * Held apart from the six suites beside it — page, file-page, markdown, raw-html, sanitizer,
 * client — which own what the pages *contain*; this one owns the shell around the content and the
 * script that keeps its state true. The fixtures both read are in `test/helpers/file-browse-view.ts`.
 */

import { describe, expect, test } from "bun:test";
import { paintLive } from "../../../lib/surface/page/client/status.ts";
import { NARROW_MAX_PX } from "../../../lib/surface/web/components/code.ts";
import { kitNamesIn, rulesClass, sourcesUnder } from "../../../test/helpers/web-classes.ts";
import { CLIENT_JS } from "./client.ts";
import {
	changeSummary,
	changedFile,
	directoryPage,
	filePage,
	imageView,
	markdownView,
	MTIME_MS,
	textView,
} from "../../../test/helpers/file-browse-view.ts";
import { LIVE_CLIENT_JS } from "./live-client.ts";
import { formatDate } from "./html.ts";
import { BROWSE_CSS } from "./styles.ts";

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
	test("means no wrap on a narrow screen, where the page wraps by default", () => {
		// The kit wraps a code panel below a phone's width, so "off" has to be a class of its
		// own: dropping a class would leave the lines wrapped and the button doing nothing.
		expect(CLIENT_JS).toContain('code.classList.toggle("bf-code--wrap", on)');
		expect(CLIENT_JS).toContain('code.classList.toggle("bf-code--nowrap", !on)');
		// With no choice stored, the button starts on the answer the page is already showing.
		expect(CLIENT_JS).toContain('saved === null ? narrowWindow() : saved === "1"');
		// The width is the kit's number, not a second copy of it: the media rule that wraps the
		// panel and this query must move together, or the button describes a rule that changed.
		expect(CLIENT_JS).toContain(`matchMedia("(max-width:${NARROW_MAX_PX}px)")`);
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

describe("the sidebar", () => {
	test("draws the quick-open as the kit's prompt line, not a box of its own", () => {
		// The panel speaks in prompt lines (the filter one row below); a bordered control would
		// read as an action beside that field. The shape is the kit's `bf-field--button` now, and
		// the page keeps only the gap under it.
		expect(directoryPage()).toContain('class="bf-field bf-field--button" id="quick-open"');
		expect(BROWSE_CSS).not.toContain(".browse-quick-open");
		expect(BROWSE_CSS).toContain(".browse-side .bf-field--button{gap:var(--space-2);margin-bottom:var(--space-2)}");
	});
});

describe("the rail and the column", () => {
	test("takes a third track above 1600 and gives it up below", () => {
		// 1600 is where a 1012px column and a 260px rail still leave the tree its own 260.
		expect(BROWSE_CSS).toContain("@media (min-width:1600px){");
		expect(BROWSE_CSS).toContain(".bf-app__body{grid-template-columns:260px minmax(0,1fr) 260px}");
		// Its own query, not the collapse's: the rail goes long before the sidebar becomes a band.
		expect(BROWSE_CSS).toContain("@media (max-width:1599px){\n.browse-rail{display:none}");
		// 148 columns of 13px mono, and no further: past it the code reads sparse.
		expect(BROWSE_CSS).toContain("@media (min-width:2000px){");
		expect(BROWSE_CSS).toContain("--column:1200px");
	});

	test("re-declares the collapse in the page layer, where the band's summary can win", () => {
		// The shell's copy of this collapse lives in the shell layer, and the components layer's
		// `.bf-panel__summary{display:none}` beats it at any specificity — which is why below 860 the
		// file tree was a 1px band with nothing to open. Same rule, page layer, wins.
		expect(BROWSE_CSS).toContain(".bf-app__sidebar .bf-panel__summary{min-height:44px");
		expect(BROWSE_CSS).toContain("position:sticky;top:0;z-index:1;background:var(--raised)");
	});

	test("holds one edge: the column caps the prose and lets the data fill", () => {
		expect(BROWSE_CSS).toContain(".browse-doc{--column:var(--measure-wide);--prose-cap:32rem}");
		// The prose starts where the fence's own text does: 2px of border and 16px of padding in.
		expect(BROWSE_CSS).toContain(
			".browse-doc .bf-md>*{max-width:var(--prose-cap);margin-left:calc(2px + var(--space-4));margin-right:0}",
		);
		expect(BROWSE_CSS).toContain(
			".browse-doc .bf-md>.md-table-frame,.browse-doc .bf-md>.bf-row,.browse-doc .bf-md>pre{max-width:var(--column);margin-left:0}",
		);
	});

	test("seams the facts from the outline in a line that reads", () => {
		// --border measures 1.05:1 on the rail; a label above a list needs a visible break.
		expect(BROWSE_CSS).toContain(
			".browse-rail .bf-outline{padding:var(--space-3) var(--space-5) var(--space-4);border-top:1px solid var(--border-strong)}",
		);
	});
});
describe("the file rail", () => {
	test("states the file in two lines, with no label and no path", () => {
		const html = filePage("sub/b.md", markdownView(["# hi"]));
		expect(html).toContain('<aside class="bf-panel browse-rail" aria-label="File">');
		// One line of amounts and one line of when and whether, both already worded by the page.
		const sep = '<span class="browse-facts__sep">·</span>';
		expect(html).toContain(`<p>Markdown${sep}12 B${sep}1 line</p>`);
		expect(html).toContain('class="browse-facts__when"');
		expect(html).toContain(formatDate(MTIME_MS));
		expect(html).toContain("clean");
		// The path is in the breadcrumbs, the footer and `copy path`; the branch is the header chip.
		expect(html).not.toContain("browse-facts__path");
	});

	test("says `changed` only when the served tree has a change to this path", () => {
		const html = filePage("sub/b.md", markdownView(["# hi"]), {
			summary: changeSummary([changedFile({ rel: "sub/b.md" })]),
		});
		expect(html).toContain("browse-facts__state--dirty");
		expect(html).toContain("changed");
	});

	test("draws the outline from four headings, and links only to ids the document carries", () => {
		const html = filePage("sub/b.md", markdownView(["# One", "", "## Two", "", "## Three", "", "## Four"]));
		const hrefs = [...html.matchAll(/class="bf-outline__link" href="#([^"]+)"/g)].map((match) => match[1]);
		expect(hrefs).toEqual(["one", "two", "three", "four"]);
		// The link and its target come from the same pass, so every href is an id in the body.
		for (const id of hrefs) expect(html).toContain(`id="${id}"`);
	});

	test("says nothing where an outline would be one entry: three headings is a document", () => {
		const html = filePage("sub/b.md", markdownView(["# One", "", "## Two", "", "## Three"]));
		expect(html).toContain('<aside class="bf-panel browse-rail"');
		// The page inlines its own sheet, so a class name proves nothing: the markup has to be absent.
		expect(html).not.toContain('<a class="bf-outline__link"');
	});

	test("gives a source page the facts and no outline, and a picture no rail at all", () => {
		// A source file renders no headings, so the rail is the two lines and nothing beside them.
		const source = filePage("sub/b.ts", textView(["const a = 1;"]));
		expect(source).toContain('<aside class="bf-panel browse-rail"');
		expect(source).toContain("bf-code--numbered");
		expect(source).not.toContain('<a class="bf-outline__link"');
		// An image says its whole story in the empty state; a rail would repeat half of it.
		expect(filePage("sub/i.png", imageView())).not.toContain('<aside class="bf-panel browse-rail"');
	});
});
