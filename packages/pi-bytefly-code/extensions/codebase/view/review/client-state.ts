/**
 * The review client's shared state shapes and pure rules.
 *
 * Every typed client module reads the page through a small deps interface, and the helpers here
 * are the ones more than one of them needs: the row and anchor geometry, the island's comment
 * and reviewed lookups, the reference and state words, and the toast. They take their document,
 * island, and timer through arguments, so a unit suite drives them with a plain stand-in.
 *
 * The source of these functions is spliced into the page's one IIFE as `REVIEW_STATE_JS`, ahead
 * of every capability fragment, so a body may call another exported body by its own name.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { plural as pluralImpl } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

// Page-scope bindings for spliced bodies: the host's transpiler rewrites imported call sites to
// namespaces the page never defines, while a local binding stays bare.
const plural = pluralImpl;

export interface Anchor {
	side: "old" | "new";
	line: number;
}

export interface Cursor {
	path: string;
	row: number;
}

export interface RangeAnchor {
	path: string;
	row: number;
}

export interface ReviewComment {
	id: string;
	rel: string;
	line: number;
	side: string;
	endLine?: number;
	body: string;
	state: string;
	quote?: string;
	parent?: string;
}

export interface ReviewData {
	comments?: ReviewComment[];
	reviewed?: string[];
	files?: number;
	narrow?: number;
	id?: string;
	rev?: string;
	token?: string;
	limits: { quote: number; body: number };
}

export interface DraftRecord {
	id: string;
	rev: string;
	path: string;
	line: number;
	side: string;
	endLine?: number;
	quote?: string;
	parent?: string;
	text: string;
}

export interface ComposerSpan {
	id: string | null;
	path: string;
	line: number;
	side: string;
	endLine?: number;
	quote?: string;
	parent?: string;
	text: string;
	wrap?: ReviewNode;
}

export interface UnplaceableDraft {
	id: string;
	path: string;
	line: number;
	side: string;
	text: string;
}

export interface ComposerOptions {
	id?: string;
	seed?: string;
	moved?: boolean;
	focus?: boolean;
	parent?: string;
	parentText?: string;
	endLine?: number;
	quote?: string;
	clipped?: boolean;
	was?: string;
}

export interface SelectionResult {
	span?: {
		path: string;
		line: number;
		side: string;
		endLine?: number;
		quote?: string;
		clipped?: boolean;
	};
	refusal?: string;
}

export interface PostAnswer {
	ok: boolean;
	status?: number;
	body?: {
		review?: { comments: ReviewComment[]; reviewed: string[] };
		id?: string;
		message?: string;
		error?: string;
	} | null;
}

export interface ReviewClassList {
	add(name: string): void;
	remove(name: string): void;
	toggle(name: string, on?: boolean): void;
	contains(name: string): boolean;
}

export interface ReviewStyle {
	width: string;
	bottom: string;
	height: string;
	setProperty(name: string, value: string): void;
	removeProperty(name: string): void;
}

export interface ReviewEvent {
	key?: string;
	metaKey?: boolean;
	ctrlKey?: boolean;
	altKey?: boolean;
	shiftKey?: boolean;
	target?: ReviewNode | null;
	data?: string;
	preventDefault(): void;
	stopPropagation(): void;
}

export interface ReviewNode {
	id: string;
	className: string;
	textContent: string | null;
	title: string;
	hidden: boolean;
	href: string;
	type: string;
	value: string;
	checked: boolean;
	disabled: boolean;
	placeholder: string;
	tabIndex: number;
	tagName: string;
	isContentEditable?: boolean;
	scrollTop: number;
	offsetHeight: number;
	clientHeight: number;
	scrollHeight: number;
	nodeType: number;
	style: ReviewStyle;
	classList: ReviewClassList;
	childNodes: ArrayLike<ReviewNode>;
	children: ArrayLike<ReviewNode>;
	parentNode: ReviewNode | null;
	parentElement: ReviewNode | null;
	nextSibling: ReviewNode | null;
	nextElementSibling: ReviewNode | null;
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
	removeAttribute(name: string): void;
	querySelector(selector: string): ReviewNode | null;
	querySelectorAll(selector: string): ArrayLike<ReviewNode>;
	appendChild(child: ReviewNode): void;
	insertBefore(node: ReviewNode, before: ReviewNode | null): ReviewNode;
	removeChild(node: ReviewNode): void;
	remove(): void;
	replaceChildren(): void;
	contains(other: ReviewNode | null): boolean;
	closest(selector: string): ReviewNode | null;
	compareDocumentPosition(node: ReviewNode): number;
	getBoundingClientRect(): { top: number; bottom: number };
	scrollIntoView(options?: { block?: string }): void;
	focus(options?: { preventScroll?: boolean }): void;
	blur(): void;
	click(): void;
	addEventListener(type: string, listener: (event: ReviewEvent) => void): void;
	ownerDocument?: ReviewDocument;
}

export interface ReviewDocument {
	getElementById(id: string): ReviewNode | null;
	querySelector(selector: string): ReviewNode | null;
	querySelectorAll(selector: string): ArrayLike<ReviewNode>;
	createElement(tag: string): ReviewNode;
	addEventListener(type: string, listener: (event: ReviewEvent) => void): void;
	activeElement: ReviewNode | null;
	body: ReviewNode;
}

export interface ReviewStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface ReviewLocation {
	href: string;
	hash: string;
	search: string;
	assign(url: string): void;
	reload(): void;
}

export interface ReviewWindow {
	innerHeight: number;
	location: ReviewLocation;
	history: { replaceState(data: unknown, title: string, url?: string): void };
	localStorage: ReviewStorage;
	sessionStorage: ReviewStorage;
	navigator?: { clipboard?: { writeText(text: string): Promise<void> } };
	matchMedia(query: string): {
		matches: boolean;
		addEventListener?: (type: string, run: () => void) => void;
		addListener?: (run: () => void) => void;
	} | null;
	getComputedStyle(node: ReviewNode): { overflowY: string };
	requestAnimationFrame(callback: () => void): number;
	addEventListener(type: string, listener: (event: ReviewEvent) => void): void;
	rvSend?: { open(): void; close(): void; isOpen(): boolean };
	bfKeys?: { toggle(): void; isOpen(): boolean };
}

export interface ReviewElementFactory {
	(tag: string, className?: string, text?: string | null): ReviewNode;
}

export function byId(doc: ReviewDocument, id: string): ReviewNode | null {
	return doc.getElementById(id);
}

export function nodeList(doc: ReviewDocument, selector: string): ReviewNode[] {
	return Array.prototype.slice.call(doc.querySelectorAll(selector)) as ReviewNode[];
}

export function sections(doc: ReviewDocument): ReviewNode[] {
	return nodeList(doc, ".rv-file");
}

export function sectionFor(doc: ReviewDocument, path: string): ReviewNode | null {
	return (
		sections(doc).filter(function (section) {
			return section.getAttribute("data-path") === path;
		})[0] || null
	);
}

export function railFor(doc: ReviewDocument, path: string): ReviewNode | null {
	return (
		nodeList(doc, ".cb-rail-row").filter(function (row) {
			return row.getAttribute("data-path") === path;
		})[0] || null
	);
}

export function rowFor(doc: ReviewDocument, path: string, line: number, side: string): ReviewNode | null {
	const section = sectionFor(doc, path);
	if (!section) return null;
	const rows = section.querySelectorAll(".bf-diff-line");
	for (let index = 0; index < rows.length; index++) {
		const node = rows[index];
		if (!node) continue;
		const numbers = node.querySelectorAll(".browse-diff-no");
		const wanted = side === "old" ? numbers[0] : numbers[1];
		if (wanted && (wanted.textContent ?? "").trim() === String(line)) return node;
	}
	// A whole file is one side of the comparison and numbered by the file itself, so the row a comment
	// names is its line's own, whichever side it was written on: the thread lands under that row of the
	// counting panel, which is the line a reader looking for it is reading.
	const whole = section.querySelectorAll("pre.bf-code--numbered .bf-code__line");
	return whole[line - 1] || null;
}

export function draftsOf(data: ReviewData): ReviewComment[] {
	return (data.comments || []).filter(function (comment) {
		return comment.state === "draft";
	});
}

export function reviewedSet(data: ReviewData): Set<string> {
	return new Set(data.reviewed || []);
}

export function commentsFor(data: ReviewData, path: string): ReviewComment[] {
	return (data.comments || []).filter(function (comment) {
		return comment.rel === path;
	});
}

export function commentBody(data: ReviewData, id: string): string {
	const found = (data.comments || []).filter(function (comment) {
		return comment.id === id;
	})[0];
	return found ? found.body : "";
}

export function pageStateOf(data: ReviewData, path: string): string {
	if (reviewedSet(data).has(path)) return "reviewed";
	return commentsFor(data, path).length > 0 ? "commented" : "new";
}

export function stateWord(state: string): string {
	// A file without a comment is not "unread": the page cannot know that.
	return state === "reviewed" ? "marked reviewed" : "no comment";
}

/**
 * What a row says about itself on its title, where the visible line no longer says it.
 *
 * The same rule as page.ts's railNote: the count if there is one, then the state where the
 * count leaves it unsaid. The markup case and the browser case hold the two to one answer (#817).
 */
