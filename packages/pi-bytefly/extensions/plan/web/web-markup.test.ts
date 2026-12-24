/**
 * The plan review page's Chrome-free markup, stylesheet and sentence claims, carried from the
 * retired browser suites `web-rail.test.ts`, `web-comments.test.ts`, `web-controls.test.ts`
 * and `web-switch.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import { MARKDOWN_SHAPE } from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts";
import { MARKDOWN_VIEW_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { submitOnModEnter, WEB_COMMENTS_JS } from "./web-comments.ts";
import { WEB_COMPOSER_JS } from "./web-composer.ts";
import { VIEW_NOTES, reviewNote as viewNote } from "./web-note.ts";
import { renderFacts, WEB_OUTLINE_JS } from "./web-outline.ts";
import { REVIEW_CSS, renderReviewPage, type ReviewPageData } from "./web-page.ts";
import { WEB_PLAN_JS, type PlanRenderDeps } from "./web-plan.ts";
import { reviewPageData } from "./web-payload.ts";
import { REVIEW_CLIENT_JS } from "./web-client.ts";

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
		approval: { steps: 2, judged: 0, setsGoal: true },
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

describe("the page's header and live state", () => {
	test("names the product lowercase and gives the page its one h1", () => {
		const html = reviewPage();
		expect(html).toContain('<span class="bf-context">plan</span>');
		expect(html).toContain('<h1 class="sr-only">plan — Add rate limiting</h1>');
	});

	test("a parked page yields the chip to a dropped stream and stops the turn ring", () => {
		expect(REVIEW_CLIENT_JS).toContain(
			'if (parked && state === "live") return { tone: "accent", label: "working \\u00b7 with Pi" }',
		);
		expect(REVIEW_CLIENT_JS).not.toContain('if (parked) return { tone: "accent", label: "working \\u00b7 with Pi" }');
		expect(REVIEW_CLIENT_JS).toContain('var working = parkedNow && liveBadge.state() === "live";');
	});
});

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

	test("draws the switch's caption on a viewer's page too", () => {
		// The caption names the document this reader is looking at, so a viewer gets it too:
		// both roles' rails are one order, and only the facts differ.
		const viewer = reviewPage({ role: "viewer", canApprove: false });
		expect(viewer).toContain('<p class="bf-tabs__label" id="review-view-label">Show in the plan</p>');
		expect(viewer).toContain('id="review-view" role="group" aria-labelledby="review-view-label"');
		expect(viewer).toContain('"role":"viewer"');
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

/** A node built for the shipped comment, composer-row and plan fragments in Bun. */
interface FakeFragmentNode {
	tag: string;
	className: string;
	textContent: string | null;
	hidden: boolean;
	href: string;
	title: string;
	id: string;
	style: { height: string };
	children: FakeFragmentNode[];
	attributes: Map<string, string>;
	classList: {
		add(name: string): void;
		remove(name: string): void;
		toggle(name: string, on?: boolean): void;
	};
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	removeAttribute(name: string): void;
	appendChild(child: FakeFragmentNode): void;
	replaceChildren(): void;
	querySelector(selector: string): FakeFragmentNode | null;
	querySelectorAll(selector: string): FakeFragmentNode[];
	addEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
	click(): void;
	contains(other: unknown): boolean;
}

function fakeFragmentNode(tag: string, className?: string): FakeFragmentNode {
	const node: FakeFragmentNode = {
		tag,
		className: className ?? "",
		textContent: null,
		hidden: false,
		href: "",
		title: "",
		id: "",
		style: { height: "" },
		children: [],
		attributes: new Map<string, string>(),
		classList: {
			add(name: string) {
				if (!node.className.split(/\s+/).includes(name)) {
					node.className = node.className === "" ? name : `${node.className} ${name}`;
				}
			},
			remove(name: string) {
				node.className = node.className
					.split(/\s+/)
					.filter((part) => part !== "" && part !== name)
					.join(" ");
			},
			toggle(name: string, on?: boolean) {
				const has = node.className.split(/\s+/).includes(name);
				const want = on ?? !has;
				if (want === has) return;
				if (want) node.classList.add(name);
				else node.classList.remove(name);
			},
		},
		setAttribute(name: string, value: string) {
			node.attributes.set(name, value);
		},
		getAttribute(name: string) {
			return node.attributes.get(name) ?? null;
		},
		removeAttribute(name: string) {
			node.attributes.delete(name);
		},
		appendChild(child: FakeFragmentNode) {
			node.children.push(child);
		},
		replaceChildren() {
			node.children = [];
		},
		querySelector() {
			return null;
		},
		querySelectorAll() {
			return [];
		},
		addEventListener() {},
		click() {},
		contains(other: unknown) {
			if (other === node) return true;
			return node.children.some((child) => child.contains(other));
		},
	};
	return node;
}

