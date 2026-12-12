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
import { renderMarkdownDocument } from "./markdown.ts";
import { REVIEW_CSS } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-page.ts";
import { WEB_ROW_JS } from "@gavin-hu/pi-bytefly/extensions/plan/web/web-row.ts";
import { BY_MARK_ROW, CORPUS, EXPECTED_DIFFS } from "../../../../../../test/helpers/markdown-corpus.ts";
import { blocks, compareBlocks, type Structure, structure } from "../../../../../../test/helpers/markdown-structure.ts";
import { rule, rulesClass } from "../../../../../../test/helpers/web-classes.ts";
import { INLINE_MARKDOWN_JS } from "@gavin-hu/pi-bytefly/lib/base/markdown/inline.ts";
import { type MarkdownBlock, scanBlocks, splitLines } from "@gavin-hu/pi-bytefly/lib/base/markdown/scan.ts";
import { MARKDOWN_VIEW_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { WEB_CODE_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components/code.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { MARKDOWN_SHAPE, MARKDOWN_SHAPE_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts";

const ROOT = join(import.meta.dir, "../../../../../..");
const BROWSE = join(import.meta.dir, "markdown.ts");
const PLAN = join(ROOT, "packages/pi-bytefly/lib/surface/page/markdown-view.ts");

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
		expect(readFileSync(BROWSE, "utf8")).toContain('from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts"');
		expect(MARKDOWN_VIEW_JS).toContain("shape.table.frame");
	});
});

/**
 * One node the review's fragment made: an element, or a text node when the tag is `#text`.
 *
 * The fragment is JS source a bundle carries, so it is run here against the smallest DOM its block
 * half touches — an element that takes a class, an attribute, a style, a value and children, and a
 * text node. That is what makes the corpus a comparison of two *hosts* rather than of two strings.
 */
class ReviewNode {
	children: ReviewNode[] = [];
	className = "";
	text = "";
	style: Record<string, string> = {};
	value = 0;
	type = "";
	private readonly attributes = new Map<string, string>();

	constructor(readonly tag: string) {}

	appendChild(child: ReviewNode): ReviewNode {
		this.children.push(child);
		return child;
	}

	setAttribute(name: string, value: string): void {
		this.attributes.set(name, value);
	}

	getAttribute(name: string): string | null {
		return this.attributes.get(name) ?? null;
	}

	set textContent(value: string) {
		this.text = String(value);
		this.children = [];
	}

	get textContent(): string {
		return this.text + this.children.map((child) => child.textContent).join("");
	}
}

/** What the walk's `renderBlock` is, and the plan's `drawRow`, once their scope is handed to them. */
type RenderBlock = (
	wrap: ReviewNode,
	block: unknown,
	source: { code: Record<string, readonly string[]> },
	policy?: unknown,
) => void;
interface PlanFragments {
	renderBlock: RenderBlock;
	drawRow(wrap: ReviewNode, block: unknown): boolean;
}

/**
 * The review page's two fragments — the kit's walk and the plan's row — run once with the fake DOM
 * they ask for, and with the inline body the walk calls. The page splices the same three.
 */
function reviewFragment(): PlanFragments {
	const run = new Function(
		"el",
		"document",
		"location",
		"shape",
		"data",
		`${INLINE_MARKDOWN_JS}\n${MARKDOWN_VIEW_JS}\n${WEB_ROW_JS}\nreturn { renderBlock: renderBlock, drawRow: drawRow };`,
	) as (
		el: (tag: string, className?: string) => ReviewNode,
		doc: { createTextNode(value: string): ReviewNode },
		where: { href: string },
		shape: typeof MARKDOWN_SHAPE,
		island: { code: Record<string, readonly string[]> },
	) => PlanFragments;
	const el = (tag: string, className?: string, text?: string | null): ReviewNode => {
		const node = new ReviewNode(tag);
		node.className = className ?? "";
		// The real `el` takes an optional text and writes it as `textContent`; a fence's caption is
		// written that way, so the fake has to keep it or the two hosts' labels compare unequal.
		if (text !== undefined && text !== null) node.textContent = text;
		return node;
	};
	const doc = {
		createTextNode: (value: string): ReviewNode => {
			const node = new ReviewNode("#text");
			node.textContent = value;
			return node;
		},
	};
	const where = { href: "http://127.0.0.1:7000/plan?token=t" };
	return run(el, doc, where, MARKDOWN_SHAPE, { code: {} });
}

