/**
 * The pane's whole-file mode: the review page drawing one file's text, on one side of the
 * comparison, in the pane the diff was in.
 *
 * This suite was the second document's — a route, a script of its own, a way back to the page it
 * left — and it keeps its name because a manifest row is not a line this branch may move, while its
 * subject moves onto the page: the same `renderReviewPage` the diff's cases drive, with `whole` set
 * and `file` naming the one selection.
 *
 * What it holds is that the mode *is* a mode: the rail and the controls still around it, one
 * section, the side named and offered, and the kit's one counted panel doing the drawing — so a line
 * a comment was written against means here what it meant in the diff.
 */

import { describe, expect, test } from "bun:test";
import type { DiffLine } from "../../diff/parse.ts";
import { comparisonOf } from "../../../../fixtures/review-scope.ts";
import type { ReviewSnapshot } from "../../diff/read.ts";
import { renderReviewPage, type ReviewPageInput, type WholeBody } from "./page.ts";

/** The file the cases read whole: one the fixture's comparison lists. */
const REL = "lib/surface/http/mount.ts";

/** A file's context lines, numbered the way `ReviewReader.text` hands them over. */
function text(...lines: string[]): DiffLine[] {
	return lines.map((body, index) => ({ kind: "ctx", text: body, oldNo: index + 1, newNo: index + 1 }));
}

/** One changed file, so `file` names something the comparison draws. */
function snapshot(): ReviewSnapshot {
	return {
		scope: comparisonOf("branch", "origin/main"),
		fromSha: "3f9c21a",
		toSha: "a5efbb9",
		label: "origin/main...HEAD",
		files: [
			{
				rel: REL,
				status: "M",
				add: 1,
				del: 1,
				binary: false,
				truncated: false,
				lines: [
					{ kind: "hunk", text: "@@ -1,2 +1,2 @@" },
					{ kind: "ctx", text: "const grace = 1000;", oldNo: 1, newNo: 1 },
					{ kind: "add", text: "mount(prefix, grace);", newNo: 2 },
				],
			},
		],
		omitted: 0,
		insertions: 1,
		deletions: 0,
		fingerprint: "abc123",
	};
}

/** The side a `branch` comparison ends on, which is what the page draws when nothing names another. */
const whole = (over: Partial<WholeBody> = {}): WholeBody => ({
	side: { kind: "rev", ref: "HEAD" },
	lines: text("const grace = 1000;", "mount(prefix, grace);"),
	binary: false,
	truncated: false,
	...over,
});

const page = (over: Partial<ReviewPageInput> = {}): string =>
	renderReviewPage({
		base: "/code/review",
		pageBase: "/code",
		repo: "my-pi-agent",
		root: "/repo",
		token: "tok-123",
		snapshot: snapshot(),
		file: REL,
		whole: whole(),
		...over,
	});

/** The one file section, which is the whole of the pane's body in this mode. */
function section(html: string): string {
	return html.slice(html.indexOf('<section class="rv-file"'), html.indexOf("</section>"));
}

