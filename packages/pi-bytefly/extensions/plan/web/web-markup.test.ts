/**
 * The plan review page's Chrome-free markup, stylesheet and sentence claims, carried from the
 * retired browser suites `web-rail.test.ts`, `web-comments.test.ts`, `web-controls.test.ts`
 * and `web-switch.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { VIEW_NOTES, reviewNote as viewNote } from "./web-note.ts";
import { renderFacts, WEB_OUTLINE_JS } from "./web-outline.ts";
import { REVIEW_CSS, renderReviewPage, type ReviewPageData } from "./web-page.ts";

/** Where a rail part starts in the page, which is the whole of what its order is. */
const at = (html: string, part: string): number => {
	const index = html.indexOf(part);
	expect(index, `${part} is drawn`).toBeGreaterThan(-1);
	return index;
};

/** The fixed page the served markup cases render. */
function reviewPage(overrides: Partial<ReviewPageData> = {}): string {
	return renderReviewPage({
		base: "",
		title: "Add rate limiting",
		path: "~/.pi/agent/plans/repo-key/add-rate-limiting.md",
		round: 0,
		blocks: [{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting"] }],
		promise: [],
		proof: { run: 0, judged: 0 },
		notes: [],
		outline: [{ id: "s-0", line: 0, level: 1, text: "Add rate limiting" }],
		steps: { done: 0, total: 0 },
		code: {},
		limits: { notes: 200, note: 2000, quote: 500 },
		canApprove: true,
		approval: { steps: 2, setsGoal: true },
		role: "owner",
		token: "secret-token",
		rev: "rev-1",
		...overrides,
	});
}

/** What a client fragment's fake element answers: the members the client's rules read. */
interface FakeClientNode {
	tag: string;
	className: string;
	textContent: string | null;
	hidden: boolean;
	href: string;
	title: string;
	id: string;
	children: FakeClientNode[];
	attributes: Map<string, string>;
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	removeAttribute(name: string): void;
	appendChild(child: FakeClientNode): void;
	replaceChildren(): void;
	querySelector(selector: string): FakeClientNode | null;
	querySelectorAll(selector: string): FakeClientNode[];
	addEventListener(type: string, listener: () => void): void;
	click(): void;
}

/** A fake `el` for a client fragment, recording what it built and every attribute set. */
function fakeClientDom(): {
	made: Array<{ tag: string; className: string }>;
	build(tag: string, className?: string): FakeClientNode;
} {
	const made: Array<{ tag: string; className: string }> = [];
	const clickers = new Map<FakeClientNode, Array<() => void>>();
	const marked = (node: FakeClientNode): FakeClientNode | null => {
		for (const child of node.children) {
			if (child.getAttribute("aria-current") !== null) return child;
			const inside = marked(child);
			if (inside) return inside;
		}
		return null;
	};
	const build = (tag: string, className?: string): FakeClientNode => {
		const node: FakeClientNode = {
			tag,
			className: className ?? "",
			textContent: null,
			hidden: false,
			href: "",
			title: "",
			id: "",
			children: [],
			attributes: new Map<string, string>(),
			setAttribute(name, value) {
				node.attributes.set(name, value);
			},
			getAttribute(name) {
				return node.attributes.get(name) ?? null;
			},
			removeAttribute(name) {
				node.attributes.delete(name);
			},
			appendChild(child) {
				node.children.push(child);
			},
			replaceChildren() {
				node.children = [];
			},
			querySelector(selector) {
				return selector === "[aria-current]" ? marked(node) : null;
			},
			querySelectorAll(selector) {
				const found: FakeClientNode[] = [];
				const walk = (at: FakeClientNode): void => {
					for (const child of at.children) {
						if (child.tag === selector) found.push(child);
						walk(child);
					}
				};
				walk(node);
				return found;
			},
			addEventListener(_type, listener) {
				const attached = clickers.get(node) ?? [];
				attached.push(listener);
				clickers.set(node, attached);
			},
			click() {
				for (const listener of clickers.get(node) ?? []) listener();
			},
		};
		made.push({ tag, className: node.className });
		return node;
	};
	return { made, build };
}

/** The shipped `renderOutline`, evaluated out of the fragment's source with a fake builder. */
function shippedRenderOutline(): ReturnType<typeof fakeClientDom> & {
	renderOutline: typeof import("./web-outline.ts").renderOutline;
} {
	const dom = fakeClientDom();
	const runtime = new Function("el", `${WEB_OUTLINE_JS}\nreturn { renderOutline: renderOutline };`)(dom.build) as {
		renderOutline: typeof import("./web-outline.ts").renderOutline;
	};
	return { ...dom, renderOutline: runtime.renderOutline };
}

describe("the rail's markup and rules", () => {
	test("folds the whole rail, and reads state then the switch then the help then the outline", () => {
		// Measured on main at 1440: the finish block — three lines naming the buttons that sit in
		// the same viewport — held the rail's top, and the plan's progress was a muted row under
		// it, so a 400px-tall window scrolled the state away before the help. #732 then put the
		// head inside the fold, so the details opens the rail and the desk reads the summary's
		// hidden element and an open fold.
		const html = reviewPage();
		const order = [
			'id="review-sections"',
			'id="review-facts"',
			'id="review-view-label"',
			'id="review-view"',
			'id="review-note"',
			'class="review-finish"',
		].map((part) => at(html, part));
		expect(order).toEqual([...order].sort((left, right) => left - right));
	});

	test("one chip row, one action row, one rail — a later wave cannot add a second quietly", () => {
		const html = reviewPage();
		const count = (needle: string): number => html.split(needle).length - 1;
		// The shell's head is one row: the state chip, the reload chip and the subject.
		expect(count('id="review-state"')).toBe(1);
		// The page has one action row, and the doors each appear in it once.
		expect(count('class="bf-app__actions"')).toBe(1);
		for (const id of ['id="approve"', 'id="refine"', 'id="save"']) expect(count(id), id).toBe(1);
		// One rail, with one list of sections, beside one document: the page is one plan, read once.
		expect(count('class="bf-outline review-outline"')).toBe(1);
		expect(count('id="outline-list"')).toBe(1);
		expect(count('id="plan"')).toBe(1);
		expect(count('class="bf-app__sidebar"')).toBe(1);
	});

	test("names the plan the switch redraws, in words a reader can see", () => {
		// The switch is a filter over the document, not a fourth segment of the outline, so it
		// carries a caption the way the outline's title names the sections — and the group takes
		// its name from that caption rather than from a sentence drawn nowhere on the page.
		const html = reviewPage();
		expect(html).toContain('<p class="bf-tabs__label" id="review-view-label">Show in the plan</p>');
		expect(html).toContain('id="review-view" role="group" aria-labelledby="review-view-label"');
		expect(html).not.toContain("What to show");
	});

	test("gives the three fact rows one geometry", () => {
		// The rows share one geometry — a whole label and a value flush right on one line; the rendered
		// heights are a browser's to say.
		expect(REVIEW_CSS).toContain(".review-fact{display:flex;flex-wrap:nowrap;align-items:center;");
		expect(REVIEW_CSS).toContain(".review-fact>span:first-child{flex:0 0 auto;white-space:nowrap}");
	});

	test("pairs every label in the rail above 4.5", () => {
		// The pressed segment and the nav hover shared --accent on --accent-soft = 4.27:1, under the
		// 4.5 a 13px semibold word owes, and a section's count badge was the third instance. The
		// pressed label takes the token's own pair for an accent fill; the other two take --text,
		// and the accent wash stays the mark of the current row.
		// The pressed fill is the kit's now: the page writes the atom and the pair is measured where it
		// lives, so a page that re-declares its own fill reddens here rather than passing twice (#827).
		expect(WEB_COMPONENTS_CSS).toContain(
			'.bf-tabs--fill .bf-tabs__item:where([aria-pressed="true"],[aria-selected="true"]){--ink:var(--on-accent);background:var(--accent);color:var(--on-accent)}',
		);
		expect(REVIEW_CSS).not.toContain('.review-view .bf-tabs__item[aria-pressed="true"]');
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline__link:hover{background:var(--surface);color:var(--text)}");
		expect(REVIEW_CSS).toContain("background:var(--accent-soft);color:var(--text);font:var(--fs-xs)/18px");
	});

	test("draws the removed mark in the row's ink, not on the accent wash", () => {
		// --muted on the accent wash over the raised rail measured 4.20:1 dark; the mark is a quiet
		// fact like the size number, so it takes that rule: no plane, --muted, --text when current.
		expect(REVIEW_CSS).toContain(
			".review-outline__removed{flex:0 0 auto;min-width:18px;padding:0 5px;color:var(--muted);",
		);
		expect(REVIEW_CSS).toContain('.bf-outline__link[aria-current="true"] .review-outline__removed{color:var(--text)}');
	});

	test("labels a block's comment badge in the text colour", () => {
		// The badge sits on the block's own margin, over the surface a hovered block takes, so the
		// accent on the wash measured 4.48 at best and 4.27 on the raised rail — #736's pairing, and
		// the last of the five rules it moved. The block is the page's, the pairing is the kit's.
		const badge = /\.bf-block__count\{([^}]*)\}/.exec(REVIEW_CSS)?.[1] ?? "";
		expect(badge, "the badge is drawn on the wash").toContain("background:var(--accent-soft)");
		expect(badge, "and its label is the text colour").toContain("color:var(--text)");
		expect(badge, "never the accent").not.toContain("color:var(--accent)");
	});

	test("draws one row height, not a spine", () => {
		// Card 1631 reverses 1515: the outline is a list to navigate, and a section's size is the number
		// beside its name. Every row keeps one rhythm, and the caption is the list's first row.
		expect(REVIEW_CSS).not.toContain("--spine-floor");
		expect(REVIEW_CSS).not.toContain("li[data-size]");
		expect(REVIEW_CSS).not.toContain("review-nav");
		expect(REVIEW_CSS).not.toContain("lvl-");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-outline__link{display:flex;align-items:center;gap:var(--space-2);min-height:32px;padding:0 8px",
		);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline__title{display:flex;align-items:center;min-height:32px;");
	});

	test("closes the head with air, not a rule under the finish block", () => {
		// A rule under the finish block read as a box drawn around it rather than as the seam between
		// the rail's two parts; the head's own padding parts them.
		expect(REVIEW_CSS).toContain(".review-panel--head{padding-bottom:var(--space-3)}");
		expect(REVIEW_CSS).not.toContain("border-bottom:1px solid var(--border-strong)");
	});
});

test("keeps a settled card's ink, rather than fading it under AA", () => {
	// The 0.72 opacity took the 12px label to 3.12:1 (2.81:1 in light) and the quote to 3.26/3.15;
	// the success border, the "settled" word and the muted body carry the state instead.
	expect(REVIEW_CSS).not.toContain(".bf-comment--resolved .bf-comment__label");
	expect(REVIEW_CSS).not.toContain(".bf-comment--resolved .bf-comment__quote");
	expect(REVIEW_CSS).toContain(".bf-comment--resolved .bf-comment__body{color:var(--muted)}");
});

test("keeps a note's actions until the reader is at the card", () => {
	// Three verbs on every card at rest read as a toolbar beside the plan, and the block's own `+`
	// already waits for the pointer. Opacity rather than display, so the row keeps its box and its
	// tab stop: `:focus-within` is what draws it for a keyboard (#1723).
	expect(REVIEW_CSS).toContain(".bf-comment__actions{display:flex;gap:4px;opacity:0;");
	expect(REVIEW_CSS).toContain(
		".bf-comment:hover .bf-comment__actions,.bf-comment:focus-within .bf-comment__actions{opacity:1}",
	);
	// A device with no hover never meets that rule, so it draws the row as it draws the block's `+`.
	expect(REVIEW_CSS).toContain("@media (hover:none){\n.bf-block__add{opacity:1}\n.bf-comment__actions{opacity:1}\n}");
});

test("draws the row's four doors in one ladder, and the dialog a refine opens", () => {
	// One ladder, strongest disposition first: run it, change it, send these notes, go back (#1685).
	const html = reviewPage();
	const at = (id: string) => html.indexOf(`id="${id}"`);
	expect(at("approve")).toBeLessThan(at("refine"));
	expect(at("refine")).toBeLessThan(at("save"));
	expect(html).toContain('id="refine-dialog"');
	expect(html).toContain('id="refine-text"');
	// A viewer writes nothing, so it gets neither the verb nor the dialog.
	const viewer = reviewPage({ role: "viewer", canApprove: false });
	expect(viewer).not.toContain('id="refine"');
	expect(viewer).not.toContain('id="refine-dialog"');
});

describe("the rail's numbers", () => {
	/** The page's document, as a fragment that paints through it reaches its nodes: none of its own. */
	const stubDocument = () => {
		const scope = globalThis as unknown as { document?: unknown };
		const before = scope.document;
		scope.document = { getElementById: () => null, querySelectorAll: () => [] };
		return () => {
			scope.document = before;
		};
	};

	test("says what a row's size counts, and what its count counts", () => {
		// A link's name is the section and its facts. Two bare numbers read "Context 7 1", which names
		// neither, so each span is an image with its own sentence (#1723).
		const dom = shippedRenderOutline();
		const list = dom.build("ul");
		const entries = [{ id: "s-2", level: 2, line: 2, text: "Context", size: 4 }];
		const counters = dom.renderOutline(list as unknown as ClientNode, entries);
		const row = list.children[0]?.children[0];
		const span = (className: string) => row?.children.find((child) => child.className === className);
		expect(span("review-outline__size")?.getAttribute("role")).toBe("img");
		expect(span("review-outline__size")?.getAttribute("aria-label")).toBe("4 blocks");

		// The count is drawn empty and named as the facts fill it, because the number and its subject
		// are one fact: the rail cannot print one without the other.
		const restore = stubDocument();
		try {
			renderFacts([{ line: 2 }], counters, entries);
		} finally {
			restore();
		}
		expect(span("review-outline__count")?.textContent).toBe("1");
		expect(span("review-outline__count")?.getAttribute("role")).toBe("img");
		expect(span("review-outline__count")?.getAttribute("aria-label")).toBe("1 note");
	});
});

describe("the switch's sentences", () => {
	test("one per view and per nothing, none sharing another's words", () => {
		// The type is the completeness guard; this is the half a type cannot see, two rows that
		// answer with the same sentence under different labels.
		const sentences = Object.values(VIEW_NOTES).flatMap((byReason) => Object.values(byReason));
		expect(sentences).toHaveLength(4);
		expect(new Set(sentences).size).toBe(4);
	});

	test("counts what a view hid, and says nothing for the whole plan", () => {
		expect(viewNote("all", { shown: 4, hidden: 0 })).toBe("");
		expect(viewNote("changed", { shown: 3, hidden: 1 })).toBe("Showing 3 of 4 blocks — 1 hidden");
		expect(viewNote("comments", { shown: 4, hidden: 0, empty: "headings" })).toBe(VIEW_NOTES.comments.headings);
	});
});
