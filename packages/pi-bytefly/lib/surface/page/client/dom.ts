/**
 * The DOM helpers a page's bundle splices: the element constructor, the chip node, and the two
 * types the page hands back. Every one of them reaches `globalThis.document`, which is the cast
 * that names what a page guarantees — a browser — because this project compiles without a DOM lib.
 */

import type { ChipTone } from "../atoms.ts";

/** The geometry a node measures in the layout: the members every page fragment reads off it. */
export interface ClientBounds {
	top: number;
	left: number;
	bottom: number;
}

export interface ClientClassList {
	add(name: string): void;
	remove(name: string): void;
	toggle(name: string, on?: boolean): void;
}

export interface ClientStyle {
	width: string;
	height: string;
}

export interface ClientNode {
	className: string;
	textContent: string | null;
	title: string;
	hidden: boolean;
	href: string;
	id: string;
	style: ClientStyle;
	type: string;
	scrollTop: number;
	clientHeight: number;
	scrollHeight: number;
	previousElementSibling: ClientNode | null;
	getBoundingClientRect(): ClientBounds;
	contains(other: ClientNode | null): boolean;
	focus(options?: { preventScroll?: boolean }): void;
	classList: ClientClassList;
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	removeAttribute(name: string): void;
	appendChild(child: ClientNode): void;
	/** Insert a node before `before`, or last when that is null; a node already here moves. */
	insertBefore(node: ClientNode, before: ClientNode | null): ClientNode;
	/** The children in document order. Live: a caller that places nodes reads it as it goes. */
	children: ArrayLike<ClientNode>;
	remove(): void;
	replaceChildren(): void;
	querySelector(selector: string): ClientNode | null;
	querySelectorAll(selector: string): ArrayLike<ClientNode>;
	/**
	 * The document this node belongs to, for a rule that must find a field the page draws outside
	 * the pane — a note card in the notes column. Absent on a stand-in, which is its own scope.
	 */
	ownerDocument?: ClientDocument;
	setSelectionRange?(start: number, end: number): void;
	scrollIntoView?(options?: { block?: string }): void;
	addEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
	removeEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
}

/** What the page document exposes to a fragment: the one stub the runtime needs. */
export interface ClientDocument {
	createElement(tag: string): ClientNode;
	getElementById(id: string): ClientNode | null;
	querySelector(selector: string): ClientNode | null;
	querySelectorAll(selector: string): ArrayLike<ClientNode>;
	activeElement?: ClientNode | null;
}

/** What `document.createElement` has to answer for these helpers. */
interface RuntimeDocument {
	createElement(tag: string): ClientNode;
}

/** The animation-frame clock the outline's scroll watch reads. */
export interface FrameApi {
	requestAnimationFrame(callback: () => void): number;
	cancelAnimationFrame(handle: number): void;
}

/**
 * One element with an optional class and text.
 *
 * `text` is set as `textContent`, never parsed: a card title and a plan's prose are both
 * model- or user-written, and the one property that cannot execute is the one to use.
 */
/**
 * The page's document, or a test's stand-in, as the slice the caller reads.
 *
 * Reached through `globalThis` because this project compiles without a DOM lib, and typed by the
 * caller because a fragment may read only a few members of it. One cast here keeps every caller
 * free of one.
 */
export function documentOf<T = ClientDocument>(): T {
	return (globalThis as unknown as { document: T }).document;
}

/** The animation-frame clock, typed for the fragments that schedule one frame per pass. */
export function framesOf(): FrameApi {
	return globalThis as unknown as FrameApi;
}

export function el(tag: string, className?: string, text?: string | null): ClientNode {
	const node = documentOf<RuntimeDocument>().createElement(tag);
	if (className) node.className = className;
	if (text !== undefined && text !== null) node.textContent = String(text);
	return node;
}

/**
 * A status tag as a node: the kit's class and tone, and the label as text.
 *
 * The string twin ({@link chip}) also takes a trusted `icon`; a node never parses, so this one
 * takes a label and whatever needs no markup. A page whose script builds a tag asks here rather
 * than spelling `bf-tag` in a bundle no type checker reads.
 */
export function chipNode(options: { label: string; tone?: ChipTone }): ClientNode {
	return el("span", options.tone ? "bf-tag bf-tone--" + options.tone : "bf-tag", options.label);
}

/** Options for {@link tabItemNode}: one filter cell a page builds after a frame. */
export interface TabItemNodeOptions {
	/** Element id, which the page derives from its strip and the value. */
	id: string;
	/** Visible label, set as text. */
	label: string;
	/** What the item selects. */
	value: string;
	/** What the place lists, printed in the kit's count slot. */
	count?: string;
	/** Whether this is the pressed place. */
	pressed?: boolean;
}

/**
 * A filter cell as a node: the kit's item, the value it selects, and the count in its own slot.
 *
 * The string twin is `tabStrip` (`../atoms.ts`), which no bundle can call: a page that builds its
 * strip from a frame asks here rather than spelling `bf-tabs__item` in a string no type checker
 * reads. The count is a child node with `textContent`, so a lane's `3/12` cannot become markup.
 */