describe("the pane's whole-file mode", () => {
	test("draws the file in the pane the review already had, beside the rail", () => {
		const html = page();
		// One page, one selection: the rail the page always draws, and this file's one section.
		expect(html).toContain('<div class="rv-side-scroll">');
		expect(html.match(/<section class="rv-file"/g)).toHaveLength(1);
		const drawn = section(html);
		// The kit's counted panel, one row per line, numbered by its counter: no sign, no second
		// gutter, and nothing of the diff this file's hunks were drawn from.
		expect(drawn).toContain(`<pre class="bf-code bf-code--numbered bf-code--wrap" data-path="${REL}"`);
		expect([...drawn.matchAll(/class="bf-code__line"/g)]).toHaveLength(2);
		expect(drawn).toContain("mount(prefix, grace);");
		expect(drawn).not.toContain("browse-diff-no");
		expect(drawn).not.toContain("browse-diff-sign");
		expect(drawn).not.toContain("rv-diff");
		expect(html.match(/<pre class="bf-code bf-code--numbered/g)).toHaveLength(1);
	});

	test("names the mode and the side, and offers the other side of the same file", () => {
		const html = page();
		expect(html).toContain("whole · HEAD");
		// The other end of the comparison, at the same file and the same mode.
		const other = /class="rv-file__side-link" href="([^"]*)"/.exec(html)?.[1] ?? "";
		const url = new URL(other.replaceAll("&amp;", "&"), "http://127.0.0.1");
		expect([url.searchParams.get("file"), url.searchParams.get("whole"), url.searchParams.get("side")]).toEqual([
			REL,
			"1",
			"origin/main",
		]);
		// And the way back to the diff, which keeps the selection and drops only the mode.
		const back = /href="([^"]*)" title="Back to this file's diff"/.exec(html)?.[1] ?? "";
		const diff = new URL(back.replaceAll("&amp;", "&"), "http://127.0.0.1");
		expect(diff.searchParams.get("file")).toBe(REL);
		expect(diff.searchParams.get("whole")).toBeNull();
	});

	test("draws the panel wrapped, and serves the page's own client and no second script", () => {
		const html = page();
		// A file reads across the pane, so the panel is drawn wrapped — and the wrap control is not drawn,
		// because the one the page has speaks for the diff's panels and this mode draws none of those.
		expect(section(html)).toContain("bf-code--wrap");
		expect(html).not.toContain('id="rv-wrap"');
		// One client, the page's own: the document this mode replaced brought a second script and a second
		// frame with it, and no `src` but the page's is the difference between a mode and a page.
		expect(html).toContain('type="module" src="/code/review.js"');
		expect(html).not.toContain("/file.js");
	});

	test("says a side with no text has none, and draws no panel for it", () => {
		const binary = section(page({ whole: whole({ binary: true, lines: [] }) }));
		expect(binary).toContain("A binary file; there is no text to show.");
		expect(binary).not.toContain('<pre class="bf-code');
		const empty = section(page({ whole: whole({ lines: [] }) }));
		expect(empty).toContain("This file is empty.");
		expect(empty).not.toContain('<pre class="bf-code');
		// A side that does not carry the path is a sentence, not a refusal: the other side is still a
		// page the reader can read and comment on.
		const refused = section(page({ whole: whole({ lines: [], refusal: "that file is not in origin/main" }) }));
		expect(refused).toContain("that file is not in origin/main");
		expect(refused).not.toContain('<pre class="bf-code');
	});

	test("says how much of a file a cap left, and how much the file holds", () => {
		expect(page({ whole: whole({ truncated: true, lines: text("one"), totalLines: 9149 }) })).toContain(
			"Showing the first 1 of 9149 lines.",
		);
		// A read the byte cap cut cannot know the total, so it names only what it showed.
		expect(page({ whole: whole({ truncated: true, lines: text("one") }) })).toContain(
			"Showing the first 1 line of a larger file.",
		);
	});

	test("escapes the path it prints and the text it draws", () => {
		const odd = snapshot();
		odd.files = [{ ...odd.files[0]!, rel: "a<b>.ts" }];
		const html = page({ file: "a<b>.ts", snapshot: odd, whole: whole({ lines: text("if (a < b) {") }) });
		expect(html).toContain("a&lt;b&gt;.ts");
		expect(section(html)).toContain("a &lt; b");
		expect(section(html)).not.toContain("<b>");
	});

	test("makes the text a named tab stop, so the scroll region is reachable", () => {
		const html = page();
		const drawn = section(html);
		expect(drawn).toContain('tabindex="0"');
		expect(drawn).toContain(`aria-label="${REL}"`);
		// The page's own keys control and sheet ship with the mode, and no diff wrap control does.
		expect(html.match(/id="keys-open"/g)).toHaveLength(1);
		expect(html).toContain('id="keys-dialog"');
		expect(html).not.toContain('id="rv-wrap"');
	});

	test("draws the diff when the comparison does not list the file, not a mode over nothing", () => {
		const html = page({ file: "nope.ts" });
		// The mode is a property of a selection, and an address whose file this comparison does not
		// list still reads the comparison it was on.
		expect(html).not.toContain("whole · ");
		// The section is the diff: its own body, and none of the counted panel's numbering.
		expect(section(html)).toContain("rv-diff");
		expect(section(html)).not.toContain("bf-code--numbered");
	});
});
