/**
 * One file's page: the content it prints, the error page that stands in for one, and the
 * dates it carries.
 */

import { describe, expect, test } from "bun:test";
import { localTimeMs } from "../../../../../../test/helpers/fixtures/file-browse.ts";
import { CLIENT_JS } from "./client.ts";
import { formatDate, renderErrorPage } from "./html.ts";
import { BROWSE_CSS } from "./styles.ts";
import {
	MTIME_MS,
	ROOT_LABEL,
	TREE,
	textView,
	markdownView,
	filePage,
	changedFile,
	changeSummary,
} from "../../../../../../test/helpers/file-browse-view.ts";

/**
 * The card head's boxes: the row that sits beside the file's name, the disclosure that ends it,
 * and the list that disclosure holds. A case reads them apart because the count on the row is the
 * point — the actions still exist, one click in. The page carries the rail's own disclosure above
 * the card, so the menu's close tag is the first one after its open tag.
 */
function headParts(html: string): { row: string; menu: string; list: string } {
	const start = html.indexOf('<details class="bf-menu');
	expect(start).toBeGreaterThan(-1);
	const end = html.indexOf("</details>", start);
	expect(end).toBeGreaterThan(start);
	return {
		row: html.slice(html.indexOf('<span class="browse-head-actions">'), start),
		menu: html.slice(start, end),
		list: html.slice(html.indexOf('<div class="bf-menu__list">', start), end),
	};
}

