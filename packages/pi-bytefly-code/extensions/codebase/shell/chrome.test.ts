/**
 * The browse pages' chrome: the subject, the live chip and its reload, the footer's line.
 *
 * Held apart from the six suites beside it — page, file-page, markdown, raw-html, sanitizer,
 * client — which own what the pages *contain*; this one owns the shell around the content and the
 * script that keeps its state true. The fixtures both read are in `packages/pi-bytefly-code/fixtures/file-browse-view.ts`.
 */

import { describe, expect, test } from "bun:test";
import { paintLive } from "@gavin-hu/pi-bytefly/lib/surface/page/client/status.ts";
import { CODE_WRAP_MAX_PX } from "@gavin-hu/pi-bytefly/lib/surface/web/components/code.ts";
import { CODE_WRAP_JS, wrapButton } from "../view/wrap.ts";
import { kitNamesIn, rulesClass, sourcesUnder } from "../../../../../test/helpers/web-classes.ts";
import { CLIENT_JS } from "../view/browse/client.ts";
import { REVIEW_CLIENT_JS } from "../view/review/client.ts";
import { changedFile, changeSummary, directoryPage } from "../../../fixtures/file-browse-view.ts";
import { LIVE_CLIENT_JS } from "../view/browse/live-client.ts";
import { BROWSE_CSS } from "../view/browse/styles.ts";
import { WEB_SHELL_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";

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
		// The chip crosses to the diff that counts the same change, and only where there is one to
		// read: this fixture's change index is empty, so the chip is the hidden shell with no address
		// (the switch's own link to the same drawing is the frame's, and is always there).
		expect(live).not.toMatch(/<a class="bf-tag browse-changes"[^>]*href=/);
		const changed = directoryPage({ summary: changeSummary([changedFile({ rel: "a.ts" })]) });
		expect(changed).toMatch(/<a class="bf-tag browse-changes" id="browse-changes" href="\/code\/review"/);

		const off = directoryPage();
		expect(off).not.toContain("live-state");
		expect(off).not.toContain("reload-hint");
		// The footer carries the page's facts and nothing the header already owns; the frame gives it the
		// one id a client reads.
		expect(off).toContain('<footer class="bf-app__foot"><span class="bf-footer__facts" id="cb-facts">served from ');
		expect(off).not.toContain("read-only · ");
	});
});

