/**
 * The pages a route renders: the shell's chrome, the directory listing, and the same
 * page served under a prefix — the three shapes a reader arrives on.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { WEB_RESET_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/reset.ts";
import { narrowShell, WEB_SHELL_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { webThemeCss } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";

const WEB_THEME_CSS = webThemeCss();
import {
	changedFile,
	changeSummary,
	directoryPage,
	dirEntry as entry,
	filePage,
	htmlBlock,
	imageView,
	listing,
	MTIME_MS,
	markdownView,
	ROOT_LABEL,
	TREE,
	textView,
	UNDER_FILES,
} from "../../../../fixtures/file-browse-view.ts";
import { renderChanges } from "../../shell/chrome.ts";
import { BROWSE, CODEBASE_NARROW_PX } from "../../shell/views.ts";
import { browseClientJs } from "./client.ts";
import { hrefFor, renderErrorPage } from "./html.ts";
import { renderMarkdown } from "./markdown.ts";
import { paletteClientJs } from "./palette.ts";
import { BROWSE_CSS, BROWSE_RULES } from "./styles.ts";
import { treeClientJs } from "./tree.ts";

const CLIENT_JS = browseClientJs();
const PALETTE_CLIENT_JS = paletteClientJs();
const TREE_CLIENT_JS = treeClientJs();

describe("page chrome", () => {
	test("renders the skip link, tree, theme toggle, and keyboard sheet", () => {
		const html = directoryPage();
		expect(html).toContain('href="#main"');
		expect(html).toContain('id="main"');
		expect(html).toContain('id="copy-status"');
		expect(html).toContain('id="theme-toggle"');
		expect(html).toContain('src="/theme.js"');
		expect(html).toContain('<link rel="stylesheet" href="/app.css">');
		expect(html).toContain('<noscript><link rel="stylesheet" href="/nojs.css"></noscript>');
		expect(html).not.toContain("<style>");
		expect(html).not.toMatch(/\sstyle="/);
		expect(html).toContain('class="browse-sprite"');
		expect(html).toContain('id="keys-open"');
		expect(html).toContain('id="keys-dialog" hidden');
		// Two rows, as the board's header draws them: the identity row, a rule, then the page's own
		// control — the quick open.
		expect(html).toContain('<div class="bf-app__rule"></div><div class="bf-app__ctl browse-bar">');
		expect(html).toContain('id="quick-open"');
		expect(html).toContain('<details class="bf-app__sidebar" open>');
		// The rail and the pane start at the top of their own boxes: the rail's head row — the path
		// filter — and the pane's head row — crumbs and facts — both went, so no chrome line stands
		// above either. The foot stays, because the fold-all control has nowhere else to be.
		expect(html).not.toContain('<div class="bf-rail__head">');
		expect(html).not.toContain('<div class="bf-pane__head">');
		expect(html).toContain('<div class="bf-rail__foot"><button type="button" class="bf-btn bf-tree__fold"');
		expect(html).not.toContain('id="filter"');
		expect(html).not.toContain('id="tree-empty"');
		expect(html).not.toContain('<nav class="bf-crumbs" aria-label="Breadcrumb">');
		expect(html).not.toContain('<nav class="bf-outline" aria-label="On this page">');
		expect(html).toContain('<span class="bf-tree__tw bf-tree__tw--spacer" aria-hidden="true"></span>');
		expect(html).toContain('aria-expanded="true"');
		expect(html).toContain('<div class="bf-app__id">');
	});

	test("names what it serves in the tab, in the kit's one shape", () => {
		// The folder, its file, the diff overview, and an error page each name themselves:
		// `<page> · <subject>`, the same rule the board and the plan review follow.
		expect(directoryPage()).toContain("<title>browse · aurora</title>");
		expect(directoryPage({ rel: "src/billing" })).toContain("<title>browse · src/billing</title>");
	});

	test("carries the brand mark as its tab icon, and no icon of its own", () => {
		const html = directoryPage();
		// The kit's head links the mark in both appearances. The page used to add a blue
		// circle of its own, which was a second brand in the same tab strip.
		expect(html.match(/rel="icon"/g)).toHaveLength(2);
		expect(html).toContain('href="data:image/svg+xml,');
		expect(html).not.toContain("%3Ccircle");
	});

	test("ships each shared stylesheet block once", () => {
		// A repeated block is invisible in a rendered page — every rule still applies —
		// so only a count catches it, and only here: the kit does not know who concatenates it.
		for (const [name, block] of [
			["base", WEB_RESET_CSS],
			["theme", WEB_THEME_CSS],
			["layout", WEB_SHELL_CSS],
			["components", WEB_COMPONENTS_CSS],
		] as const) {
			expect(BROWSE_CSS.split(block).length - 1, `${name} block`).toBe(1);
		}
	});

	test("makes the tree one tab stop driven by the arrow keys", () => {
		const html = directoryPage();
		// The folder's own link carries the state, so a screen reader hears
		// "sub, folder, expanded" once; the twisty is a visual control only.
		expect(html).toMatch(/aria-expanded="(true|false)" title="/);
		expect(html).toContain('tabindex="-1" aria-hidden="true"');
		expect(html).not.toMatch(/bf-tree__tw--toggle"[^>]*aria-label=/);
		expect(TREE_CLIENT_JS).toContain('event.key === "ArrowRight"');
		expect(TREE_CLIENT_JS).toContain('event.key === "ArrowLeft"');
		expect(TREE_CLIENT_JS).toContain("function setTabStop(row)");
	});

	test("hands the quick-open palette to the page keymap", () => {
		expect(PALETTE_CLIENT_JS).toContain("window.bfPalette");
		expect(PALETTE_CLIENT_JS).toContain('getElementById("quick-open")');
		expect(CLIENT_JS).toContain("window.bfPalette.open()");
		expect(CLIENT_JS).toContain("window.bfPalette.isOpen()");
	});

	test("parses every fragment it greps, which a splice's escaping can undo", () => {
		// The greps above are token checks, and a token check is green on a bundle that throws: one
		// written for a fragment here was, when an escaped slash in a regex was eaten by the template
		// literal carrying it and the whole script stopped parsing. A parse is the only assertion a
		// broken bundle cannot survive.
		for (const [name, source] of [
			["client", CLIENT_JS],
			["tree", TREE_CLIENT_JS],
			["palette", PALETTE_CLIENT_JS],
		] as const) {
			const body = name === "client" ? source.replace(/^import .*$/gm, "") : source;
			expect(() => new Function(body), name).not.toThrow();
		}
	});

	test("keeps a phone's card head to whole controls, wrapped rather than scrolled", () => {
		// The download belongs to the action group so one narrow rule covers the file
		// and diff heads together. Below 520px the group takes the head's own rows: one
		// line scrolled instead, and the last control was clipped mid-label. The four
		// actions are one disclosure now, so the row is a mode control and a trigger —
		// and the panel still ends on the card's edge however the row wrapped.
		const html = filePage("sub/b.md", markdownView(["# hi"]));
		const menuAt = html.indexOf('<details class="bf-menu');
		const row = html.slice(html.indexOf('<span class="browse-head-actions">'), menuAt);
		const menu = html.slice(menuAt, html.indexOf("</details>", menuAt));
		expect(menu).toContain('aria-label="More file actions"');
		expect(menu).toContain("bf-menu--right");
		expect(row).not.toContain("data-copy=");
		expect(row).not.toContain("download>");
		expect(html).toMatch(/<a class="bf-btn bf-menu__item" href="\/raw\/sub\/b\.md" download>download<\/a><\/div>/);
		expect(BROWSE_CSS).toContain(".browse-head-actions{max-width:100%;flex-wrap:wrap;overflow-x:visible}");
		expect(BROWSE_CSS).toContain(".browse-head-actions>*{flex:0 0 auto}");
		// The panel hangs off the action group's right edge, not the trigger's: a trigger that lands at
		// the left end of a wrapped line would otherwise put the panel off the window's edge.
		expect(BROWSE_CSS).toContain(".browse-bar .browse-head-actions{position:relative}");
		expect(BROWSE_CSS).toContain(".browse-menu{position:static}");
		expect(BROWSE_CSS).toContain(".browse-menu .bf-menu__list{min-width:11rem}");
	});

	test("drops a phone's trailing table column so the name keeps the room", () => {
		// The listing's Modified is one of the widest fixed columns and the least of
		// what a reader is choosing between: at 390px the name had 106px of 342 and
		// every entry truncated.
		expect(BROWSE_CSS).toContain(".browse-listing .bf-table__when");
		const rows = [entry({ name: "CHANGELOG.md", rel: "CHANGELOG.md" })];
		expect(directoryPage({ listing: listing(rows) })).toContain('<th scope="col" class="bf-table__when">');
	});

	test("spans the card with every table instead of leaving a ragged band", () => {
		// A shrink-wrapped table stops at its own content, which leaves card beside it — 254px at
		// 2560px wide, 300px beside the three-column tables at 1440 — and a reader cannot tell that
		// from a column that failed to draw. The kit spans the column now, so both pages answer it once.
		expect(WEB_COMPONENTS_CSS).toContain("table-layout:auto;width:100%");
		expect(BROWSE_CSS).not.toContain("--browse-measure");
	});

	test("prints the page without its clipping", () => {
		// The base layer drops the chrome; a browse page is also a card with an
		// inner scroller and a pinned hunk header, and neither belongs on paper.
		expect(BROWSE_CSS).toContain("@media print{");
		expect(BROWSE_CSS).toContain("overflow:visible!important}");
		// No diff of this page owns a rule any more: the kit dresses the one that does, and the page
		// it lands on is the review's. The page's own block is what must stay clear of it.
		expect(BROWSE_RULES).not.toContain(".bf-diff");
	});

	test("gives the header the same 900px narrow answer as the rail's fold", () => {
		expect(BROWSE_CSS).toContain(narrowShell(CODEBASE_NARROW_PX));
	});

	test("keeps the listing and the Markdown column inside their panes", () => {
		const listingHtml = directoryPage();
		expect(BROWSE_CSS).toContain("table-layout:fixed");
		// A listing brings no card, so the page's own gutter is what keeps it off the rail's rule.
		expect(listingHtml).toContain('<main class="bf-app__main bf-pane browse-page" id="main"');
		// The rail's pinning and its scroll box are the shell's: this page names neither.
		expect(listingHtml).not.toContain(".browse-side{position:absolute");
		expect(listingHtml).not.toContain("browse-rail");
		expect(listingHtml).not.toMatch(/max-width:1[24]00px/);

		const prose = filePage("sub/b.md", markdownView(["# hi"]));
		// A rendered document is cardless and flat: it carries the Markdown marker beside the file
		// classes, and no class that names a column — the page states no measure.
		expect(prose).toContain('class="bf-app__main bf-pane browse-page browse-measure browse-file browse-markdown"');
		expect(prose).not.toContain("max-width:var(--column)");
		expect(prose).not.toContain("--column");
		// No card plane is stated for the document: the flat page sits on the canvas, and the cell floor
		// and the scroll are the kit's.
		expect(prose).not.toContain("--md-plane:var(--surface)");
		expect(prose).not.toContain("--browse-measure");
		expect(prose).not.toContain("browse-table-more");
	});

	test("floors a table's cells so a narrow pane scrolls instead of stacking", () => {
		// Auto layout starves the prose column against a nowrapped code span, and a cell of one word per
		// line turns a ten-row table into a 2000px strip. The floor is the kit's now, keyed on the
		// frame — the pane — and not on the window, which is what a sidebar makes different.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md .md-table-frame{position:relative;container-type:inline-size}");
		expect(WEB_COMPONENTS_CSS).toContain("@container (width <= 600px){.bf-md td{min-width:10em}}");
		expect(BROWSE_CSS).toContain(".browse-listing{table-layout:fixed}");
		expect(BROWSE_CSS).not.toContain(".browse-measure .bf-md .md-table-frame");
	});

	test("renders the git chip with the branch alone", () => {
		const html = directoryPage({ git: { branch: "main" } });
		expect(html).toContain('class="bf-tag browse-git"');
		expect(html).toContain('aria-label="git branch main"');
		expect(html).not.toContain("browse-dirty");
	});

	test("omits the git chip without a status", () => {
		expect(directoryPage()).not.toContain('class="bf-tag browse-git');
	});
});

describe("directory page", () => {
	test("escapes names, marks the current node, and adds thumbnails", () => {
		const html = directoryPage({
			rel: "sub",
			listing: listing([
				entry({ name: "sub", rel: "sub", isDir: true, kind: "directory" }),
				entry({ name: "image.png", rel: "image.png", isImage: true, kind: "image", size: 100 }),
				entry({ name: 'a"<b>.txt', rel: 'a"<b>.txt', size: 5 }),
			]),
			thumbnails: true,
			maxThumbBytes: 5_000_000,
		});
		expect(html).toContain('aria-current="page"');
		expect(html).toContain('<img class="bf-table__thumb"');
		expect(html).toContain("&lt;b&gt;");
		expect(html).not.toContain(`a"<b>`);
	});

	test("reports truncation and empty folders", () => {
		expect(directoryPage()).toContain("This folder is empty.");
		const truncated = directoryPage({
			listing: listing([entry({ name: "one", rel: "one" })], 5, true),
		});
		expect(truncated).toContain("first 1 of 5");
	});

	test("names the root listing after the served folder", () => {
		const html = directoryPage({ rootLabel: "/srv/aurora" });
		expect(html).toContain('id="page-title">aurora</h1>');
		expect(html).not.toContain('id="page-title">/</h1>');
	});

	test("gives a folder listing breadcrumbs back to the root", () => {
		// The root needs no path home; a subfolder walks up through its ancestors, and the current
		// folder is the one segment that is not a link.
		expect(directoryPage()).not.toContain('class="browse-crumbs"');
		const sub = directoryPage({ rel: "src/billing" });
		expect(sub).toContain('<nav class="browse-crumbs" aria-label="Folder path">');
		expect(sub).toContain('href="/browse/"');
		expect(sub).toContain('href="/browse/src"');
		expect(sub).toContain('<span class="browse-crumbs__here" aria-current="page">billing</span>');
		expect(sub).toContain('id="page-title">billing</h1>');
		expect(directoryPage({ base: "/files", rel: "sub" })).toContain('href="/files/browse/"');
		expect(BROWSE_CSS).toContain(".browse-crumbs{display:flex");
	});

	test("keeps folder glyphs in muted ink so code keeps the accent role", () => {
		const html = directoryPage({
			listing: listing([
				entry({ name: "sub", rel: "sub", isDir: true, kind: "directory", size: 0 }),
				entry({ name: "a.ts", rel: "a.ts", size: 12 }),
			]),
		});
		expect(html).toContain('<svg class="browse-cat dir"');
		expect(html).toContain('<svg class="browse-cat "');
		expect(BROWSE_CSS).toContain(".browse-cat.doc,.browse-cat.dir{color:var(--muted)}");
	});

	test("marks rows with sort keys and headers as sortable", () => {
		const html = directoryPage({
			listing: listing([
				entry({ name: "sub", rel: "sub", isDir: true, kind: "directory", size: 0 }),
				entry({ name: "a.txt", rel: "a.txt", size: 12 }),
			]),
		});
		expect(html).toContain('data-sort="name"');
		expect(html).toContain('data-sort="size"');
		expect(html).toContain('data-sort="mtime"');
		expect(html).toContain('aria-sort="ascending"');
		expect(html).toContain('data-dir="1"');
		expect(html).toContain('data-dir="0"');
		expect(html).toContain('data-size="12"');
		expect(html).toContain(`data-mtime="${MTIME_MS}"`);
	});

	test("renders a broken symlink as a non-link", () => {
		const html = directoryPage({
			listing: listing([
				entry({ name: "dangling", rel: "dangling", isSymlink: true, broken: true, kind: "binary", size: 0 }),
			]),
		});
		expect(html).toContain('class="browse-broken" title="broken symbolic link"');
		expect(html).not.toContain('href="/view/dangling"');
	});

	test("draws every shortcut sheet from the page's one key map", () => {
		// The sheet and the handler are one vocabulary: `r` is Review, never a raw toggle, and a page
		// with no numbered lines leaves the wrap and copy-ref rows out rather than promising them.
		const directory = directoryPage();
		expect(directory).toContain('<dt><kbd class="bf-kbd">r</kbd></dt><dd>Review: the diff</dd>');
		expect(directory).toContain('<dt><kbd class="bf-kbd">⇧R</kbd></dt><dd>Reload the page</dd>');
		expect(directory).toContain("<dd>Fold or expand every folder</dd>");
		expect(directory).not.toContain("Wrap the lines");
		expect(directory).not.toContain("Copy the selected reference");

		const text = filePage("sub/b.md", textView(["x"]));
		expect(text).toContain('<dt><kbd class="bf-kbd">u</kbd></dt><dd>Wrap the lines</dd>');
		expect(text).toContain('<dt><kbd class="bf-kbd">y</kbd></dt><dd>Copy the selected reference</dd>');

		const markdown = filePage("sub/b.md", markdownView(["# hi"]));
		expect(markdown).toContain("Review: the diff");
		expect(markdown).not.toContain("Toggle rendered and raw");
		expect(markdown).not.toContain('<dt><kbd class="bf-kbd">u</kbd></dt>');

		const image = filePage("sub/i.png", imageView());
		expect(image).not.toContain('<dt><kbd class="bf-kbd">u</kbd></dt>');
		expect(image).not.toContain("Copy the selected reference");

		const error = renderErrorPage({ base: "", rootLabel: ROOT_LABEL, status: 404, message: "gone", tree: TREE });
		expect(error).toContain("Review: the diff");
		expect(error).not.toContain('<dt><kbd class="bf-kbd">u</kbd></dt>');
		expect(error).not.toContain("Copy the selected reference");
	});

	test("publishes the fold-all control in the rail's foot, and the quick-open trigger", () => {
		const html = directoryPage();
		expect(html).toContain('id="fold-all"');
		expect(html).toContain('title="Fold or expand every folder"');
		expect(html).toContain("<dd>Fold or expand every folder</dd>");
		expect(html).toContain('id="quick-open"');
		expect(html).toContain('aria-haspopup="dialog"');
		// The control is the rail's foot: it sits below the list it acts on, in the box that does not
		// scroll away, and not inside a row — a row is one link now.
		const fold = html.indexOf('id="fold-all"');
		expect(fold).toBeGreaterThan(html.indexOf("</nav>"));
		expect(html.slice(fold - 120, fold)).toContain('class="bf-rail__foot"');
	});

	test("shows the changes chip with its totals, or a hidden shell when live", () => {
		const two = directoryPage({
			summary: changeSummary([changedFile({ rel: "a.ts" }), changedFile({ rel: "b.ts" })], 12, 4),
		});
		expect(two).toContain('class="bf-tag browse-changes" id="browse-changes"');
		expect(two).toContain("2 changes");
		expect(two).toContain("+12");
		expect(two).toContain("−4");
		// The chip is a count, not a way into the diff: the review page is its own entry.
		expect(two).not.toContain('href="/review');

		expect(directoryPage({ summary: changeSummary([changedFile({ rel: "a.ts" })]) })).toContain("1 change");
		expect(directoryPage({ summary: changeSummary([]) })).not.toContain('class="bf-tag browse-changes"');
		expect(directoryPage()).not.toContain('class="bf-tag browse-changes"');

		const shell = directoryPage({ live: { intervalMs: 3000 } });
		expect(shell).toContain('id="browse-changes" hidden');
		expect(directoryPage({ live: { intervalMs: 3000 }, summary: changeSummary([changedFile()]) })).not.toContain(
			'id="browse-changes" hidden',
		);
	});

	test("marks changed files and their directories in the listing and tree", () => {
		const html = directoryPage({
			listing: listing([
				entry({ name: "sub", rel: "sub", isDir: true, kind: "directory", size: 0 }),
				entry({ name: "a.txt", rel: "a.txt", size: 12 }),
			]),
			summary: changeSummary([changedFile({ rel: "sub/b.md" }), changedFile({ rel: "a.txt" })]),
		});
		expect(html).toContain('class="browse-change"');
		expect(html).toContain('title="uncommitted changes"');
		expect((html.match(/class="browse-change"/g) ?? []).length).toBeGreaterThanOrEqual(3);
	});
});

describe("a page served under a prefix", () => {
	// The base is whatever prefix the page is mounted on, and every URL it emits has to carry it:
	// a renderer that assumes the origin's root works alone and 404s beside `/board`. These cases
	// use `/files` as a stand-in, so a base that is not the shipped `/code` is covered too.

	test("writes the base on the document, its theme, and its script", () => {
		const html = filePage("sub/b.md", textView(["x"]), { base: "/files" });
		expect(html).toContain('<html lang="en" data-base="/files">');
		expect(html).toContain('<script src="/files/theme.js"></script>');
		expect(html).toContain(`<script type="module" src="/files${BROWSE.client}"></script>`);
	});

	test("writes the tree, the thumbnails, and the breadcrumbs under it", () => {
		const html = directoryPage({
			base: "/files",
			rel: "sub",
			listing: listing([entry({ name: "i.png", rel: "sub/i.png", kind: "image", isImage: true })], 1),
			thumbnails: true,
			maxThumbBytes: 1_000,
		});
		expect(html).toContain('href="/files/browse/"');
		expect(html).toContain('href="/files/browse/sub"');
		expect(html).toContain('href="/files/view/sub/i.png"');
		expect(html).toContain('src="/files/raw/sub/i.png"');
	});

	test("writes a file page's own actions, its image, and its Markdown links", () => {
		const markdown = filePage("sub/b.md", markdownView(["# hi", "", "[x](docs/x.md)"], {}), { base: "/files" });
		expect(markdown).toContain('href="/files/view/sub/b.md?raw=1"');
		expect(markdown).toContain('href="/files/raw/sub/b.md"');
		expect(markdown).toContain('href="/files/view/sub/docs/x.md"');
		const image = filePage("sub/i.png", imageView(), { base: "/files" });
		expect(image).toContain('src="/files/raw/sub/i.png"');
	});

	test("writes the changes chip's count, and the crossing that reads it", () => {
		const changes = renderChanges(
			{ count: 2, files: new Set(["a.ts"]), dirs: new Set(), insertions: 3, deletions: 1 },
			undefined,
			"/code/review",
		);
		expect(changes).toContain("2 changes");
		expect(changes).toContain("browse-changes__dot");
		// The chip crosses to the drawing that reads the same change, and a count of zero carries no
		// address — the page's rule for every crossing.
		expect(changes).toContain('href="/code/review"');
		const empty = { count: 0, files: new Set<string>(), dirs: new Set<string>(), insertions: 0, deletions: 0 };
		expect(renderChanges(empty, undefined, "/code/review")).toBe("");
	});

	test("writes the error page's way back, and a Markdown link and raw-HTML tag under it", () => {
		expect(
			renderErrorPage({
				base: "/files",
				rootLabel: ROOT_LABEL,
				status: 404,
				message: "gone",
				tree: TREE,
			}),
		).toContain('href="/files/browse/"');
		expect(renderMarkdown("[x](docs/x.md)", "", { base: "/files" })).toContain('href="/files/view/docs/x.md"');
		expect(renderMarkdown("![i](i.png)", "docs", { base: "/files" })).toContain('src="/files/raw/docs/i.png"');
		expect(htmlBlock('<a href="docs/x.md">x</a>', UNDER_FILES)).toBe('<a href="/files/view/docs/x.md">x</a>');
		expect(hrefFor({ rel: "sub", isDir: true }, "/files")).toBe("/files/browse/sub");
	});
});