describe("file page", () => {
	test("folds the copies and the download into the head's one menu, in their order", () => {
		// Six words beside a file's name was the row: the two copies, a reference and the download
		// are actions a reader asks for once, so they sit behind one trigger and keep their
		// attributes — the client binds by id and attribute, not by position.
		const { row, menu, list } = headParts(filePage("sub/b.md", markdownView(["# hi", "", "text"])));
		expect(menu).toContain('id="file-menu"');
		expect(menu).toContain('aria-label="More file actions"');
		expect(row).not.toContain("data-copy=");
		expect(row).not.toContain("download");
		expect(list).toMatch(
			/data-copy="content"[^>]*>copy contents<\/button><button[^>]*data-copy="path"[^>]*>copy path<\/button><a class="bf-btn bf-menu__item" href="\/raw\/sub\/b\.md" download>download<\/a><\/div>/,
		);
	});

	test("keeps the two mode controls on the row, and the menu to the actions", () => {
		// The view strip and the wrap toggle change what is drawn, so they are the row; the
		// disclosure is what a reader acts with.
		const rendered = headParts(filePage("sub/b.md", markdownView(["# hi"])));
		expect(rendered.row).toContain('id="browse-view"');
		expect(rendered.row).not.toContain('id="wrap-toggle"');
		expect(rendered.list).not.toContain('id="wrap-toggle"');

		const raw = headParts(filePage("sub/b.md", markdownView(["# hi"]), { markdownRaw: true }));
		expect(raw.row).toContain('id="wrap-toggle"');
		expect(raw.list).not.toContain('id="wrap-toggle"');

		const text = headParts(filePage("a.txt", textView(["x"])));
		expect(text.row).toContain('id="wrap-toggle"');
		expect(text.row).not.toContain('id="browse-view"');
	});

	test("gives an image the menu's two actions and no copy of contents", () => {
		const { menu, list } = headParts(
			filePage("image.png", { kind: "image", size: 68, mtimeMs: MTIME_MS, mime: "image/png" }),
		);
		expect(menu).toContain('id="file-menu"');
		expect(list).not.toContain('data-copy="content"');
		expect(list).toContain('data-copy="path"');
		expect(list).toContain('href="/raw/image.png" download');
	});

	test("renders text lines with line numbers and a download link", () => {
		const html = filePage("a.txt", textView(["hello", ""]));
		expect(html).toContain('<span class="bf-code__line">hello</span>');
		expect(html).toContain('href="/raw/a.txt"');
		expect(html).toContain("download");
	});

	test("highlights a code file but leaves plain text alone", () => {
		const file = textView(["const x = 1;"]);
		expect(filePage("a.js", file)).toContain('<span class="tok-keyword">const</span>');
		expect(filePage("a.txt", file)).toContain('<span class="bf-code__line">const x = 1;</span>');
	});

	test("renders a Markdown page with a raw toggle and copy actions", () => {
		const html = filePage("sub/b.md", markdownView(["# hi", "", "some **bold** text"]));
		expect(html).toContain('<article class="bf-md">');
		expect(html).toContain('<h1 id="hi">hi</h1>');
		expect(html).toContain("<strong>bold</strong>");
		expect(html).toContain('href="/view/sub/b.md?raw=1"');
		expect(html).toContain('data-copy="content"');
		expect(html).toContain('data-value="sub/b.md"');
		expect(html).not.toContain('id="wrap-toggle"');
		expect(html).toContain("Toggle rendered and raw");
		// A Markdown page is flat: no card frame, no duplicate head row, its path row is the page's one
		// h1 on the pane's head, and its actions ride the control row's right end.
		expect(html).toContain('class="bf-app__main bf-pane browse-page browse-measure browse-file browse-markdown"');
		expect(html).toContain('<div class="browse-content-head"><h1 class="browse-content-head__title">');
		expect(html).toContain('<div class="bf-app__actions"><span class="browse-head-actions">');
		expect(html).not.toContain('<div class="bf-record">');
		expect(html).not.toContain('class="bf-record__head"');
	});

	test("renders raw Markdown with a wrap toggle and a rendered link", () => {
		const html = filePage("sub/b.md", markdownView(["# hi"]), { markdownRaw: true });
		expect(html).toContain(
			'<pre class="bf-code bf-code--numbered bf-code--wrap" data-path="sub/b.md" tabindex="0" aria-label="sub/b.md">',
		);
		expect(html).toContain('id="wrap-toggle"');
		expect(html).toContain('href="/view/sub/b.md"');
		expect(html).not.toContain('class="bf-md"');
		// Raw shares the flat cardless page: same pane head h1 and control-row actions, no record card.
		expect(html).toContain('class="bf-app__main bf-pane browse-page browse-file browse-markdown"');
		expect(html).toContain('<h1 class="browse-content-head__title">');
		expect(html).not.toContain('<div class="bf-record">');
	});

	test("offers a code reference where lines are numbered", () => {
		// The button and the key both need the file's path and its line spans, which is
		// why the numbered pre names the file and the sheet lists `y`. It sits in the menu,
		// disabled until a selection gives it a range.
		const text = filePage("a.txt", textView(["hello", "world"]));
		expect(text).toContain('data-path="a.txt"');
		expect(headParts(text).list).toContain('id="copy-reference" disabled');
		expect(text).toContain("Copy a reference to the selected lines");

		const raw = filePage("sub/b.md", markdownView(["# hi"]), { markdownRaw: true });
		expect(raw).toContain('id="copy-reference"');
	});

	test("offers no reference where no line is numbered", () => {
		const rendered = filePage("sub/b.md", markdownView(["# hi", "text"]));
		expect(rendered).not.toContain('id="copy-reference"');
		expect(rendered).not.toContain("Copy a reference");
		// The tree rows carry data-path too, so the absence to assert is the numbered pre.
		expect(rendered).not.toContain('<pre class="bf-code bf-code--numbered"');

		const image = filePage("image.png", { kind: "image", size: 68, mtimeMs: MTIME_MS, mime: "image/png" });
		expect(image).not.toContain('id="copy-reference"');
	});

	test("ships the reference copy as one client function set", () => {
		// The range is read from the DOM's own line spans, so the client source is the
		// only place the mapping exists; a broken selector would copy nothing.
		expect(CLIENT_JS).toContain("function captureReference()");
		expect(CLIENT_JS).toContain("function copyReference()");
		expect(CLIENT_JS).toContain('from.closest("pre[data-path]")');
		// The key is the map's, not a literal the handler typed: `y` is the row whose action is
		// `copy-ref`, and the map travels into the client as data (a spliced body cannot import).
		expect(CLIENT_JS).toContain('"key":"y","action":"copy-ref"');
		expect(CLIENT_JS).toContain('if (action === "copy-ref"');
		expect(CLIENT_JS).toContain("Select lines in the code to copy a reference.");
	});

	test("renders an image through the raw route", () => {
		const html = filePage("image.png", { kind: "image", size: 68, mtimeMs: MTIME_MS, mime: "image/png" });
		expect(html).toContain('<img src="/raw/image.png"');
	});

	test("renders the too-large and binary states without a code block", () => {
		const tooLarge = filePage(
			"big.bin",
			{ kind: "tooLarge", size: 9_000_000, mtimeMs: MTIME_MS, mime: "" },
			{
				maxFileBytes: 4096,
			},
		);
		expect(tooLarge).toContain("Larger than the 4.0 kB inline limit.");
		expect(tooLarge).toContain('href="/raw/big.bin"');
		expect(tooLarge).not.toContain('<pre class="bf-code');

		const binary = filePage("bin.dat", {
			kind: "binary",
			size: 6,
			mtimeMs: MTIME_MS,
			mime: "application/octet-stream",
		});
		expect(binary).toContain("Looks like a binary file.");
		expect(binary).toContain("6 B · application/octet-stream");
		expect(binary).toContain('href="/raw/bin.dat"');
	});

	test("gives a changed file's head the way into its diff, and an unchanged one none", () => {
		// The crossing is drawn only where the diff holds the file: the page carries the change index
		// the tree is marked from, so a file it does not name has no diff to open — and a link to a
		// page that would refuse it is a link to nothing.
		const changed = filePage("a.ts", textView(["x"]), { summary: changeSummary([changedFile()]) });
		expect(changed).toContain('href="/code/review/new?file=a.ts"');
		expect(changed).toContain("view diff");
		// The change itself is still marked on the row and counted in the header chip.
		expect(changed).toContain('class="bf-tag browse-changes"');
		// A file the index does not name keeps its head free of a way into the diff.
		const unchanged = filePage("a.txt", textView(["x"]), { summary: changeSummary([changedFile()]) });
		expect(unchanged).not.toContain("view diff");
		expect(filePage("a.txt", textView(["x"]), {})).not.toContain("view diff");
	});

	test("states the file's path once, on the pane's row, and escapes the footer path", () => {
		const html = filePage("a<b>.txt", textView(["x"]));
		// The pane's row is where every file says what it is: the path it lives at, then its kind,
		// size and date. A non-Markdown file is flat too — no record card, no second head row, and its
		// actions ride the control row's right end.
		expect(html).toContain('<div class="bf-pane__head">');
		expect(html).toContain('<span class="browse-content-head__name">a&lt;b&gt;.txt</span>');
		expect(html).toContain('<span class="browse-content-head__dir"></span>');
		expect(html).toContain('<span class="bf-record__meta">Text · ');
		expect(html).toContain('class="bf-app__main bf-pane browse-page browse-file"');
		expect(html).toContain('<div class="browse-content-head"><h1 class="browse-content-head__title">');
		expect(html).toContain('<div class="bf-app__actions"><span class="browse-head-actions">');
		expect(html).not.toContain('<div class="bf-record">');
		expect(html).not.toContain('class="bf-record__head"');
		expect(html).not.toContain("browse-file-facts");
		expect(html).not.toContain("application/octet-stream");
		expect(html).toContain('<div class="bf-app__ctl browse-bar">');
		// The footer states the path once, escaped, and the frame wraps it in the one span a client reads.
		expect(html).toContain("a&lt;b&gt;.txt</span></footer>");
	});

	test("links every folder in the path, and never the leaf, and keeps the row one line tall", () => {
		// Every folder is a page this server answers, so the row is one crumb per level and the hrefs
		// accumulate: view has to point at src/view, not at view. The leaf is the file, so it is the one
		// part that stays text — a link to the page the reader is already on is a dead control.
		const html = filePage("src/view/html.ts", textView(["x"]));
		expect(html).toContain('<span class="browse-content-head__path" title="src/view/html.ts">');
		expect(html).toContain(
			'<a href="/browse/src" title="Browse src/">src/</a><a href="/browse/src/view" title="Browse src/view/">view/</a></span>',
		);
		expect(html).not.toContain(">html.ts</a>");
		// A file at the served root has no folder to link: the row starts with the name.
		expect(filePage("a.txt", textView(["x"]))).toContain(
			'<span class="browse-content-head__dir"></span><span class="browse-content-head__name">a.txt</span>',
		);
		// The crumbs wear the link colour the reset gives every anchor, not the row's muted ink; the leaf
		// is the ink the card's title wears. The hover underline is the only decoration either carries.
		expect(BROWSE_CSS).toContain(".browse-content-head__dir{color:var(--muted)}");
		expect(BROWSE_CSS).toContain(
			".browse-content-head__dir a:hover,.browse-content-head__dir a:focus-visible{text-decoration:underline}",
		);
		expect(BROWSE_CSS).toContain(".browse-content-head__name{color:var(--text)}");
		// The row is the kit's pane head, narrowed by this page: its own height rather than a chrome band,
		// no inset of its own, and no hairline over a card that is no longer there.
		expect(BROWSE_CSS).toContain(
			".browse-file .bf-pane__head{min-height:0;padding:var(--space-3) 0 var(--space-2);border-bottom:0}",
		);
		expect(BROWSE_CSS).toContain(".browse-file .bf-pane__content{padding-top:0}");
		expect(BROWSE_CSS).toContain(".browse-file .bf-code{background:none}");
	});
});

describe("error page", () => {
	test("renders the status, the reason, and a way back", () => {
		const html = renderErrorPage({
			base: "",
			rootLabel: ROOT_LABEL,
			status: 404,
			message: "That page does not exist.",
			tree: TREE,
		});
		expect(html).toContain("browse · 404");
		expect(html).toContain('<div class="bf-empty__code">404</div>');
		expect(html).toContain("That page does not exist.");
		expect(html).toContain('<a href="/browse/">back to the served folder</a>');
	});

	test("escapes the message instead of rendering it", () => {
		const html = renderErrorPage({
			base: "",
			rootLabel: ROOT_LABEL,
			status: 400,
			message: '<script>alert("x")</script>',
			tree: TREE,
		});
		expect(html).not.toContain("<script>alert");
		expect(html).toContain("&lt;script&gt;");
	});
});

describe("dates", () => {
	test("formats a local timestamp and a non-date", () => {
		expect(formatDate(localTimeMs(2026, 9, 8, 20, 31))).toBe("Oct 8 20:31");
		expect(formatDate(Number.NaN)).toBe("—");
	});
});
