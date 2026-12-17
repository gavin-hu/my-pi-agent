/**
 * The outline jump's arrival hook, focus targeting and bundle bodies, carried from the retired
 * browser suite `web-jump.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";
import { shippedRenderOutline } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { REVIEW_CLIENT_JS } from "./web-client.ts";
import { focusBlock, focusSection, placeReader, WEB_JUMP_JS } from "./web-jump.ts";

const ENTRIES = [
	{ id: "s-1", level: 1, line: 1, text: "Goal" },
	{ id: "s-8", level: 2, line: 8, text: "Steps", changed: true },
	{ id: "s-20", level: 1, line: 20, text: "Risks" },
];

describe("the outline's arrival hook", () => {
	test("calls the hook with the section a jump named, and marks it first", () => {
		// A link scrolls the pane and nothing more, so the page hands the list a hook that puts the
		// keyboard on the block: the mark moves first, then the arrival is announced.
		const dom = shippedRenderOutline();
		const list = dom.build("ul");
		const jumped: string[] = [];
		dom.renderOutline(list as unknown as ClientNode, ENTRIES, (id) => jumped.push(id));
		const second = list.children[1]?.children[0];
		expect(second, "the outline draws one link per heading").toBeDefined();
		second?.click();
		expect(jumped).toEqual(["s-8"]);
		expect(dom.markedId(list)).toBe("s-8");
	});

	test("builds without a hook, which is the shape a caller with no plan frame passes", () => {
		// Session mail and the narrow band render this list too, through paths that have no block
		// to focus: a jump there must still mark the section, and never throw.
		const dom = shippedRenderOutline();
		const list = dom.build("ul");
		dom.renderOutline(list as unknown as ClientNode, ENTRIES);
		const first = list.children[0]?.children[0];
		expect(first, "the outline draws one link per heading").toBeDefined();
		expect(() => first?.click()).not.toThrow();
		expect(dom.markedId(list)).toBe("s-1");
	});
});

describe("the block a jump lands on", () => {
	/** A block double: the three members the rule reads, recording the focus it was given. */
	function block(): {
		node: Record<string, unknown>;
		attributes: Map<string, string>;
		calls: Array<{ preventScroll?: boolean }>;
	} {
		const attributes = new Map<string, string>();
		const calls: Array<{ preventScroll?: boolean }> = [];
		return {
			attributes,
			calls,
			node: {
				getAttribute: (name: string) => attributes.get(name) ?? null,
				setAttribute: (name: string, value: string) => attributes.set(name, value),
				focus: (options?: { preventScroll?: boolean }) => calls.push(options ?? {}),
			},
		};
	}

	test("becomes a focus target, and takes focus without scrolling the pane", () => {
		const target = block();
		const planEl = { querySelector: (selector: string) => (selector === "#s-8" ? target.node : null) };
		focusSection(planEl as unknown as ClientNode, "s-8");
		// `tabindex="-1"` is no tab stop, so the sequential point the reader had is unchanged.
		expect(target.attributes.get("tabindex")).toBe("-1");
		expect(target.calls).toEqual([{ preventScroll: true }]);
	});

	test("keeps a tabindex the block already has, and does nothing for an id it cannot find", () => {
		const target = block();
		target.attributes.set("tabindex", "0");
		const planEl = { querySelector: () => target.node };
		focusSection(planEl as unknown as ClientNode, "s-8");
		expect(target.attributes.get("tabindex")).toBe("0");
		expect(target.calls).toHaveLength(1);
		// A heading that moved has a new id, and a jump to the old one lands nowhere rather than throw.
		expect(() => focusSection({ querySelector: () => null } as unknown as ClientNode, "s-404")).not.toThrow();
		expect(() => focusSection(null, "s-404")).not.toThrow();
	});
});

describe("the block a walk lands on", () => {
	/** The page's quiet region, and the document a rule reads it through. */
	const withDocument = (live: { textContent: string | null } | null, run: () => void) => {
		const scope = globalThis as unknown as { document?: unknown };
		const before = scope.document;
		scope.document = { getElementById: () => live };
		try {
			run();
		} finally {
			scope.document = before;
		}
	};

	/** A block double: the three members the rule reads, recording the focus it was given. */
	const block = () => {
		const attributes = new Map<string, string>();
		const calls: Array<{ preventScroll?: boolean }> = [];
		return {
			attributes,
			calls,
			node: {
				getAttribute: (name: string) => attributes.get(name) ?? null,
				setAttribute: (name: string, value: string) => attributes.set(name, value),
				focus: (options?: { preventScroll?: boolean }) => calls.push(options ?? {}),
			} as unknown as ClientNode,
		};
	};

	test("takes the keyboard and says which step of how many it is", () => {
		// The wash and the scroll changed and nothing else did, so `j` was a silent move for a reader
		// who cannot see it: the block is a focus target now, and the quiet region names the place
		// (#1723). `preventScroll` keeps the focus off the pane the walk just placed.
		const target = block();
		const live = { textContent: null as string | null };
		withDocument(live, () => placeReader(target.node, 1, 12));
		expect(target.attributes.get("tabindex")).toBe("-1");
		expect(target.calls).toEqual([{ preventScroll: true }]);
		expect(live.textContent).toBe("Block 2 of 12");
	});

	test("keeps a tabindex the block carries, and says nothing with no block or no region", () => {
		const target = block();
		target.attributes.set("tabindex", "0");
		const live = { textContent: "Block 1 of 12" };
		withDocument(live, () => {
			placeReader(target.node, 0, 12);
			placeReader(null, 0, 12);
		});
		expect(target.attributes.get("tabindex")).toBe("0");
		expect(live.textContent).toBe("Block 1 of 12");
		// A page that draws no quiet region has nothing to say into, rather than a fault.
		const bare = block();
		withDocument(null, () => placeReader(bare.node, 2, 3));
		expect(bare.calls).toEqual([{ preventScroll: true }]);
	});

	test("carries every body the walk and the jump name into the bundle", () => {
		for (const body of [focusBlock, focusSection, placeReader]) expect(WEB_JUMP_JS.split(String(body)).length).toBe(2);
		expect(REVIEW_CLIENT_JS).toContain("placeReader(block, next, list.length)");
		expect(REVIEW_CLIENT_JS).toContain("placeReader(list[next], next, list.length)");
	});
});
