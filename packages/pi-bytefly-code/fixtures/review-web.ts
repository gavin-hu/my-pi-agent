/**
 * A small stand-in for the review page's browser surface: a plain node tree and a plain window,
 * so the typed client rules can be driven without a browser and without touching globals.
 */

import { pathRef, plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { typing } from "@gavin-hu/pi-bytefly/lib/surface/page/client/keys.ts";
import { checkComposerText, clipQuote, submitOnModEnter } from "@gavin-hu/pi-bytefly/lib/surface/page/note/composer.ts";
import {
	clearStoredDraft,
	mintDraftId,
	readStoredDraft,
	writeStoredDraft,
} from "@gavin-hu/pi-bytefly/lib/surface/page/note/draft.ts";
import { keyRoute, peelEscape } from "@gavin-hu/pi-bytefly/lib/surface/page/note/keys.ts";
import { keyAction } from "../extensions/codebase/shell/keys.ts";
import { composerAt, composerSpan } from "../extensions/codebase/view/review/client-drafts.ts";
import { pressView } from "../extensions/codebase/view/review/client-filter.ts";
import { readingLine } from "../extensions/codebase/view/review/client-reveal.ts";
import {
	byId,
	commentBody,
	commentsFor,
	draftsOf,
	excerpt,
	nodeList,
	numberedRows,
	pageStateOf,
	railFor,
	railNote,
	reviewedSet,
	rowAnchor,
	rowAtCursor,
	rowFor,
	rowText,
	sectionFor,
	sections,
	visibleFiles,
} from "../extensions/codebase/view/review/client-state.ts";
import { fileState, railNoteText, splitPath, stateWord } from "../extensions/codebase/view/review/labels.ts";
import type {
	ReviewClassList,
	ReviewDocument,
	ReviewEvent,
	ReviewNode,
	ReviewStyle,
	ReviewWindow,
} from "@gavin-hu/pi-bytefly-code/extensions/codebase/view/review/client-state.ts";

/** The typed helpers an injected deps interface carries, so a case never reaches across modules. */
export const reviewHelpers = {
	byId,
	commentBody,
	commentsFor,
	draftsOf,
	excerpt,
	nodeList,
	numberedRows,
	pageStateOf,
	railFor,
	railNote,
	reviewedSet,
	rowAnchor,
	rowAtCursor,
	rowFor,
	rowText,
	sectionFor,
	sections,
	visibleFiles,
	fileState,
	railNoteText,
	splitPath,
	stateWord,
	plural,
	pathRef,
	composerAt,
	composerSpan,
	readingLine,
	pressView,
	typing,
	keyAction,
	keyRoute,
	peelEscape,
	checkComposerText,
	clipQuote,
	submitOnModEnter,
	clearStoredDraft,
	mintDraftId,
	readStoredDraft,
	writeStoredDraft,
};

interface FakeStyle extends ReviewStyle {
	props: Record<string, string>;
}

export interface FakeNode extends ReviewNode {
	style: FakeStyle;
	box: { top: number; bottom: number; left: number };
	attrs: Record<string, string>;
	listeners: Record<string, Array<(event: ReviewEvent) => void>>;
	setParent(next: ReviewNode | null): void;
	emit(type: string, event?: Partial<ReviewEvent>): ReviewEvent;
}

interface FakeEvent extends ReviewEvent {
	defaultPrevented: boolean;
	propagationStopped: boolean;
}

interface FakeDocument extends ReviewDocument {
	emit(type: string, event?: Partial<ReviewEvent>): ReviewEvent;
	listeners: Record<string, Array<(event: ReviewEvent) => void>>;
}

interface FakeWindow extends ReviewWindow {
	frames: Array<() => void>;
	flushFrames(): void;
	assigned: string[];
	reloaded: number;
	replaced: string[];
	clipboardText: string[];
}

interface NodeOptions {
	id?: string;
	className?: string;
	text?: string | null;
	attrs?: Record<string, string>;
	box?: { top: number; bottom: number; left?: number };
}

export function fakeNode(doc: ReviewDocument, tag: string, options: NodeOptions = {}): FakeNode {
	const kids: FakeNode[] = [];
	let parent: ReviewNode | null = null;
	const attrs: Record<string, string> = { ...(options.attrs ?? {}) };
	if (options.id !== undefined) attrs.id = options.id;
	if (options.className !== undefined) attrs.class = options.className;
	const listeners: Record<string, Array<(event: ReviewEvent) => void>> = {};
	const styleProps: Record<string, string> = {};
	const classes = new Set<string>(
		(options.className ?? "").split(/\s+/).filter(function (name) {
			return name !== "";
		}),
	);
	const classList: ReviewClassList = {
		add: function (name: string) {
			classes.add(name);
			attrs.class = [...classes].join(" ");
		},
		remove: function (name: string) {
			classes.delete(name);
			attrs.class = [...classes].join(" ");
		},
		toggle: function (name: string, on?: boolean) {
			const next = on === undefined ? !classes.has(name) : on;
			if (next) classList.add(name);
			else classList.remove(name);
		},
		contains: function (name: string) {
			return classes.has(name);
		},
	};
	const style: FakeStyle = {
		width: "",
		bottom: "",
		height: "",
		props: styleProps,
		setProperty: function (name: string, value: string) {
			styleProps[name] = value;
		},
		removeProperty: function (name: string) {
			delete styleProps[name];
		},
	};
	const node: FakeNode = {
		id: options.id ?? "",
		className: options.className ?? "",
		textContent: options.text ?? null,
		title: "",
		hidden: false,
		href: attrs.href ?? "",
		type: "",
		value: "",
		checked: false,
		disabled: false,
		placeholder: "",
		tabIndex: 0,
		tagName: tag.toUpperCase(),
		isContentEditable: false,
		scrollTop: 0,
		offsetHeight: 0,
		clientHeight: 0,
		scrollHeight: 0,
		nodeType: 1,
		style: style,
		classList: classList,
		get childNodes() {
			return kids;
		},
		get children() {
			return kids;
		},
		get parentNode() {
			return parent;
		},
		get parentElement() {
			return parent;
		},
		get nextSibling() {
			if (!parent) return null;
			const siblings = parent.children as ArrayLike<ReviewNode>;
			for (let index = 0; index < siblings.length; index += 1) {
				if (siblings[index] === node) return siblings[index + 1] ?? null;
			}
			return null;
		},
		get nextElementSibling() {
			return node.nextSibling;
		},
		attrs: attrs,
		box: { top: options.box?.top ?? 0, bottom: options.box?.bottom ?? 0, left: options.box?.left ?? 0 },
		listeners: listeners,
		getAttribute: function (name: string) {
			return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
		},
		setAttribute: function (name: string, value: string) {
			attrs[name] = value;
			if (name === "id") node.id = value;
			if (name === "class") {
				node.className = value;
				classes.clear();
				for (const part of value.split(/\s+/)) {
					if (part !== "") classes.add(part);
				}
			}
			if (name === "href") node.href = value;
		},
		removeAttribute: function (name: string) {
			delete attrs[name];
		},
		querySelector: function (selector: string) {
			return queryAll(node, selector, true)[0] ?? null;
		},
		querySelectorAll: function (selector: string) {
			return queryAll(node, selector, false);
		},
		appendChild: function (child: ReviewNode) {
			const fake = child as FakeNode;
			if (fake.parentNode) fake.parentNode.removeChild(fake);
			kids.push(fake);
			setParent(fake, node);
		},
		insertBefore: function (child: ReviewNode, before: ReviewNode | null) {
			const fake = child as FakeNode;
			if (fake.parentNode) fake.parentNode.removeChild(fake);
			const at = before ? kids.indexOf(before as FakeNode) : -1;
			if (at < 0) kids.push(fake);
			else kids.splice(at, 0, fake);
			setParent(fake, node);
			return fake;
		},
		removeChild: function (child: ReviewNode) {
			const at = kids.indexOf(child as FakeNode);
			if (at >= 0) kids.splice(at, 1);
			setParent(child as FakeNode, null);
		},
		remove: function () {
			if (node.parentNode) node.parentNode.removeChild(node);
		},
		replaceChildren: function () {
			for (const child of kids) setParent(child, null);
			kids.length = 0;
		},
		contains: function (other: ReviewNode | null) {
			let cursor: ReviewNode | null = other;
			while (cursor) {
				if (cursor === node) return true;
				cursor = cursor.parentNode;
			}
			return false;
		},
		closest: function (selector: string) {
			let cursor: ReviewNode | null = node;
			while (cursor) {
				if (matches(cursor as FakeNode, selector)) return cursor;
				cursor = cursor.parentNode;
			}
			return null;
		},
		compareDocumentPosition: function (other: ReviewNode) {
			const order = flatten(doc.body as FakeNode);
			const mine = order.indexOf(node);
			const theirs = order.indexOf(other as FakeNode);
			if (mine < 0 || theirs < 0) return 1;
			if (mine < theirs) return 4;
			if (mine > theirs) return 2;
			return 0;
		},
		getBoundingClientRect: function () {
			return node.box;
		},
		scrollIntoView: function () {
			// Only the fact that the call happened matters to the rules under test.
		},
		focus: function () {
			doc.activeElement = node;
		},
		blur: function () {
			if (doc.activeElement === node) doc.activeElement = null;
		},
		click: function () {
			node.emit("click");
		},
		previousElementSibling: null,
		addEventListener: function (type: string, listener: (event: ReviewEvent) => void) {
			const list = listeners[type] ?? [];
			list.push(listener);
			listeners[type] = list;
		},
		removeEventListener: function () {},
		ownerDocument: doc,
		setParent: function (next: ReviewNode | null) {
			parent = next;
		},
		emit: function (type: string, event: Partial<ReviewEvent> = {}) {
			const built: FakeEvent = {
				key: event.key,
				metaKey: event.metaKey === true,
				ctrlKey: event.ctrlKey === true,
				altKey: event.altKey === true,
				shiftKey: event.shiftKey === true,
				target: event.target ?? node,
				data: event.data,
				defaultPrevented: false,
				propagationStopped: false,
				preventDefault: function () {
					built.defaultPrevented = true;
				},
				stopPropagation: function () {
					built.propagationStopped = true;
				},
			};
			for (const listener of listeners[type] ?? []) listener(built);
			return built;
		},
	};
	return node;
}

function setParent(child: FakeNode, parent: ReviewNode | null): void {
	child.setParent(parent);
}

function queryAll(root: FakeNode, selector: string, firstOnly: boolean): FakeNode[] {
	const parts = selector.trim().split(/\s+/);
	const out: FakeNode[] = [];
	const walk = function (node: FakeNode, ancestors: FakeNode[]): void {
		const children = node.children;
		for (let index = 0; index < children.length; index += 1) {
			const fake = children[index] as FakeNode;
			if (!fake) continue;
			if (matchesChain(fake, ancestors, parts)) {
				out.push(fake);
				if (firstOnly) return;
			}
			walk(fake, [...ancestors, fake]);
			if (firstOnly && out.length > 0) return;
		}
	};
	walk(root, [root]);
	return out;
}

function matchesChain(node: FakeNode, ancestors: FakeNode[], parts: string[]): boolean {
	if (!matches(node, parts[parts.length - 1] ?? "")) return false;
	if (parts.length === 1) return true;
	let remaining = parts.slice(0, -1);
	for (let index = ancestors.length - 1; index >= 0 && remaining.length > 0; index -= 1) {
		if (matches(ancestors[index] as FakeNode, remaining[remaining.length - 1] ?? ""))
			remaining = remaining.slice(0, -1);
	}
	return remaining.length === 0;
}

function matches(node: FakeNode, simple: string): boolean {
	const tagMatch = /^([A-Za-z][\w-]*)/.exec(simple);
	if (tagMatch && tagMatch[1]?.toLowerCase() !== node.tagName.toLowerCase()) return false;
	let rest = tagMatch ? simple.slice(tagMatch[0].length) : simple;
	const token = /(?:\.([\w-]+))|#([^.#[\s]+)|\[([^\]]+)\]/y;
	while (rest.length > 0) {
		token.lastIndex = 0;
		const hit = token.exec(rest);
		if (!hit || hit[0] === "") return false;
		if (hit[1] !== undefined) {
			if (!node.classList.contains(hit[1])) return false;
		} else if (hit[2] !== undefined) {
			if (node.id !== hit[2]) return false;
		} else {
			const attr = parseAttr(hit[3] ?? "");
			if (!attr) return false;
			const value = node.getAttribute(attr.name);
			if (value === null) return false;
			if (attr.op === "=" && value !== attr.value) return false;
			if (attr.op === "*=" && !value.includes(attr.value)) return false;
			if (attr.op === "^=" && !value.startsWith(attr.value)) return false;
			if (attr.op === "$=" && !value.endsWith(attr.value)) return false;
		}
		rest = rest.slice(hit[0].length);
	}
	return true;
}

function parseAttr(raw: string): { name: string; op?: string; value: string } | null {
	const match = /^([\w-]+)(?:(\*?=|\^=|\$=)(.*))?$/.exec(raw.trim());
	if (!match) return null;
	const value = (match[3] ?? "").replace(/^['"]|['"]$/g, "");
	return { name: match[1] ?? "", op: match[2], value: value };
}

function flatten(root: FakeNode): FakeNode[] {
	const out: FakeNode[] = [root];
	const walk = function (node: FakeNode): void {
		const children = node.children;
		for (let index = 0; index < children.length; index += 1) {
			const fake = children[index] as FakeNode;
			if (!fake) continue;
			out.push(fake);
			walk(fake);
		}
	};
	walk(root);
	return out;
}

export function reviewDiffRow(
	doc: ReviewDocument,
	oldNo: string,
	newNo: string,
	extraClass = "",
	text = "code",
): FakeNode {
	const row = fakeNode(doc, "div", { className: ("bf-diff-line " + extraClass).trim() });
	row.appendChild(fakeNode(doc, "span", { className: "browse-diff-no", text: oldNo }));
	row.appendChild(fakeNode(doc, "span", { className: "browse-diff-no", text: newNo }));
	row.appendChild(fakeNode(doc, "span", { text: "+" }));
	row.appendChild(fakeNode(doc, "span", { text }));
	return row;
}

export function createReviewFake(): { doc: FakeDocument; win: FakeWindow; flushFrames: () => void } {
	const docListeners: Record<string, Array<(event: ReviewEvent) => void>> = {};
	const doc: FakeDocument = {
		listeners: docListeners,
		activeElement: null,
		body: null as unknown as FakeNode,
		getElementById: function (id: string) {
			const found = flatten(doc.body as FakeNode).filter(function (node) {
				return node.id === id;
			});
			return found[0] ?? null;
		},
		querySelector: function (selector: string) {
			return queryAll(doc.body as FakeNode, selector, true)[0] ?? null;
		},
		querySelectorAll: function (selector: string) {
			return queryAll(doc.body as FakeNode, selector, false);
		},
		createElement: function (tag: string) {
			return fakeNode(doc, tag);
		},
		addEventListener: function (type: string, listener: (event: ReviewEvent) => void) {
			const list = docListeners[type] ?? [];
			list.push(listener);
			docListeners[type] = list;
		},
		emit: function (type: string, event: Partial<ReviewEvent> = {}) {
			const built: FakeEvent = {
				key: event.key,
				metaKey: event.metaKey === true,
				ctrlKey: event.ctrlKey === true,
				altKey: event.altKey === true,
				shiftKey: event.shiftKey === true,
				target: event.target ?? doc.body,
				data: event.data,
				defaultPrevented: false,
				propagationStopped: false,
				preventDefault: function () {
					built.defaultPrevented = true;
				},
				stopPropagation: function () {
					built.propagationStopped = true;
				},
			};
			for (const listener of docListeners[type] ?? []) listener(built);
			return built;
		},
	} as FakeDocument;
	const body = fakeNode(doc, "body");
	doc.body = body;

	const frames: Array<() => void> = [];
	const local = new Map<string, string>();
	const session = new Map<string, string>();
	const storage = function (map: Map<string, string>) {
		return {
			getItem: function (key: string) {
				return map.has(key) ? (map.get(key) ?? null) : null;
			},
			setItem: function (key: string, value: string) {
				map.set(key, value);
			},
			removeItem: function (key: string) {
				map.delete(key);
			},
		};
	};
	const assigned: string[] = [];
	const replaced: string[] = [];
	const clipboardText: string[] = [];
	const win: FakeWindow = {
		innerHeight: 800,
		location: {
			href: "http://localhost/code/review/1",
			hash: "",
			search: "",
			assign: function (url: string) {
				assigned.push(url);
			},
			reload: function () {
				win.reloaded += 1;
			},
		},
		history: {
			replaceState: function (_data: unknown, _title: string, url?: string) {
				if (url !== undefined) {
					replaced.push(url);
					if (url.startsWith("#")) win.location.hash = url;
				}
			},
		},
		localStorage: storage(local),
		sessionStorage: storage(session),
		navigator: {
			clipboard: {
				writeText: function (text: string) {
					clipboardText.push(text);
					return Promise.resolve();
				},
			},
		},
		matchMedia: function () {
			return { matches: false };
		},
		getComputedStyle: function () {
			return { overflowY: "visible" };
		},
		requestAnimationFrame: function (callback: () => void) {
			frames.push(callback);
			return frames.length;
		},
		addEventListener: function () {
			// Window-level listeners are not exercised by the rules under test.
		},
		frames: frames,
		flushFrames: function () {
			while (frames.length > 0) {
				const next = frames.shift();
				next?.();
			}
		},
		assigned: assigned,
		reloaded: 0,
		replaced: replaced,
		clipboardText: clipboardText,
	};
	return { doc, win, flushFrames: win.flushFrames };
}
