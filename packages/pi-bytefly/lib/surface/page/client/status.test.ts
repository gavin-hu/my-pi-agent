/**
 * The bound live badge: the one runtime body four served pages share for their state line,
 * its reload reveal, and the reload click.
 *
 * The body is spliced, so these cases run the text a bundle gets under a stand-in `globalThis`,
 * the same way `stream/client.test.ts` drives the stream client. What a page *says* is its
 * options; what is shared is the table, the latch and the single listener.
 */

import { describe, expect, test } from "bun:test";
import { RUNTIME_MODULE_JS } from "../client-script.ts";
import type { ClientNode } from "./dom.ts";
import type { liveBind as LiveBind } from "./status.ts";

/** One stand-in node: the fields a live badge writes, and its click listeners. */
interface FakeNode extends ClientNode {
	/** Fire the node's click listeners, as the browser would. */
	click(): void;
	/** How many click listeners were attached — the badge binds exactly one. */
	clicks(): number;
}

/** A node with the full `ClientNode` surface, remembering only what a badge reads and writes. */
function badgeNode(id: string): FakeNode {
	const listeners: Array<() => void> = [];
	const node: FakeNode = {
		className: "",
		textContent: "",
		title: "",
		hidden: false,
		href: "",
		id,
		style: { width: "", height: "" },
		clientHeight: 0,
		scrollHeight: 0,
		previousElementSibling: null,
		getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 0 }),
		type: "",
		scrollTop: 0,
		contains: () => false,
		focus: () => {},
		classList: { add: () => {}, remove: () => {}, toggle: () => {} },
		setAttribute: () => {},
		getAttribute: () => null,
		removeAttribute: () => {},
		appendChild: () => node,
		insertBefore: () => node,
		children: [],
		remove: () => {},
		replaceChildren: () => {},
		querySelector: () => null,
		querySelectorAll: () => [],
		addEventListener: (type, listener) => {
			if (type === "click") listeners.push(() => listener({}));
		},
		removeEventListener: () => {},
		click: () => {
			for (const listener of listeners) listener();
		},
		clicks: () => listeners.length,
	};
	return node;
}

/** One page's two nodes, as the document holds them. */
interface Page {
	doc: { getElementById(id: string): ClientNode | null };
	chip: FakeNode;
	label: FakeNode;
	reload: FakeNode;
}

/** A page with a chip (carrying its text child) and a reload control. */
function page(options: { chip?: boolean; reload?: boolean } = {}): Page {
	const chip = badgeNode("live-state");
	const label = badgeNode("");
	chip.querySelector = (selector) => (selector === ".bf-live__text" ? label : null);
	const reload = badgeNode("reload-hint");
	reload.hidden = true;
	const nodes: Record<string, FakeNode | null> = {
		"live-state": options.chip === false ? null : chip,
		"reload-hint": options.reload === false ? null : reload,
	};
	return { doc: { getElementById: (id) => nodes[id] ?? null }, chip, label, reload };
}

const RUNTIME_BODY = RUNTIME_MODULE_JS.replace(/^export /gm, "");

/** The module runtime under a stand-in global, with one counter for the reload it triggers. */
function boot(): { liveBind: typeof LiveBind; reloads: () => number } {
	let count = 0;
	const globals = {
		location: {
			reload: () => {
				count += 1;
			},
		},
	};
	const spliced = new Function("globalThis", `${RUNTIME_BODY}\nreturn { liveBind: liveBind };`)(globals) as {
		liveBind: typeof LiveBind;
	};
	return { liveBind: spliced.liveBind, reloads: () => count };
}