export function railNote(data: ReviewData, path: string): string {
	const count = commentsFor(data, path).length;
	const state = pageStateOf(data, path);
	if (count === 0) return stateWord(state);
	return plural(count, "comment") + (state === "reviewed" ? ", marked reviewed" : "");
}

export function splitPath(path: string): { dir: string; name: string } {
	const cut = path.lastIndexOf("/");
	return cut < 0 ? { dir: "", name: path } : { dir: path.slice(0, cut), name: path.slice(cut + 1) };
}

/** A comment's opening words, so a head or a button names which one it is. */
export function excerpt(text: string | null | undefined): string {
	const line = String(text || "")
		.replace(/\s+/g, " ")
		.trim();
	return line.length > 40 ? line.slice(0, 39) + "…" : line;
}

/** One row's anchor: the new line when it has one, else the old, so a deletion is reachable. */
export function rowAnchor(row: ReviewNode | null): Anchor | null {
	if (!row) return null;
	const numbers = row.querySelectorAll(".browse-diff-no");
	const newNo = numbers[1] ? Number((numbers[1].textContent ?? "").trim()) : NaN;
	if (newNo) return { side: "new", line: newNo };
	const oldNo = numbers[0] ? Number((numbers[0].textContent ?? "").trim()) : NaN;
	if (oldNo) return { side: "old", line: oldNo };
	return null;
}