export function tabItemNode(options: TabItemNodeOptions): ClientNode {
	const node = el("button", "bf-tabs__item", options.count === undefined ? options.label : `${options.label} `);
	node.type = "button";
	node.id = options.id;
	node.setAttribute("data-value", options.value);
	node.setAttribute("aria-pressed", String(options.pressed === true));
	if (options.count !== undefined) node.appendChild(el("span", "bf-tabs__count", options.count));
	return node;
}

/** What {@link drawKeyed} may ask of the page that owns the list. */
export interface DrawKeyedOptions {
	/** Focus a replaced node that held the reader's focus, once the new node is in place. */
	refocus?: (node: ClientNode) => void;
	/**
	 * The attribute that names what a node is, for that focus: the key by default.
	 *
	 * A key names what was drawn, and a node replaced because its face moved still holds the same
	 * thing — so a page names its identity attribute here (the board's `data-card`) and the focus
	 * follows the card rather than the words on it.
	 */
	focusKey?: string;
	/** Called for every placed node after the list settles: a page's marks, painted after the frame. */
	after?: (node: ClientNode) => void;
}

/**
 * Draw one list from a frame: keep the node whose item did not move, replace the one that did,
 * insert what arrived, remove what left.
 *
 * The key is the page's and is read off the drawn node (`data-key`), so the rule that keeps a page
 * honest is stated in one place: **a key covers every input the builder read, and none of the text
 * it wrote** — an age the ticker rewrites in place is not an input, and a key that named it would
 * rebuild every row a minute. A node drawn with no key is never matched, so a builder that forgets
 * one repaints its item rather than keeping a wrong node.
 *
 * Everything a reader holds lives on the node, so this is the one loop that decides whether it
 * survives a frame: a kept node keeps its selection, its hover and its focus; a replaced node that
 * held the focus gets it back through `refocus`, found by the identity attribute the page names —
 * which a key that moved cannot name, and which is the key when the page names none. Placement
 * runs in one pass by index and removal is by key from a snapshot taken before it, so an insertion
 * cannot shift a node already decided. No box is measured: a folded list is drawn but hidden, and a
 * hidden node measures as nothing.
 *
 * Its helpers are written inside, because a page receives this body alone: `pageSource` splices one
 * function, so a module-scope constant or a sibling helper beside it is a name nothing defines on
 * the page.
 */
export function drawKeyed<T>(
	list: ClientNode,
	items: readonly T[],
	draw: (item: T) => ClientNode,
	options: DrawKeyedOptions = {},
): void {
	const KEY = "data-key";
	const FOCUS = options.focusKey ?? KEY;
	const active = (): ClientNode | null => {
		const doc = (globalThis as unknown as { document?: { activeElement?: ClientNode | null } }).document;
		return doc?.activeElement ?? null;
	};
	const snapshot = (): ClientNode[] => {
		const nodes: ClientNode[] = [];
		for (let index = 0; index < list.children.length; index += 1) nodes.push(list.children[index]);
		return nodes;
	};
	const focusKeyOf = (node: ClientNode): string | undefined => {
		const named = node.getAttribute(FOCUS) ?? node.getAttribute(KEY);
		return named === null || named === "" ? undefined : named;
	};
	const focused = active();
	let held: string | undefined;
	if (focused !== null) {
		for (const node of snapshot()) {
			if (!node.contains(focused)) continue;
			held = focusKeyOf(node);
			break;
		}
	}
	const before = snapshot();
	const have = new Map<string, ClientNode>();
	for (const node of before) {
		const key = node.getAttribute(KEY);
		if (key !== null && key !== "") have.set(key, node);
	}
	// Draw first, because a node carries the key that decides whether it is kept — and remove before
	// placing, so a node a frame keeps is never moved only because a departure stood in front of it.
	// A needless move is a selection lost: the browser's move is a remove and an insert.
	const drawn = items.map(draw);
	const wanted = new Set<string>();
	for (const node of drawn) {
		const key = node.getAttribute(KEY) ?? "";
		if (key !== "") wanted.add(key);
	}
	for (const node of before) {
		const key = node.getAttribute(KEY) ?? "";
		if (key !== "" && wanted.has(key)) continue;
		node.remove();
	}
	const placed: ClientNode[] = [];
	for (const node of drawn) {
		const key = node.getAttribute(KEY) ?? "";
		const kept = key === "" ? undefined : have.get(key);
		const at = list.children[placed.length] ?? null;
		const place = kept ?? node;
		if (place !== at) list.insertBefore(place, at);
		placed.push(place);
	}
	if (held !== undefined && options.refocus !== undefined) {
		const found = placed.find((candidate) => focusKeyOf(candidate) === held);
		const now = active();
		if (found !== undefined && (now === null || !found.contains(now))) options.refocus(found);
	}
	if (options.after !== undefined) for (const node of placed) options.after(node);
}
