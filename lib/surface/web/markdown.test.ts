/**
 * The document's shape: one vocabulary for the two pages that render a Markdown document, and the
 * line contract that keeps a row whole.
 *
 * Three things are held here that nothing else can hold. The **sheet check** — every class the shape
 * writes has a rule in the kit it is served with — because the gate that reads page sources
 * (`test/web-classes.test.ts`) cannot see a name that lives in `lib/`. The **drift check** — neither
 * host types a name again — because the review page's body is JS source a bundle carries and cannot
 * import this module, so the served copy is the only thing keeping it honest. And the **line
 * contract** — an emitter writes the scan's line whole, and the fence's box scrolls — because the
 * fold is CSS's decision and a row that folds is a row a reader cannot compare.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderMarkdownDocument } from "../../../extensions/file-browse/view/markdown.ts";
import { WEB_MARKDOWN_JS } from "../../../extensions/plan/web/web-markdown.ts";
import { REVIEW_CSS } from "../../../extensions/plan/web/web-page.ts";
import { rule, rulesClass } from "../../../test/helpers/web-classes.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_CODE_CSS } from "./components/code.ts";
import { MARKDOWN_SHAPE, MARKDOWN_SHAPE_MODULE_JS } from "./markdown.ts";

const ROOT = join(import.meta.dir, "../../..");
const BROWSE = join(ROOT, "extensions/file-browse/view/markdown.ts");
const PLAN = join(ROOT, "extensions/plan/web/web-markdown.ts");

/** Every class name the shape writes, in the order a reader meets them. */
function classNames(): string[] {
	const { table, fence, task, block } = MARKDOWN_SHAPE;
	return [
		block.wrapper,
		table.frame,
		table.wrap,
		table.align.left,
		table.align.center,
		table.align.right,
		fence.line,
		task.item,
		task.check,
	];
}

describe("the document's shape", () => {
	test("every class it writes has a rule in the sheet that serves it", () => {
		// The wrapper is the review page's (its rail and its comments hang off it); everything else is
		// the kit's, because a document is read on both pages.
		expect(rulesClass(REVIEW_CSS, MARKDOWN_SHAPE.block.wrapper), MARKDOWN_SHAPE.block.wrapper).toBe(true);
		for (const name of classNames().filter((one) => one !== MARKDOWN_SHAPE.block.wrapper)) {
			expect(rulesClass(WEB_COMPONENTS_CSS, name), `${name} has no rule in the kit's sheet`).toBe(true);
		}
	});

	test("the served module is the same object, so a body reads what the suite reads", () => {
		const body = MARKDOWN_SHAPE_MODULE_JS.trim();
		expect(body.startsWith("export const shape = ")).toBe(true);
		const parsed: unknown = JSON.parse(body.slice("export const shape = ".length, -1));
		expect(parsed).toEqual(JSON.parse(JSON.stringify(MARKDOWN_SHAPE)));
	});

	test("neither host types a name again", () => {
		// Quoted, because an unquoted mention in a comment is a reader's note and not a second copy.
		const sources = [readFileSync(BROWSE, "utf8"), readFileSync(PLAN, "utf8")];
		for (const name of classNames()) {
			for (const source of sources) {
				expect(source.includes(`"${name}"`), `"${name}" is typed in a host again`).toBe(false);
			}
		}
		expect(readFileSync(BROWSE, "utf8")).toContain('from "../../../lib/surface/web/markdown.ts"');
		expect(WEB_MARKDOWN_JS).toContain("shape.table.frame");
	});
});

describe("the line contract", () => {
	const long = "x".repeat(5000);

	test("a fence's line leaves the renderer whole, at whatever length", () => {
		const source = ["# A document", "", "```text", long, "second row", "```", ""].join("\n");
		const { html } = renderMarkdownDocument(source, "", {});
		expect(html).toContain(long);
		// No fold, no truncation, no ellipsis: the row is the renderer's unit.
		expect(html).not.toContain("…");
		expect(html.split(long).length).toBe(2);
	});

	test("the fence's box folds the row at its spaces, and scrolls one with none", () => {
		const pre = rule(WEB_COMPONENTS_CSS, ".bf-md pre{border:0");
		expect(pre).toContain("white-space:pre-wrap");
		// A run with no space in it has nowhere to fold: the box scrolls it instead of cutting it, and
		// the document's inherited `anywhere` is switched off so it cannot break mid-token.
		expect(pre).toContain("overflow:auto");
		expect(pre).toContain("overflow-wrap:normal");
	});

	test("the fold is the sheet's, not the fragment's", () => {
		// Presentation moved; the renderer wrote nothing. The same source is the same bytes with no
		// width, no style and no class carrying either — which is what makes the case above a CSS
		// change and not a second renderer.
		expect(renderMarkdownDocument(["```text", long, "second row", "```", ""].join("\n"), "", {}).html).toBe(
			`<pre><code class="language-text">${long}\nsecond row</code></pre>`,
		);
	});

	test("the kit's remaining fold is the file body's, not a document's", () => {
		// The panel's half of the query stays (page/file.ts pins it at 390 and 1280); a document's
		// fence was the other line, and it goes.
		expect(WEB_CODE_CSS).toContain(".bf-code .bf-code__line,.bf-code>code{white-space:pre-wrap");
		expect(WEB_CODE_CSS).not.toContain(".bf-md pre,");
	});
});