/** The rows of a file a cursor can stand on: those that carry a line number on a side. */
export function numberedRows(section: ReviewNode | null): ReviewNode[] {
	const rows = section ? section.querySelectorAll(".bf-diff-line") : [];
	const out: ReviewNode[] = [];
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index];
		if (row && rowAnchor(row)) out.push(row);
	}
	return out;
}

/** A diff row's own text: its code, without the two gutters and the sign the renderer puts first. */
export function rowText(row: ReviewNode): string {
	const parts: string[] = [];
	const nodes = row.childNodes;
	for (let index = 3; index < nodes.length; index++) parts.push((nodes[index]?.textContent ?? "") || "");
	return parts.join("");
}

/** The rail's visible files, in the order the rail lists them. */
export function visibleFiles(doc: ReviewDocument): string[] {
	return nodeList(doc, ".cb-rail-row")
		.filter(function (row) {
			return !row.hidden;
		})
		.map(function (row) {
			return row.getAttribute("data-path") ?? "";
		});
}

export function rowAtCursor(doc: ReviewDocument, cursor: Cursor | null): ReviewNode | null {
	if (!cursor) return null;
	const rows = numberedRows(sectionFor(doc, cursor.path));
	return rows[cursor.row] || null;
}

export interface ToastDeps {
	doc: ReviewDocument;
	win: ReviewWindow;
	barClearance(edgeBottom: number): number;
	setTimer(callback: () => void, ms: number): number;
	clearTimer(id: number): void;
	toastTimer: number;
}

export function toast(deps: ToastDeps, message: string): void {
	const el = byId(deps.doc, "rv-toast");
	if (!el) return;
	// The bar owns the bottom slot while it is open, so a toast shown then sits above it. The
	// clearance is the bar's own measurement, shared with the diff's inset (#930); a closed bar
	// answers 0 and leaves the sheet's 64px alone.
	const clearance = deps.barClearance(deps.win.innerHeight);
	el.style.bottom = clearance > 0 ? clearance + "px" : "";
	el.textContent = message;
	el.setAttribute("data-open", "true");
	deps.clearTimer(deps.toastTimer);
	deps.toastTimer = deps.setTimer(function () {
		el.setAttribute("data-open", "false");
	}, 3200);
}

/** The shared state helpers as source, for the review client bundle. */
export const REVIEW_STATE_JS = [
	byId,
	nodeList,
	sections,
	sectionFor,
	railFor,
	rowFor,
	draftsOf,
	reviewedSet,
	commentsFor,
	commentBody,
	pageStateOf,
	stateWord,
	railNote,
	splitPath,
	excerpt,
	rowAnchor,
	numberedRows,
	rowText,
	visibleFiles,
	rowAtCursor,
	toast,
]
	.map(pageSource)
	.join("\n\n");