function fakeFragmentElement(tag: string, className?: string, text?: string | null): FakeFragmentNode {
	const node = fakeFragmentNode(tag, className);
	if (text !== undefined && text !== null) node.textContent = String(text);
	return node;
}

function fragmentDescendants(root: FakeFragmentNode): FakeFragmentNode[] {
	const out: FakeFragmentNode[] = [];
	const walk = (node: FakeFragmentNode): void => {
		for (const child of node.children) {
			out.push(child);
			walk(child);
		}
	};
	walk(root);
	return out;
}

function fragmentWithClass(root: FakeFragmentNode, name: string): FakeFragmentNode[] {
	return fragmentDescendants(root).filter((node) => node.className.split(/\s+/).includes(name));
}

function fragmentOnly(nodes: readonly FakeFragmentNode[], what: string): FakeFragmentNode {
	const node = nodes[0];
	if (node === undefined) throw new Error(`no ${what} was drawn`);
	return node;
}

type CommentCards = (box: FakeFragmentNode, list: readonly Record<string, unknown>[]) => void;
type CommentUnplaced = (container: FakeFragmentNode, list: readonly Record<string, unknown>[]) => void;

function shippedCommentCards(role = "owner"): { renderCommentCards: CommentCards; renderUnplaced: CommentUnplaced } {
	return new Function(
		"el",
		"role",
		`${WEB_COMMENTS_JS}\nreturn { renderCommentCards: renderCommentCards, renderUnplaced: renderUnplaced };`,
	)(fakeFragmentElement, role) as {
		renderCommentCards: CommentCards;
		renderUnplaced: CommentUnplaced;
	};
}

interface ShippedIntentRow {
	el: FakeFragmentNode;
	state: { intent: string; scope: string };
}

type IntentCopy = (intent: string) => { obligation: string; add: string; hint: string };

function shippedComposerRow(): {
	intentRow: (intent?: string, scope?: string, onChange?: (intent: string, scope: string) => void) => ShippedIntentRow;
	intentCopy: IntentCopy;
} {
	return new Function("el", `${WEB_COMPOSER_JS}\nreturn { intentRow: intentRow, intentCopy: intentCopy };`)(
		fakeFragmentElement,
	) as {
		intentRow: (
			intent?: string,
			scope?: string,
			onChange?: (intent: string, scope: string) => void,
		) => ShippedIntentRow;
		intentCopy: IntentCopy;
	};
}

function shippedPlanFrame(): (deps: PlanRenderDeps, watch: () => null, previousWatch: null) => null {
	return (
		new Function("el", `${WEB_PLAN_JS}\nreturn { renderPlanFrame: renderPlanFrame };`)(fakeFragmentElement) as {
			renderPlanFrame: (deps: PlanRenderDeps, watch: () => null, previousWatch: null) => null;
		}
	).renderPlanFrame;
}

