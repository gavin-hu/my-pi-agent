/**
 * The plan review page's Chrome-free markup, stylesheet and sentence claims, carried from the
 * retired browser suites `web-rail.test.ts`, `web-comments.test.ts`, `web-controls.test.ts`
 * and `web-switch.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import ts from "typescript";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import { MARKDOWN_SHAPE } from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts";
import { MARKDOWN_VIEW_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { submitOnModEnter } from "@gavin-hu/pi-bytefly/lib/surface/page/note/composer.ts";
import { WEB_COMMENTS_JS } from "./web-comments.ts";
import { WEB_COMPOSER_JS } from "./web-composer.ts";
import { VIEW_NOTES, reviewNote as viewNote } from "./web-note.ts";
import { renderFacts, WEB_OUTLINE_JS } from "./web-outline.ts";
import { renderReviewPage, type ReviewPageData } from "./web-page.ts";
import { WEB_PLAN_JS, type PlanRenderDeps } from "./web-plan.ts";
import { KIT_JS_PREFIX, REVIEW_CLIENT_JS, REVIEW_MODULE_FILES } from "./web-client.ts";
import { kitRoutes, PAGE_KIT_MODULES } from "@gavin-hu/pi-bytefly/lib/surface/page/kit.ts";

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
		expect(html).toContain('<link rel="stylesheet" href="/app.css">');
		expect(html).not.toContain("<style>");
		expect(html).not.toMatch(/\sstyle="/);
		expect(html).toContain('<span class="bf-context">plan</span>');
		expect(html).toContain('<h1 class="sr-only">plan — Add rate limiting</h1>');
	});

	test("a parked page yields the chip to a dropped stream and stops the turn ring", () => {
		expect(REVIEW_CLIENT_JS).toContain(
			'if (parked && state === "live") return { tone: "accent", label: "working \\u00b7 with Pi" }',
		);
		expect(REVIEW_CLIENT_JS).not.toContain('if (parked) return { tone: "accent", label: "working \\u00b7 with Pi" }');
		expect(REVIEW_CLIENT_JS).toContain('var working = parkedNow && liveBadge.state() === "live";');
		expect(REVIEW_CLIENT_JS).not.toMatch(/(?:^|[^\w$.])_[A-Za-z$][\w$]*\.[A-Za-z$][\w$]*/m);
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
			renderFacts([{ line: 2 }], { total: 1, open: 1, resolved: 0 }, counters, entries);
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
		"saved",
		"approved",
		"closed",
		"parked",
		"asking",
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

	test("marks a draft card with the written-not-sent chip", () => {
		const box = fakeFragmentNode("div");
		const { renderCommentCards } = shippedCommentCards();
		renderCommentCards(box, [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "context",
				text: "half a thought",
				line: 3,
				draft: true,
			},
		]);
		const card = fragmentOnly(box.children, "card");
		expect(fragmentOnly(fragmentWithClass(card, "bf-note__draft"), "draft chip").textContent).toBe("\u270e draft");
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
					{ start: 0, end: 0, kind: "heading", lines: ["# Add rate limiting"], text: "Add rate limiting" },
					{
						start: 1,
						end: 1,
						kind: "paragraph",
						lines: ["Start with the token bucket."],
						section: "context",
					},
				],
				blockElements: () => [],
				setActive: () => null,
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

/** Every non-test client module under a directory, so a new fragment is scanned without a list to keep. */
function clientModules(dir: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) found.push(...clientModules(path));
		else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) found.push(path);
	}
	return found;
}

/** Runtime import bindings; type-only imports erase before the page receives the body. */
function runtimeImports(source: ts.SourceFile): Set<string> {
	const names = new Set<string>();
	for (const statement of source.statements) {
		if (!ts.isImportDeclaration(statement)) continue;
		const clause = statement.importClause;
		if (!clause || clause.isTypeOnly) continue;
		if (clause.name) names.add(clause.name.text);
		const bindings = clause.namedBindings;
		if (!bindings) continue;
		if (ts.isNamespaceImport(bindings)) names.add(bindings.name.text);
		else for (const element of bindings.elements) if (!element.isTypeOnly) names.add(element.name.text);
	}
	return names;
}