describe("the wrap control", () => {
	test("means no wrap everywhere, and starts on the mode the server drew", () => {
		// The kit wraps a code panel below a phone's width, so "off" has to be a class of its
		// own: dropping a class would leave the lines wrapped and the button doing nothing.
		expect(CODE_WRAP_JS).toContain('classList.toggle("bf-code--wrap", on)');
		expect(CODE_WRAP_JS).toContain('classList.toggle("bf-code--nowrap", !on)');
		// With no choice stored, the control starts on the mode the page drew — the panel's own class —
		// so it never says "wrap" over wrapped lines. The window is nobody's to read here: the page
		// picks the mode once and the client only remembers a reader's refusal.
		expect(CODE_WRAP_JS).toContain('saved === null ? drawn : saved === "1"');
		expect(CLIENT_JS).toContain("codeWrap({");
		// The theme fragment reads the window for the reader's colour scheme, so the check is the wrap
		// query itself: the sheet wraps a phone, and no fragment asks how wide the window is.
		expect(CLIENT_JS).not.toContain(`(max-width:${CODE_WRAP_MAX_PX}px)`);
		expect(CLIENT_JS).not.toContain("narrowWindow");
	});

	test("keeps one accessible name on both drawings and a key per view", () => {
		// A toggle whose accessible name changes is announced as "no wrap, pressed"; the state
		// belongs in aria-pressed, so the face says "wrap" whether pressed or idle.
		expect(wrapButton({ id: "wrap-toggle", pressed: true })).toContain('aria-pressed="true">wrap</button>');
		expect(wrapButton({ id: "wrap-toggle", pressed: false })).toContain('aria-pressed="false">wrap</button>');
		expect(CODE_WRAP_JS).not.toContain("textContent");
		expect(CODE_WRAP_JS).not.toContain("label");
		expect(CLIENT_JS).not.toContain('"no wrap"');
		expect(REVIEW_CLIENT_JS).not.toContain('"no wrap"');
		// Each view persists its own choice, so an unwrapped diff survives a reload too.
		expect(CLIENT_JS).toContain('key: "browse-wrap"');
		expect(REVIEW_CLIENT_JS).toContain('key: "review-wrap"');
		expect(REVIEW_CLIENT_JS).toContain("window.localStorage.getItem(key)");
		expect(REVIEW_CLIENT_JS).toContain("window.localStorage.setItem(key, value)");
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
		// through the kit's bound badge rather than a word of this page's.
		expect(LIVE_CLIENT_JS).toContain("liveBind(document, {");
		expect(LIVE_CLIENT_JS).toContain("liveBadge.paint(state)");
		expect(LIVE_CLIENT_JS).not.toContain('paintLiveState("reconnecting"');
		// Every paint's first argument is the chip: a string there is a receiver the kit cannot
		// write to, and the snapshot handler threw on its first line — no branch, no marks, no
		// hover — while every assertion above stayed green.
		expect(LIVE_CLIENT_JS).toContain('liveBadge.paint("live")');
		expect(LIVE_CLIENT_JS).not.toContain('paintLiveState("');
		expect(LIVE_CLIENT_JS).toContain("liveServer =");
		expect(LIVE_CLIENT_JS).toContain("liveBadge.stale()");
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
		// the rows they served. The foot comes back for the one control that has nowhere else to be,
		// because a row is a link now and the fold-all cannot live inside one.
		expect(html).not.toContain('<div class="bf-rail__head">');
		expect(html).toContain('<div class="bf-rail__foot"><button type="button" class="bf-btn bf-tree__fold"');
		expect(BROWSE_CSS).not.toContain(".browse-side__filters{");
		expect(BROWSE_CSS).not.toContain(".bf-rail__foot .bf-outline");
		// What the rail keeps is the fold control, in the foot's own box.
		expect(BROWSE_CSS).toContain(".bf-tree__fold{");
	});
});

describe("the rail and the column", () => {
	test("takes no third track and states no column of its own", () => {
		// The file's facts are a row on the pane's head, so the page has no third column to own and
		// no body grid to re-declare: the shell ships one body, with one or two tracks.
		expect(BROWSE_CSS).not.toContain("260px minmax(0,1fr) 260px");
		expect(BROWSE_CSS).not.toContain(".browse-rail{");
		// No measure and no 2k step: the page takes the pane's width at every window, which is the
		// card's, the table's and the code panel's one answer.
		expect(BROWSE_CSS).not.toContain("--column");
		expect(BROWSE_CSS).not.toContain("min-width:2000px");
	});

	test("leaves the collapse and its band to the shell", () => {
		// The shell's collapse owns the summary chrome, in the shell layer, so the band keeps its one row
		// at every page's width and this page does not copy a kit rule into its own layer. The page does
		// re-state the collapse itself, at the width the whole page folds at (900, the diff's), which is
		// the one body a page layer may add: a later layer is the only place that can beat the shell's.
		expect(BROWSE_CSS.match(/\.bf-app__sidebar \.bf-panel__summary/g)?.length).toBe(2);
		expect(BROWSE_CSS).toContain("@media (max-width:900px){");
		expect(WEB_SHELL_CSS).toContain(".bf-app__sidebar .bf-panel__summary{display:flex");
	});

	test("sets no column: every page of the browse is read across the pane", () => {
		// The kit states no measure and this page states none either: a folder's table, a rendered
		// document and a code panel all read across whatever the window gives them, and the cap that
		// once narrowed two of the three is gone with the step that held it.
		expect(BROWSE_CSS).toContain(".browse-page{padding:0 var(--space-6) var(--space-5)}");
		expect(BROWSE_CSS).toContain(".browse-page .bf-pane__content{padding-top:var(--space-5)}");
		expect(BROWSE_CSS).not.toContain("max-width:var(--column)");
		expect(BROWSE_CSS).not.toContain("--column:");
		// The pane has no head row — the breadcrumbs and the facts that rode it went — so the document's
		// air is the content's own: there is no chrome row above it to be flush with.
		expect(BROWSE_CSS).not.toContain(".browse-pane-head{");
		expect(BROWSE_CSS).not.toContain(".browse-file-facts{");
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