describe("the note card's markup", () => {
	test("names a stored refine's reach and a decline's reason on the card", () => {
		const box = fakeFragmentNode("div");
		const { renderCommentCards } = shippedCommentCards();
		renderCommentCards(box, [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "context",
				text: "cut it to a sentence",
				line: 3,
				intent: "refine",
				scope: "section",
				outcome: { state: "declined", rev: "3", reason: "would drop the fallback path" },
			},
		]);
		const card = fragmentOnly(box.children, "card");
		expect(card.getAttribute("data-outcome")).toBe("declined");
		expect(fragmentOnly(fragmentWithClass(card, "bf-note__intent"), "intent chip").textContent).toBe(
			"REFINE \u00b7 this section",
		);
		expect(fragmentOnly(fragmentWithClass(card, "bf-note__outcome"), "outcome line").textContent).toBe(
			"declined in rev 3: would drop the fallback path",
		);
	});

	test("prints an answered ask's words under its own state", () => {
		const box = fakeFragmentNode("div");
		const { renderCommentCards } = shippedCommentCards();
		renderCommentCards(box, [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "context",
				text: "is the burst 10/s?",
				line: 3,
				intent: "ask",
				outcome: { state: "answered", rev: "4", reason: "ten tokens, the burst case" },
			},
		]);
		const card = fragmentOnly(box.children, "card");
		expect(card.getAttribute("data-outcome")).toBe("answered");
		expect(fragmentOnly(fragmentWithClass(card, "bf-note__intent"), "intent chip").textContent).toBe("ASK");
		expect(fragmentOnly(fragmentWithClass(card, "bf-note__outcome"), "outcome line").textContent).toBe(
			"answered in rev 4: ten tokens, the burst case",
		);
	});

	test("states an applied note's revision and leaves a plain note unmarked", () => {
		const box = fakeFragmentNode("div");
		const { renderCommentCards } = shippedCommentCards();
		renderCommentCards(box, [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "context",
				text: "name the ceiling",
				line: 3,
				intent: "refine",
				scope: "block",
				outcome: { state: "applied", rev: "3" },
			},
			{ at: "2026-12-09T10:00:00.000Z", section: "context", text: "and say what it answers with", line: 3 },
		]);
		const refined = fragmentOnly(box.children.slice(0, 1), "refined card");
		const plain = fragmentOnly(box.children.slice(1), "plain card");
		expect(fragmentOnly(fragmentWithClass(refined, "bf-note__outcome"), "outcome line").textContent).toBe(
			"applied in rev 3",
		);
		expect(fragmentWithClass(plain, "bf-note__intent")).toHaveLength(0);
		expect(fragmentWithClass(plain, "bf-note__outcome")).toHaveLength(0);
		expect(plain.getAttribute("data-outcome")).toBeNull();
		expect(fragmentOnly(fragmentWithClass(plain, "bf-comment__body"), "plain body").textContent).toBe(
			"and say what it answers with",
		);
	});

	test("draws notes whose section the plan lost in one orphan box with the record intact", () => {
		const container = fakeFragmentNode("div");
		const { renderUnplaced } = shippedCommentCards();
		renderUnplaced(container, [{ at: "2026-12-09T10:00:00.000Z", section: "verification", text: "ten pass?" }]);
		const box = fragmentOnly(container.children, "orphan box");
		expect(box.className).toContain("bf-comments--orphans");
		expect(box.getAttribute("role")).toBe("list");
		expect(box.getAttribute("aria-label")).toBe("Notes on a section this plan no longer has");
		expect(fragmentOnly(box.children, "orphan head").textContent).toContain("no longer has");
		expect(fragmentOnly(fragmentWithClass(box, "bf-comment__body"), "orphan body").textContent).toBe("ten pass?");
	});
});

describe("the composer's kind row markup", () => {
	test("opens on a note with the table's words and no scope control", () => {
		const row = shippedComposerRow();
		const made = row.intentRow(undefined, undefined, undefined);
		expect(made.state).toEqual({ intent: "note", scope: "section" });
		const radios = fragmentWithClass(made.el, "bf-intent");
		expect(radios.map((radio) => radio.getAttribute("data-intent"))).toEqual(["note", "ask"]);
		expect(radios.map((radio) => radio.textContent)).toEqual(["Note", "Ask"]);
		expect(radios.map((radio) => radio.getAttribute("aria-checked"))).toEqual(["true", "false"]);
		const group = fragmentOnly(fragmentWithClass(made.el, "bf-intents__kinds"), "radio group");
		expect(group.getAttribute("role")).toBe("radiogroup");
		expect(group.getAttribute("aria-label")).toBe("What this note is");
		expect(fragmentOnly(fragmentWithClass(made.el, "bf-intents__gloss"), "gloss").textContent).toBe(
			"an argument, which the agent weighs before it revises.",
		);
		expect(fragmentWithClass(made.el, "bf-scope")).toHaveLength(0);
		expect(row.intentCopy("note").add).toBe("Add note");
		expect(row.intentCopy("note").hint).toContain("Leave a note");
		expect(row.intentCopy("note").hint).toContain("Ctrl+Enter");
	});
});

