/**
 * The list loop, over a list that is not a browser.
 *
 * `drawKeyed` decides what a frame does to a page's nodes, and every assertion here is about that
 * decision rather than about a card: a node kept when its key did not move (with the reader's
 * selection and hover on it), a node replaced when it did, an arrival placed at its position, a
 * departure removed, an order change that moves rather than redraws, and the focus the reader left
 * inside a node the loop replaced.
 *
 * A fake list, because the loop's contract is those six members — `children`, `insertBefore`,
 * `getAttribute`, `remove`, `contains`, and the document's one focused node — and a browser would
 * cost a second to prove arithmetics that a bare object proves in a millisecond. The browser's half
 * is `extensions/board/view/hold.test.ts`, where the same decisions are read on the shipped page.
 */

import { describe, expect, test } from "bun:test";
import { type ClientNode, drawKeyed } from "./dom.ts";

/** One node of the fake list: its key, its children, and whether it is in a list at all. */
class FakeNode {
	readonly attributes = new Map<string, string>();
	readonly children: FakeNode[] = [];
	parent: FakeNode | undefined;

	constructor(readonly label: string) {}

	getAttribute(name: string): string | null {
		return this.attributes.get(name) ?? null;
	}

	setAttribute(name: string, value: string): void {
		this.attributes.set(name, value);
	}

	remove(): void {
		if (this.parent === undefined) return;
		const at = this.parent.children.indexOf(this);
		if (at >= 0) this.parent.children.splice(at, 1);
		this.parent = undefined;
	}

	contains(other: unknown): boolean {
		if (other === this) return true;
		return this.children.some((child) => child.contains(other));
	}

	get key(): string {
		return this.getAttribute("data-key") ?? "";
	}
}

/** The list as the loop sees it: a node whose children are the drawn items. */
function fakeList(): FakeNode & {
	children: FakeNode[];
	insertBefore(node: FakeNode, before: FakeNode | null): FakeNode;
} {
	const list = new FakeNode("list") as FakeNode & {
		children: FakeNode[];
		insertBefore(node: FakeNode, before: FakeNode | null): FakeNode;
	};
	(
		list as unknown as {
			insertBefore(node: FakeNode, before: FakeNode | null): FakeNode;
		}
	).insertBefore = (node, before) => {
		node.remove();
		const at = before === null ? list.children.length : list.children.indexOf(before);
		if (at < 0) throw new Error(`no node to place before: ${before?.label ?? "null"}`);
		list.children.splice(at, 0, node);
		node.parent = list;
		return node;
	};
	return list;
}

/** A drawn node, keyed by the item it was drawn from — what a page's builder answers. */
function drawnNode(key: string): FakeNode {
	const node = new FakeNode(key);
	node.setAttribute("data-key", key);
	// The board's own shape: the identity is the key up to its first colon, so a face that moved keeps
	// the thing it belongs to. The loop reads it only to give a replaced node's focus back.
	node.setAttribute("data-card", key.split(":")[0]);
	return node;
}

/** Put `node` in the list as a frame before this one left it. */
function placed(list: FakeNode, node: FakeNode): FakeNode {
	list.children.push(node);
	node.parent = list;
	return node;
}

/** The list's keys, in order: what a reader sees. */
function keysOf(list: FakeNode): string[] {
	return list.children.map((node) => node.key);
}

/** Run `body` with the document's focused node set, which is the one global the loop reads. */
function withFocus(focused: FakeNode | undefined, body: () => void): void {
	const doc = globalThis as unknown as { document?: { activeElement: unknown } };
	const previous = doc.document;
	doc.document = { activeElement: focused };
	try {
		body();
	} finally {
		if (previous === undefined) delete doc.document;
		else doc.document = previous;
	}
}

/** The loop, over a fake list it may treat as the DOM's. */
function draw(
	list: FakeNode,
	items: readonly string[],
	options: { refocus?: (node: ClientNode) => void; after?: (node: ClientNode) => void } = {},
): void {
	drawKeyed(list as unknown as ClientNode, items, (item) => drawnNode(item) as unknown as ClientNode, {
		focusKey: "data-card",
		...options,
	});
}

