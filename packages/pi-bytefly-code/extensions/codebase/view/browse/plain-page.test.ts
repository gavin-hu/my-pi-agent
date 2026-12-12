/**
 * The code page's plain fallback: the highlight pass it spent, and the one note that says so.
 *
 * Its own suite rather than a case in `pages.test.ts`, because that suite is named in
 * `LONG_SUITES` at its height and a named height may only fall (`test/README.md`): the page a
 * wedged tokenizer used to hold open is a page rule, and the suite that owns every other page
 * keeps its bytes.
 */

import { describe, expect, test } from "bun:test";
import { MTIME_MS, ROOT_LABEL, TREE } from "../../../../../../test/helpers/file-browse-view.ts";
import type { FileView } from "../../tree/files.ts";
import { renderFilePage } from "./html.ts";

describe("a spent highlight pass", () => {
	test("draws the plain lines and one note instead of holding the page", () => {
		const lines = ['const a = "<b>";', "x"];
		const file: FileView = {
			kind: "text",
			lines,
			truncated: false,
			totalLines: lines.length,
			size: 12,
			mtimeMs: MTIME_MS,
			mime: "text/plain",
		};
		// The same line per input line, escaped, and one note under the block — never a render that
		// does not return. `highlightSteps` is how a case spends the budget the shared default never
		// reaches.
		const html = renderFilePage({
			base: "",
			rootLabel: ROOT_LABEL,
			rel: "a.js",
			tree: TREE,
			maxFileBytes: 1_000_000,
			file,
			highlightSteps: 1,
		});
		expect(html).not.toContain('class="tok-');
		expect(html).toContain('<span class="bf-code__line">const a = &quot;&lt;b&gt;&quot;;</span>');
		expect(html).toContain('<span class="bf-code__line">x</span>');
		// The tree's empty-filter note is a `bf-note` too, so the count is the sentence's.
		expect((html.match(/<p class="bf-note">Highlighting took too long/g) ?? []).length).toBe(1);
	});
});