/** Functions a module can splice through `pageSource`, by the name the module binds them to. */
function localFunctions(source: ts.SourceFile): Map<string, ts.Node> {
	const found = new Map<string, ts.Node>();
	for (const statement of source.statements) {
		if (ts.isFunctionDeclaration(statement) && statement.name) found.set(statement.name.text, statement);
		if (ts.isVariableStatement(statement)) {
			for (const declaration of statement.declarationList.declarations) {
				if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
				if (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))
					found.set(declaration.name.text, declaration.initializer);
			}
		}
	}
	return found;
}

/** Every local function name passed to `pageSource` / `moduleSource` in one module. */
function splicedFunctions(source: ts.SourceFile): Set<string> {
	const names = new Set<string>();
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node)) {
			const callee = node.expression;
			if (ts.isIdentifier(callee) && (callee.text === "pageSource" || callee.text === "moduleSource")) {
				const first = node.arguments[0];
				if (first && ts.isIdentifier(first)) names.add(first.text);
			}
			if (
				ts.isPropertyAccessExpression(callee) &&
				callee.name.text === "map" &&
				node.arguments[0] &&
				ts.isIdentifier(node.arguments[0]) &&
				node.arguments[0].text === "pageSource" &&
				ts.isArrayLiteralExpression(callee.expression)
			) {
				for (const element of callee.expression.elements) if (ts.isIdentifier(element)) names.add(element.text);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return names;
}

/** Imported names a body reads, ignoring property/declaration names that merely shadow the text. */
function importedReferences(node: ts.Node, imports: ReadonlySet<string>): string[] {
	const found = new Set<string>();
	const visit = (child: ts.Node): void => {
		if (ts.isIdentifier(child) && imports.has(child.text)) {
			const parent = child.parent;
			const isName =
				(ts.isPropertyAccessExpression(parent) && parent.name === child) ||
				(ts.isPropertyAssignment(parent) && parent.name === child) ||
				(ts.isMethodDeclaration(parent) && parent.name === child) ||
				(ts.isPropertyDeclaration(parent) && parent.name === child) ||
				(ts.isParameter(parent) && parent.name === child) ||
				(ts.isVariableDeclaration(parent) && parent.name === child) ||
				(ts.isFunctionDeclaration(parent) && parent.name === child);
			if (!isName) found.add(child.text);
		}
		ts.forEachChild(child, visit);
	};
	ts.forEachChild(node, visit);
	return [...found];
}

test("serves every shared kit module from the one manifest", () => {
	expect(REVIEW_MODULE_FILES).toEqual(kitRoutes(KIT_JS_PREFIX, PAGE_KIT_MODULES));
});

test("the assembled review client and every kit module parse", () => {
	expect(() => new Function(REVIEW_CLIENT_JS.replace(/^import .*$/gm, ""))).not.toThrow();
	for (const [name, source] of Object.entries(REVIEW_MODULE_FILES)) {
		const body = source.replace(/^import [^\n]+\n/gm, "").replace(/^export /gm, "");
		expect(() => new Function(body), name).not.toThrow();
	}
});

test("no spliced client body reads a runtime import binding", () => {
	const violations: string[] = [];
	for (const file of clientModules(import.meta.dir)) {
		const source = ts.createSourceFile(
			file,
			readFileSync(file, "utf8"),
			ts.ScriptTarget.Latest,
			true,
			ts.ScriptKind.TS,
		);
		const imports = runtimeImports(source);
		const functions = localFunctions(source);
		for (const name of splicedFunctions(source)) {
			const body = functions.get(name);
			if (!body) {
				violations.push(`${file}: spliced ${name} is not a local function`);
				continue;
			}
			for (const imported of importedReferences(body, imports)) {
				violations.push(`${file}: ${name} reads imported ${imported}`);
			}
		}
	}
	expect(violations).toEqual([]);
});
