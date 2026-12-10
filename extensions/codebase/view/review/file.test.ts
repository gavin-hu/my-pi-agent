import { describe, expect, test } from "bun:test";
import type { DiffLine } from "../../../../lib/surface/diff/parse.ts";
import { liveStream } from "../../../../lib/surface/stream/client.ts";
import { CODE_WRAP_MAX_PX } from "../../../../lib/surface/web/components/code.ts";
import { duplicateDeclarations, duplicateFunctions, unfilledPlaceholders } from "../../../../test/helpers/bundle.ts";
import { comparisonOf } from "../../../../test/helpers/review-scope.ts";
import { FILE_CLIENT_JS } from "./file-client.ts";
import { renderReviewFile } from "./file.ts";

/** One file's context lines, numbered the way `ReviewReader.text` hands them over. */
function text(...lines: string[]): DiffLine[] {
	return lines.map((body, index) => ({ kind: "ctx", text: body, oldNo: index + 1, newNo: index + 1 }));
}

const input = (over: Partial<Parameters<typeof renderReviewFile>[0]> = {}) => ({
	base: "/codebase/review",
	scope: comparisonOf("branch", "origin/main"),
	preset: "branch" as const,
	rel: "lib/surface/http/mount.ts",
	repo: "my-pi-agent",
	comparison: "bd2c0655 → 5458259",
	lines: text("const grace = 1000;", "mount(prefix, grace);"),
	binary: false,
	truncated: false,
	...over,
});

