/**
 * The pages a route renders: the shell's chrome, the directory listing, and the same
 * page served under a prefix — the three shapes a reader arrives on.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "../../../lib/surface/web/components.ts";
import { WEB_RESET_CSS } from "../../../lib/surface/web/reset.ts";
import { WEB_SHELL_CSS } from "../../../lib/surface/web/shell.ts";
import { WEB_THEME_CSS } from "../../../lib/surface/web/tokens.ts";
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
} from "../../../test/helpers/file-browse-view.ts";
import { renderChanges } from "./chrome.ts";
import { CLIENT_JS } from "./client.ts";
import { formatDate, hrefFor, renderErrorPage } from "./html.ts";
import { renderMarkdown } from "./markdown.ts";
import { PALETTE_CLIENT_JS } from "./palette.ts";
import { BROWSE_CSS } from "./styles.ts";
import { TREE_CLIENT_JS } from "./tree.ts";

describe("page chrome", () => {
	test("renders the skip link, tree, filter, theme toggle, and keyboard sheet", () => {
		const html = directoryPage();
		expect(html).toContain('href="#main"');
		expect(html).toContain('id="main"');
		expect(html).toContain('id="copy-status"');
		expect(html).toContain('id="tree-empty"');
		expect(html).toContain('id="theme-toggle"');
		expect(html).toContain('src="/theme.js"');
		expect(html).toContain('id="keys-open"');
		expect(html).toContain('id="keys-dialog" hidden');
		expect(html).not.toContain('<div class="bf-app__rule">');
		expect(html).toContain('<details class="bf-app__sidebar browse-sidebar" open>');
		expect(html).toContain("<noscript>");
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
			expect(() => new Function(source), name).not.toThrow();
		}
	});

	test("keeps a phone's card head to whole controls, wrapped rather than scrolled", () => {
		// The download belongs to the action group so one narrow rule covers the file
		// and diff heads together. Below 520px the group takes the head's own rows: one
		// line scrolled instead, and the last control was clipped mid-label.
		const html = filePage("sub/b.md", markdownView(["# hi"]));
		expect(html).toContain('title="Copy the root-relative path">copy path</button>');
		expect(html).toMatch(
			/copy path<\/button><a class="bf-btn" href="\/raw\/sub\/b\.md" download>download<\/a><\/span>/,
		);
		expect(BROWSE_CSS).toContain(".browse-head-actions{max-width:100%;flex-wrap:wrap;overflow-x:visible}");
		expect(BROWSE_CSS).toContain(".browse-head-actions>*{flex:0 0 auto}");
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
		// No diff of this page's owns a rule any more: the review page dresses the one that does.
		expect(BROWSE_CSS).not.toContain(".bf-diff");
	});

	test("keeps the listing and the Markdown column inside their panes", () => {
		const listingHtml = directoryPage();
		expect(listingHtml).toContain("table-layout:fixed");
		expect(listingHtml).toContain("@media not (max-width:860px){");
		expect(listingHtml).toContain(".browse-sidebar{position:relative;overflow:hidden}");
		expect(listingHtml).toContain(".browse-side .bf-tree{flex:1 1 auto;min-height:0;overflow:auto}");
		expect(listingHtml).not.toMatch(/max-width:1[24]00px/);

		const prose = filePage("sub/b.md", markdownView(["# hi"]));
		// `browse-doc` is the column's: the measure, the one edge and the rail's own facts live on it.
		expect(prose).toContain('class="bf-app__main browse-page browse-measure browse-doc"');
		// The document's plane is the record's, which is the one thing this page still says about its
		// own Markdown: the measure, the wide column, the cell floor and the fade are the kit's.
		expect(prose).toContain("--md-plane:var(--surface)");
		expect(prose).not.toContain("--browse-measure");
		expect(prose).not.toContain("browse-table-more");
	});

	test("floors a table's cells so a narrow pane scrolls instead of stacking", () => {
		// Auto layout starves the prose column against a nowrapped code span, and a cell of one word per
		// line turns a ten-row table into a 2000px strip. The floor is the kit's now, keyed on the
		// frame — the pane — and not on the window, which is what a sidebar makes different.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md .md-table-frame{position:relative;container-type:inline-size}");
		expect(WEB_COMPONENTS_CSS).toContain("@container (max-width:600px){.bf-md td{min-width:14em}}");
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

	test("publishes the fold-all control and the quick-open trigger", () => {
		const html = directoryPage();
		expect(html).toContain('id="fold-all"');
		expect(html).toContain('title="Fold or expand every folder"');
		expect(html).toContain("<dd>Fold or expand every folder</dd>");
		expect(html).toContain('id="quick-open"');
		expect(html).toContain('aria-haspopup="dialog"');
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
	// The mount names the page's namespace (`/files`), and every URL it emits has to carry
	// it: a renderer that assumes the origin's root works alone and 404s beside `/board`.

	test("writes the base on the document, its theme, and its script", () => {
		const html = filePage("sub/b.md", textView(["x"]), { base: "/files" });
		expect(html).toContain('<html lang="en" data-base="/files">');
		expect(html).toContain('<script src="/files/theme.js"></script>');
		expect(html).toContain('<script src="/files/app.js" defer></script>');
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

	test("writes the changes chip's count, and no address into another page", () => {
		const changes = renderChanges(
			{ count: 2, files: new Set(["a.ts"]), dirs: new Set(), insertions: 3, deletions: 1 },
			undefined,
		);
		expect(changes).toContain("2 changes");
		expect(changes).toContain("browse-changes__dot");
		expect(changes).not.toContain("href=");
		expect(changes).not.toContain("/review");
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
		const html = filePage("sub/b.md", markdownView(["# hi"]), { summary: changeSummary([changedFile({ rel: "sub/b.md" })]) });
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