describe("a composing field's submit chord", () => {
	interface ChordEvent {
		key: string;
		shiftKey?: boolean;
		ctrlKey?: boolean;
		metaKey?: boolean;
		altKey?: boolean;
		isComposing?: boolean;
		preventDefault(): void;
	}

	test("leaves Enter to the field, submits on Ctrl/Cmd+Enter, and never during an IME composition", () => {
		const listeners: Array<(event: ChordEvent) => void> = [];
		const area = {
			addEventListener(type: string, listener: (event: ChordEvent) => void) {
				if (type === "keydown") listeners.push(listener);
			},
		};
		let submitted = 0;
		submitOnModEnter(area, () => (submitted += 1));
		const send = (init: Partial<ChordEvent>): number => {
			let prevented = 0;
			listeners[0]?.({ key: "Enter", preventDefault: () => (prevented += 1), ...init });
			return prevented;
		};
		expect(send({}), "Enter stays the field's newline").toBe(0);
		expect(send({ shiftKey: true })).toBe(0);
		expect(send({ ctrlKey: true, isComposing: true }), "an IME composition never submits").toBe(0);
		expect(submitted).toBe(0);
		expect(send({ ctrlKey: true })).toBe(1);
		expect(send({ metaKey: true })).toBe(1);
		expect(send({ ctrlKey: true, altKey: true })).toBe(0);
		expect(submitted).toBe(2);
	});
});

describe("the plan's block controls", () => {
	test("offers a comment control only on blocks filed under a section", () => {
		const renderPlanFrame = shippedPlanFrame();
		const plan = fakeFragmentNode("div");
		const watched = renderPlanFrame(
			{
				planEl: plan as unknown as ClientNode,
				outlineList: null,
				focused: null,
				blocks: () => [
					{ start: 0, kind: "heading", lines: ["# Add rate limiting"], text: "Add rate limiting" },
					{ start: 1, kind: "paragraph", lines: ["Start with the token bucket."], section: "context" },
				],
				notes: () => [],
				activeIndex: () => -1,
				setActiveIndex: () => {},
				pendingQuote: () => null,
				clearPendingQuote: () => {},
				renderBlock: () => {},
				renderComments: () => {},
				renderUnplaced: () => {},
				selectionIn: () => "",
				open: () => {},
				facts: () => {},
				updateState: () => {},
			},
			() => null,
			null,
		);
		expect(watched).toBeNull();
		const blocks = fragmentWithClass(plan, "bf-block");
		expect(blocks.map((block) => block.getAttribute("data-line"))).toEqual(["0", "1"]);
		expect(fragmentWithClass(fragmentOnly(blocks.slice(0, 1), "heading block"), "bf-block__add")).toHaveLength(0);
		expect(fragmentWithClass(fragmentOnly(blocks.slice(1, 2), "paragraph block"), "bf-block__add")).toHaveLength(1);
	});
});