describe("drawKeyed", () => {
	test("keeps the node whose key held and replaces the one whose key moved", () => {
		const list = fakeList();
		const first = placed(list, drawnNode("1:4|"));
		const moved = placed(list, drawnNode("2:4|"));
		draw(list, ["1:4|", "2:5|"]);
		expect(list.children[0]).toBe(first);
		expect(list.children[1]).not.toBe(moved);
		expect(list.children[1]?.key).toBe("2:5|");
		// The replaced node is gone from the list, not merely moved aside.
		expect(moved.parent).toBeUndefined();
	});

	test("places an arrival where the frame puts it and removes the one that left", () => {
		const list = fakeList();
		const one = placed(list, drawnNode("1"));
		const three = placed(list, drawnNode("3"));
		draw(list, ["1", "2", "3"]);
		expect(keysOf(list)).toEqual(["1", "2", "3"]);
		expect(list.children[0]).toBe(one);
		expect(list.children[2]).toBe(three);
		draw(list, ["1", "3"]);
		expect(keysOf(list)).toEqual(["1", "3"]);
	});

	test("moves a node rather than drawing it again when only the order changed", () => {
		const list = fakeList();
		const one = placed(list, drawnNode("1"));
		const two = placed(list, drawnNode("2"));
		draw(list, ["2", "1"]);
		expect(keysOf(list)).toEqual(["2", "1"]);
		// The same objects, reordered: a reader's hover on either survives.
		expect(list.children[0]).toBe(two);
		expect(list.children[1]).toBe(one);
	});

	test("gives the focus back for a replaced node, and never takes it otherwise", () => {
		const refocused: ClientNode[] = [];
		// Focus inside a node the frame keeps: nothing to restore, and nothing to take.
		const quiet = fakeList();
		const kept = placed(quiet, drawnNode("1:1|"));
		const heldTitle = new FakeNode("title");
		kept.children.push(heldTitle);
		withFocus(heldTitle, () => {
			draw(quiet, ["1:1|", "2:1|"], { refocus: (node) => refocused.push(node) });
		});
		expect(refocused).toEqual([]);

		// Focus inside the node whose face moved: the card is the same card, so the new node gets it.
		const moved = fakeList();
		placed(moved, drawnNode("1:1|"));
		const replaced = placed(moved, drawnNode("2:1|"));
		const goneTitle = new FakeNode("title");
		replaced.children.push(goneTitle);
		withFocus(goneTitle, () => {
			draw(moved, ["1:1|", "2:2|"], { refocus: (node) => refocused.push(node) });
		});
		expect(refocused).toEqual([moved.children[1] as unknown as ClientNode]);

		// Focus somewhere else entirely is not the list's to move.
		const elsewhere = fakeList();
		placed(elsewhere, drawnNode("3:1|"));
		withFocus(undefined, () => {
			draw(elsewhere, ["3:2|"], { refocus: (node) => refocused.push(node) });
		});
		expect(refocused).toHaveLength(1);
	});

	test("calls the page's hook once per placed node, after the list settled", () => {
		const list = fakeList();
		placed(list, drawnNode("1"));
		const seen: string[] = [];
		const settled: string[] = [];
		draw(list, ["1", "2"], {
			after: (node) => {
				seen.push(node.getAttribute("data-key") ?? "");
				settled.push(keysOf(list).join(","));
			},
		});
		expect(seen).toEqual(["1", "2"]);
		// Both calls read the finished list: a mark painted from a half-built column would be wrong.
		expect(settled).toEqual(["1,2", "1,2"]);
	});

	test("draws an item with no key every time rather than matching it to something", () => {
		const list = fakeList();
		const first = placed(list, drawnNode(""));
		draw(list, [""]);
		// An unkeyed node is never kept: a builder that forgot its key repaints instead of lying.
		expect(list.children[0]).not.toBe(first);
		expect(list.children).toHaveLength(1);
	});
});
