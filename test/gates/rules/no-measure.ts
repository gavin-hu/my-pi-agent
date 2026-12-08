/**
 * The document's width is its container's, and nothing measures it.
 *
 * A Markdown document reads at a measure the sheet states — `--measure-prose` for text, `--measure-wide`
 * for data — and every width a document has is a CSS property on the box that holds it. Two things
 * keep that true, and neither was a failing test before this law: the kit measures nothing (its fades
 * are four background layers with `background-attachment`, its narrow-pane rules are container
 * queries), and the walk that draws a document writes no measure at all — a line leaves it whole and
 * the fold is CSS's.
 *
 * The tree holds no violation today, which is exactly why the law carries one: a `ResizeObserver` in
 * the kit, a page's client reaching for `.bf-md`, and a `max-width` in the walk are each the change
 * this refuses, and `laws.test.ts` proves the same fixture trips it.
 *
 * The scope is deliberate. Chrome measures — the review's rail, a tree's visible rows, the board's
 * clamped title, a JS control seeded from a threshold the sheet already owns — and none of that is the
 * document's. A law over every read would be a rewrite of five surfaces, not a boundary.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** Every way a page reads a box at runtime, in the spelling each API has. */
const MEASURES = [
	"getBoundingClientRect",
	"getClientRects",
	"offsetWidth",
	"offsetHeight",
	"clientWidth",
	"clientHeight",
	"scrollWidth",
	"scrollHeight",
	"ResizeObserver",
	"IntersectionObserver",
	"matchMedia",
] as const;

/** The class a document's box carries: one name for the body, one per block the kit frames. */
const DOCUMENT_BOXES = ["bf-md", "md-table-frame", "md-table-wrap", "md-check"] as const;

/** The word a width is written with, in a body that must not carry one. */
const WIDTHS = ["max-width", "style.width", "style.maxWidth", "offsetWidth", "clientWidth"] as const;

/** The kit: every module whose only job is to describe how something looks. */
function kitFiles(tree: Tree): readonly string[] {
	return tree.paths().filter((path) => path.startsWith("lib/surface/web/") && path.endsWith(".ts"));
}

/** A page's client half: the bodies a browser runs, which are the only place a box could be read. */
function clientFiles(tree: Tree): readonly string[] {
	return tree
		.paths()
		.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
		.filter((path) => /^extensions\/[^/]+\/(view|web)\//.test(path));
}

/** The one module that draws a document, and the one place a width would leak into it. */
const WALK = "lib/surface/page/markdown-view.ts";

export const noMeasure: Law = {
	id: "no-measure",
	why: "the kit measures nothing, no page's client names a document's box, and the walk writes no width",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		for (const path of kitFiles(tree)) {
			const text = tree.text(path) ?? "";
			for (const api of MEASURES) {
				if (text.includes(api)) problems.push(`${path}: reads a box (\`${api}\`) — the kit is CSS and tokens`);
			}
		}
		// A sheet writes `.bf-md` as a rule and that is not a query: a body names a document's box
		// only when a selector reaches for it, and a page that does will fold, truncate or repaginate
		// a document a reader is trying to compare.
		for (const path of clientFiles(tree)) {
			const text = tree.text(path) ?? "";
			for (const match of text.matchAll(
				/\b(?:querySelector|querySelectorAll|closest|matches)\(\s*["'`]([^"'`]*)["'`]/g,
			)) {
				const selector = match[1] ?? "";
				const box = DOCUMENT_BOXES.find((name) => selector.includes(name));
				if (box !== undefined) problems.push(`${path}: reaches the document's box (${box}) through a selector`);
			}
		}
		const walk = tree.text(WALK);
		if (walk !== undefined) {
			for (const width of WIDTHS) {
				if (walk.includes(width)) problems.push(`${WALK}: writes a measure (\`${width}\`) — a line is not a width`);
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		return withFiles(tree, {
			"lib/surface/web/components/prose.ts": `${tree.text("lib/surface/web/components/prose.ts") ?? ""}\nconst width = new ResizeObserver(() => {});\n`,
			"extensions/board/view/dialog.ts": `${tree.text("extensions/board/view/dialog.ts") ?? ""}\nconst box = document.querySelector(".bf-md");\n`,
			[WALK]: `${tree.text(WALK) ?? ""}\nconst limit = "max-width: 36rem";\n`,
		});
	},
};