describe("the page's layout rules", () => {
	test("sets a comment field at 16px, so a phone does not zoom on focus", () => {
		// The kit's textarea inherits the document's 15px body size; the page names the one size a
		// field on a phone needs, or iOS zooms the whole page on focus.
		expect(REVIEW_CSS).toContain(".bf-composer .bf-textarea,.bf-comment .bf-textarea{font-size:16px}");
	});

	test("sizes a row's proof at its fit-content cap, and the band on the document's measure", () => {
		// The rule first: the proof's track is its own text's width up to a 42% cap, while the two rows
		// that are not a claim beside a proof — a mark's column, and the phone's single column stated
		// later so it wins — keep their shapes.
		expect(REVIEW_CSS).toContain("grid-template-columns:minmax(0,1fr) fit-content(42%)");
		expect(REVIEW_CSS).toContain('[data-primitive="by-mark"]{grid-template-columns:1.2em minmax(0,1fr)');
		expect(REVIEW_CSS).toContain(".bf-row{grid-template-columns:minmax(0,1fr);row-gap:2px}");
	});

	test("prints the band on the document's edge, where the body prints", () => {
		// On paper the blocks zero their gutter and the threads zero theirs; the band takes the same
		// cut in the print block, so a printed promise does not sit right of the body it belongs to.
		expect(REVIEW_CSS).toContain("@media print{");
		expect(REVIEW_CSS).toContain(".bf-review>.bf-block{padding:0 0 6px}");
		expect(REVIEW_CSS).toContain(".bf-promise{padding:0 0 var(--space-3)}");
	});

	test("reads the section line without a width cap, and clips at the row", () => {
		// The line takes the row it is in; the old 24ch cap left ~600px empty beside it, and the row
		// clips its own overflow rather than letting the section push the verbs off the header.
		expect(REVIEW_CSS).toContain(
			"#reading-section{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;",
		);
		expect(REVIEW_CSS).not.toContain("max-width:24ch");
	});

	test("hangs a file group's head inside the row it opens, with the island's count", () => {
		// A child of the row's own block, not a block beside it: a view that hides the row hides the
		// head. The count is the island's, not a second count the browser makes.
		const interleaved = [
			"# Curate the fixtures",
			"",
			"## Files",
			"",
			"- + `packages/pi-bytefly/lib/record/board/card.ts`",
			"- ~ `packages/pi-bytefly/lib/record/board/query.ts`",
			"- − `packages/pi-bytefly/lib/record/board/pile.ts`",
			"- + `packages/pi-bytefly/lib/record/board/sign.ts`",
			"- ~ `packages/pi-bytefly/lib/record/board/mark.ts`",
			"",
			"## Notes",
			"",
			"Prose after the section.",
			"",
		].join("\n");
		const { blocks } = reviewPageData({
			base: "",
			path: "~/.pi/agent/plans/probe/curate.md",
			content: interleaved,
			caller: { role: "owner" },
			token: "tok",
			canApprove: true,
		});
		const renderPlanFrame = shippedPlanFrame();
		const plan = fakeFragmentNode("div");
		renderPlanFrame(
			{
				planEl: plan as unknown as ClientNode,
				outlineList: null,
				focused: null,
				blocks: () => blocks,
				notes: () => [],
				activeIndex: () => -1,
				setActiveIndex: () => {},
				pendingQuote: () => null,
				clearPendingQuote: () => {},
				renderBlock: () => {},
				renderComments: () => {},
				renderUnplaced: () => {},
				selectionIn: () => "",
				open: () => {},
				facts: () => {},
				updateState: () => {},
			},
			() => null,
			null,
		);
		const drawn = fragmentWithClass(plan, "bf-block").flatMap((block) =>
			fragmentWithClass(block, "bf-filegroup").map((head) => ({
				text: `${fragmentOnly(fragmentWithClass(head, "bf-filegroup__label"), "label").textContent}${fragmentOnly(fragmentWithClass(head, "bf-filegroup__count"), "count").textContent}`,
				line: block.getAttribute("data-line"),
			})),
		);
		expect(drawn.map((head) => head.text)).toEqual(["added2", "changed2", "removed1"]);
		// The first head names the group on the row the plan wrote first for that mark.
		expect(drawn[0]?.line).toBe("4");
	});
});

describe("the review's step list and keys sheet", () => {
	test("draws a step as the kit's task item, checked or not, one item per block", () => {
		// The walk's vocabulary is the kit's: one class for both task states, its drawn checkbox, and
		// the disabled/checked attributes that make a done step read as done without being editable.
		expect(MARKDOWN_SHAPE.task).toEqual({ item: "task", check: "md-check" });
		expect(MARKDOWN_VIEW_JS).toContain("cell.className = shape.task.item;");
		expect(MARKDOWN_VIEW_JS).toContain('var check = el("input", shape.task.check);');
		expect(MARKDOWN_VIEW_JS).toContain('check.setAttribute("disabled", "");');
		expect(MARKDOWN_VIEW_JS).toContain('if (done) check.setAttribute("checked", "");');
		// A split ordered list keeps its marker's number on the item rather than converting the marker.
		expect(MARKDOWN_VIEW_JS).toContain("parseInt(String(item.marker), 10)");
		expect(WEB_PLAN_JS).toContain('wrap.setAttribute("data-run-end", "1")');
		// One block per list item, so a comment points at a step rather than at a list.
		expect(WEB_PLAN_JS).toContain('if (block.kind === "list" && !nextIsList(index))');
	});

	test("keeps the keys sheet as the page's one keymap, with no hint line left behind", () => {
		const html = reviewPage();
		expect(html).not.toContain("review-hints");
		expect(html).toContain('id="keys-dialog"');
		expect(html).toContain("Next and previous block with a comment");
		expect(html).toContain("Show everything, what changed, or the comments");
		expect(html).toContain("Ctrl+Enter");
		expect((html.match(/class="bf-kbd"/g) ?? []).length).toBeGreaterThanOrEqual(6);
	});
});