/** A fake node as the comparator's tree: the element's class is the `class` it was built with. */
function treeOf(node: ReviewNode): Structure {
	if (node.tag === "#text") return { tag: "#text", class: "", text: node.text, children: [] };
	// An element the fragment filled with `textContent` keeps that text on the node itself: a code
	// span and a fence's body are written that way, so it is the element's first child here.
	const own = node.text === "" ? [] : [{ tag: "#text", class: "", text: node.text, children: [] }];
	return { tag: node.tag, class: node.className, text: "", children: [...own, ...node.children.map(treeOf)] };
}

/** The island the review's page hands the fragment: a fence is `code` there, and the rest is the scan. */
type IslandBlock = Omit<MarkdownBlock, "kind"> & { kind: string };
function island(block: MarkdownBlock): IslandBlock {
	return block.kind === "fence" ? { ...block, kind: "code" } : block;
}

/** The review's document: one wrapper per block, drawn by the fragment the page ships. */
function reviewDocument(source: string): Structure {
	const { renderBlock, drawRow } = reviewFragment();
	const policy = { block: (wrap: ReviewNode, block: unknown): boolean => drawRow(wrap, block) };
	const root: Structure = { tag: "#root", class: "", text: "", children: [] };
	for (const block of scanBlocks(splitLines(source))) {
		if (block.kind === "blank" || block.kind === "html") continue;
		const wrap = new ReviewNode("div");
		renderBlock(wrap, island(block), { code: {} }, policy);
		root.children.push(...wrap.children.map(treeOf));
	}
	return root;
}

/** The browse page's document: the server's own string, parsed back into one tree. */
function browseDocument(source: string): Structure {
	return structure(renderMarkdownDocument(source, "", {}).html);
}

describe("the corpus, through both hosts", () => {
	for (const { name, source } of CORPUS) {
		test(name, () => {
			expect(compareBlocks(blocks(browseDocument(source)), blocks(reviewDocument(source)))).toBe("");
		});
	}

	test("the comparator bites: a primitive, a text and a length each show up", () => {
		// A comparator that cannot be wrong is a comparator that proves nothing, so each way a
		// document can differ is handed to it once, with the path it must name.
		expect(compareBlocks([{ primitive: "fence", text: "a" }], [{ primitive: "paragraph", text: "a" }])).toContain(
			"primitive",
		);
		expect(compareBlocks([{ primitive: "fence", text: "a" }], [{ primitive: "fence", text: "b" }])).toContain("text");
		expect(compareBlocks([{ primitive: "hr", text: "" }], [])).toContain("unexpected");
	});

	test("every difference the corpus allows is named, with the host that draws it", () => {
		// The rows exist so a divergence is a decision: a construct either matches, or its row says
		// why it may not, and never the third thing — silence.
		expect(EXPECTED_DIFFS.length).toBeGreaterThan(0);
		for (const row of EXPECTED_DIFFS) expect(row.why.length, row.what).toBeGreaterThan(40);
	});

	test("a plan row's cells are drawn as they were handed over", () => {
		// A `by-mark` row is the plan's own primitive, so only the review draws it: the corpus asserts
		// the cells and the primitive here rather than asking browse for a row it has no notation for.
		const { renderBlock, drawRow } = reviewFragment();
		const wrap = new ReviewNode("div");
		renderBlock(wrap, BY_MARK_ROW, { code: {} }, { block: (into: ReviewNode, block: unknown) => drawRow(into, block) });
		const row = wrap.children[0];
		expect(row?.className).toBe("bf-row");
		expect(row?.getAttribute("data-primitive")).toBe("by-mark");
		expect(row?.getAttribute("data-mark")).toBe("+");
		expect(row?.children.map((cell) => cell.textContent.trim())).toEqual(["+", "src/x.ts"]);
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
		const pre = rule(WEB_COMPONENTS_CSS, ".bf-md pre{box-shadow:inset 0 0 0 1px var(--inset-container)");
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
			`<div class="md-fence-label">text</div><pre><code class="language-text">${long}\nsecond row</code></pre>`,
		);
	});

	test("the kit's remaining fold is the file body's, not a document's", () => {
		// The panel's half of the query stays (page/file.ts pins it at 390 and 1280); a document's
		// fence was the other line, and it goes.
		expect(WEB_CODE_CSS).toContain(".bf-code .bf-code__line,.bf-code>code{white-space:pre-wrap");
		expect(WEB_CODE_CSS).not.toContain(".bf-md pre,");
	});
});