describe("the bound live badge", () => {
	test("paints the four shared words, their tones, the suffix and the hover", () => {
		const { liveBind } = boot();
		const view = page();
		const badge = liveBind(view.doc, {
			chip: "live-state",
			reload: "reload-hint",
			suffix: (state) => (state === "live" ? " · 3m" : ""),
			title: (state) => "hover " + state,
		});
		const rows = [
			["connecting", "connecting…", "bf-live bf-tone--accent"],
			["live", "live · 3m", "bf-live bf-tone--success"],
			["reconnecting", "reconnecting…", "bf-live bf-tone--warn"],
			["dead", "offline", "bf-live bf-tone--danger"],
		] as const;
		for (const [state, word, tone] of rows) {
			badge.paint(state);
			expect(view.label.textContent, state).toBe(word);
			expect(view.chip.className, state).toBe(tone);
			expect(view.chip.title, state).toBe("hover " + state);
			expect(badge.state(), state).toBe(state);
		}
	});

	test("lets a page's own word override the shared table, with its tone and hover", () => {
		const { liveBind } = boot();
		const view = page();
		const badge = liveBind(view.doc, {
			chip: "live-state",
			reload: "reload-hint",
			words: (state) =>
				state === "live" ? { tone: "muted", label: "review closed", title: "This review ended" } : null,
		});
		badge.paint("live");
		expect(view.label.textContent).toBe("review closed");
		expect(view.chip.className).toBe("bf-live bf-tone--muted");
		expect(view.chip.title).toBe("This review ended");
		// A null return keeps the shared table's word.
		badge.paint("reconnecting");
		expect(view.label.textContent).toBe("reconnecting…");
		expect(view.chip.className).toBe("bf-live bf-tone--warn");
	});

	test("reveals the reload on dead unless the page says it is settled", () => {
		const { liveBind } = boot();
		const view = page();
		const badge = liveBind(view.doc, { chip: "live-state", reload: "reload-hint" });
		badge.paint("live");
		expect(view.reload.hidden).toBe(true);
		badge.paint("dead");
		expect(view.reload.hidden).toBe(false);

		const settledView = page();
		const settled = liveBind(settledView.doc, {
			chip: "live-state",
			reload: "reload-hint",
			settled: () => true,
			words: () => ({ tone: "muted", label: "review closed" }),
		});
		settled.paint("dead");
		expect(settledView.reload.hidden).toBe(true);

		// The dead rule still applies when a page overrides the word.
		const wordedView = page();
		const worded = liveBind(wordedView.doc, {
			chip: "live-state",
			reload: "reload-hint",
			words: () => ({ tone: "muted", label: "review closed" }),
		});
		worded.paint("dead");
		expect(wordedView.reload.hidden).toBe(false);
	});

	test("latches the stale reveal across every later paint", () => {
		const { liveBind } = boot();
		const view = page();
		const badge = liveBind(view.doc, { chip: "live-state", reload: "reload-hint" });
		badge.stale();
		expect(view.reload.hidden).toBe(false);
		badge.paint("live");
		badge.paint("connecting");
		expect(view.reload.hidden).toBe(false);
		badge.stale();
		expect(view.reload.hidden).toBe(false);
	});

	test("binds one click listener that reloads once, and binds nothing without a reload node", () => {
		const { liveBind, reloads } = boot();
		const view = page();
		const badge = liveBind(view.doc, { chip: "live-state", reload: "reload-hint" });
		expect(view.reload.clicks()).toBe(1);
		badge.paint("live");
		badge.stale();
		expect(view.reload.clicks()).toBe(1);
		view.reload.click();
		expect(reloads()).toBe(1);

		const bare = page({ chip: false, reload: false });
		const unbound = liveBind(bare.doc, { chip: "live-state", reload: "reload-hint" });
		expect(unbound.present()).toBe(false);
		expect(() => unbound.paint("dead")).not.toThrow();
		expect(() => unbound.stale()).not.toThrow();
	});

	test("reports the last state painted and whether the chip resolved", () => {
		const { liveBind } = boot();
		const view = page();
		const badge = liveBind(view.doc, { chip: "live-state", reload: "reload-hint" });
		expect(badge.present()).toBe(true);
		expect(badge.state()).toBe("connecting");
		badge.paint("reconnecting");
		expect(badge.state()).toBe("reconnecting");
		const missingChip = page({ chip: false });
		expect(liveBind(missingChip.doc, { chip: "live-state", reload: "reload-hint" }).present()).toBe(false);
	});
});
