/**
 * The DOM helpers a page's bundle splices: the element constructor, the chip node, and the two
 * types the page hands back. Every one of them reaches `globalThis.document`, which is the cast
 * that names what a page guarantees — a browser — because this project compiles without a DOM lib.
 */

import type { ChipTone } from "../atoms.ts";

export interface ClientNode {
	className: string;
	textContent: string | null;
	title: string;
	hidden: boolean;
	href: string;
	id: string;
	style: { width: string };
	type: string;
	scrollTop: number;
	contains(other: ClientNode | null): boolean;
	focus(options?: { preventScroll?: boolean }): void;
	classList: { add(name: string): void; remove(name: string): void; toggle(name: string, on?: boolean): void };
	setAttribute(name: string, value: string): void;
	getAttribute(name: string): string | null;
	removeAttribute(name: string): void;
	appendChild(child: ClientNode): void;
	remove(): void;
	replaceChildren(): void;
	querySelector(selector: string): ClientNode | null;
	querySelectorAll(selector: string): ArrayLike<ClientNode>;
	scrollIntoView?(options?: { block?: string }): void;
	addEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
}

/** What `document.createElement` has to answer for these helpers. */
interface RuntimeDocument {
	createElement(tag: string): ClientNode;
}

/**
 * One element with an optional class and text.
 *
 * `text` is set as `textContent`, never parsed: a card title and a plan's prose are both
 * model- or user-written, and the one property that cannot execute is the one to use.
 */
export function el(tag: string, className?: string, text?: string | null): ClientNode {
	// Reached through `globalThis` and cast here, because this project compiles without a
	// DOM lib; the cast names what the page guarantees — it is a browser, and it has one.
	const node = (globalThis as unknown as { document: RuntimeDocument }).document.createElement(tag);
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