describe("the file view", () => {
	test("draws the whole file in the kit's one counted panel, with a way back to the comparison", () => {
		const html = renderReviewFile(input());
		expect(html).toContain('data-path="lib/surface/http/mount.ts"');
		// One row per line, numbered by the kit's counter: a file's rows carry no sign and no second column.
		const pre = html.slice(html.indexOf('<pre class="bf-code'), html.indexOf("</pre>"));
		expect(pre).toStartWith('<pre class="bf-code bf-code--numbered bf-code--wrap"');
		expect([...pre.matchAll(/class="bf-code__line"/g)]).toHaveLength(2);
		expect(pre).not.toContain("browse-diff-no");
		expect(pre).not.toContain("browse-diff-sign");
		expect(html).toContain("mount(prefix, grace);");
		// The way back names the comparison, and the section the fuller page would draw: a link with no
		// provenance still falls back to the review's first section.
		expect(html).toContain('id="rv-back" href="/codebase/review/new?scope=branch#rv-file-0"');
		// The review's own page: no address into another page's prefix.
		expect(html).not.toContain('href="/files');
	});

	test("returns to the page the reader left, at the line it was given", () => {
		// A section index on the full review, and the focused page's single section: the hash is what the
		// review page already parses, so the way back needs no new code on the page it returns to.
		expect(renderReviewFile(input({ back: { to: "section", index: 3 }, line: 42 }))).toContain(
			'id="rv-back" href="/codebase/review/new?scope=branch#rv-file-3:42"',
		);
		expect(renderReviewFile(input({ back: { to: "focus" }, line: 42 }))).toContain(
			'id="rv-back" href="/codebase/review/new?scope=branch&amp;file=lib%2Fsurface%2Fhttp%2Fmount.ts#rv-file-0:42"',
		);
		// No line named: the file's section, with no cursor to place.
		expect(renderReviewFile(input({ back: { to: "section", index: 3 } }))).toContain(
			'id="rv-back" href="/codebase/review/new?scope=branch#rv-file-3"',
		);
	});

	test("draws the panel wrapped, and wires the control that says otherwise", () => {
		const html = renderReviewFile(input());
		// A file reads across the pane, so the page draws the panel wrapped and the button starts
		// pressed: the mode is spent once, on the panel and on the control, so the two cannot disagree.
		const pre = html.slice(html.indexOf('<pre class="bf-code'), html.indexOf("</pre>"));
		expect(pre).toContain("bf-code--wrap");
		expect(pre).not.toContain("bf-code--nowrap");
		expect(html).toContain('id="rv-wrap"');
		expect(html).toContain('aria-pressed="true"');
		expect(html).toContain('src="/codebase/review/file.js"');
		// The script starts from the panel's own class: this page keeps no stored choice, and no
		// fragment reads the window to decide what the server already drew.
		expect(FILE_CLIENT_JS).toContain('classList.contains("bf-code--wrap")');
		// The theme fragment reads the window for the reader's colour scheme, so the check is the wrap
		// query itself: no fragment of this page asks how wide it is.
		expect(FILE_CLIENT_JS).not.toContain(`(max-width:${CODE_WRAP_MAX_PX}px)`);
		expect(FILE_CLIENT_JS).not.toContain("narrowWindow");
		// A page that serves no key sheet draws no trigger for one; the toggle is the header's.
		expect(html).not.toContain('id="keys-open"');
		expect(html).toContain('id="theme-toggle"');
	});

	test("names the repository it read and the comparison it came from", () => {
		const html = renderReviewFile(input());
		expect(html).toContain("my-pi-agent");
		expect(html).toContain("bd2c0655 → 5458259");
	});

	test("makes the text a named tab stop, so the scroll region is reachable", () => {
		const html = renderReviewFile(input());
		expect(html).toContain('tabindex="0"');
		expect(html).toContain('aria-label="lib/surface/http/mount.ts"');
	});

	test("says a binary file has no text, and draws no code block for it", () => {
		const html = renderReviewFile(input({ binary: true, lines: [] }));
		expect(html).toContain("A binary file; there is no text to show.");
		expect(html).not.toContain('<pre class="bf-code');
		// No rows, no wrap control: a pressed button over no panel claims a mode nothing is drawn in.
		expect(html).not.toContain('id="rv-wrap"');
	});

	test("says how much of a file the cap left, and how much the file holds", () => {
		expect(renderReviewFile(input({ truncated: true, lines: text("one"), totalLines: 9149 }))).toContain(
			"Showing the first 1 of 9149 lines.",
		);
		// A read the byte cap cut cannot know the total, so it names only what it showed.
		expect(renderReviewFile(input({ truncated: true, lines: text("one") }))).toContain(
			"Showing the first 1 line of a larger file.",
		);
	});

	test("says an empty file is empty, rather than drawing nothing at all", () => {
		const html = renderReviewFile(input({ lines: [] }));
		expect(html).toContain("This file is empty.");
		expect(html).not.toContain('<pre class="bf-code');
		expect(html).not.toContain('id="rv-wrap"');
	});

	test("escapes the path it prints and the text it draws", () => {
		const html = renderReviewFile(input({ rel: "a<b>.ts", lines: text("if (a < b) {") }));
		expect(html).toContain("a&lt;b&gt;.ts");
		expect(html).toContain("a &lt; b");
		expect(html).not.toContain("<b>");
	});

	test("its script parses as one bundle, with the shared stream spliced rather than copied", () => {
		// A served bundle is a template literal no type checker reads, so the parse is the gate — and
		// the stream must be the one implementation every page carries, which is why the body appears
		// exactly once and no second EventSource is built.
		expect(() => new Function(FILE_CLIENT_JS)).not.toThrow();
		expect(FILE_CLIENT_JS.split(String(liveStream)).length).toBe(2);
		expect(FILE_CLIENT_JS).not.toContain("new EventSource");
		expect(unfilledPlaceholders(FILE_CLIENT_JS)).toEqual([]);
		expect(duplicateFunctions(FILE_CLIENT_JS)).toEqual([]);
		expect(duplicateDeclarations(FILE_CLIENT_JS)).toEqual([]);
	});

	test("holds the page only when the address names one", () => {
		// The token is the page's; a token-less view still reads the file, it just attaches nothing.
		expect(FILE_CLIENT_JS).toContain('get("token")');
		expect(FILE_CLIENT_JS).toContain('if (token !== "")');
	});
});
