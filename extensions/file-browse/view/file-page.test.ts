/**
 * One file's page: the content it prints, the error page that stands in for one, the
 * breadcrumbs above it, and the dates it carries.
 */

import { describe, expect, test } from "bun:test";
import { localTimeMs } from "../../../test/helpers/fixtures/file-browse.ts";
import { CLIENT_JS } from "./client.ts";
import { formatDate, renderBreadcrumbs, renderErrorPage } from "./html.ts";
import {
	MTIME_MS,
	ROOT_LABEL,
	TREE,
	textView,
	markdownView,
	filePage,
	changedFile,
	changeSummary,
} from "../../../test/helpers/file-browse-view.ts";

describe("file page", () => {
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
	});

	test("renders raw Markdown with a wrap toggle and a rendered link", () => {
		const html = filePage("sub/b.md", markdownView(["# hi"]), { markdownRaw: true });
		expect(html).toContain(
			'<pre class="bf-code bf-code--numbered" data-path="sub/b.md" tabindex="0" aria-label="sub/b.md">',
		);
		expect(html).toContain('id="wrap-toggle"');
		expect(html).toContain('href="/view/sub/b.md"');
		expect(html).not.toContain('class="bf-md"');
	});

	test("offers a code reference where lines are numbered", () => {
		// The button and the key both need the file's path and its line spans, which is
		// why the numbered pre names the file and the sheet lists `y`.
		const text = filePage("a.txt", textView(["hello", "world"]));
		expect(text).toContain('data-path="a.txt"');
		expect(text).toContain('id="copy-reference"');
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
		expect(CLIENT_JS).toContain('event.key === "y"');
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

	test("keeps a changed file's head free of a way into the diff", () => {
		const html = filePage("a.txt", textView(["x"]), {});
		expect(html).not.toContain('href="/review');
		// The change itself is still marked on the row and counted in the header chip.
		expect(filePage("a.txt", textView(["x"]), { summary: changeSummary([changedFile()]) })).toContain(
			'class="bf-tag browse-changes"',
		);
	});

	test("states the file's facts once, on the pane's head, and escapes the footer path", () => {
		const html = filePage("a<b>.txt", textView(["x"]));
		// The pane's head is the one place the facts are said: the record's head repeats none of it.
		expect(html).toContain('<span class="bf-note browse-file-facts">');
		expect(html).not.toContain('class="bf-record__meta"');
		expect(html).not.toContain("application/octet-stream");
		// The control row is the header's, so the record's head carries none of the page's controls.
		expect(html).toContain('<div class="bf-app__ctl browse-bar">');
		expect(html).toContain("a&lt;b&gt;.txt</span></footer>");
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

describe("breadcrumbs", () => {
	test("renders ancestor segments as links and stops before the current page", () => {
		const html = renderBreadcrumbs("sub/extensions", "");
		expect(html).toContain('<a href="/browse/sub">sub</a>');
		expect(html).not.toContain("extensions</span>");
	});

	test("marks home current at the root", () => {
		expect(renderBreadcrumbs("", "")).toContain(`aria-current="page">home</span>`);
	});
});

describe("dates", () => {
	test("formats a local timestamp and a non-date", () => {
		expect(formatDate(localTimeMs(2026, 9, 8, 20, 31))).toBe("Oct 8 20:31");
		expect(formatDate(Number.NaN)).toBe("—");
	});
});
