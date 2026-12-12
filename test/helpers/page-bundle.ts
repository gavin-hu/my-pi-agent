/**
 * One served script, run in `bun` against a document that holds none of its elements.
 *
 * The three pages that are bundles are owned by two packs now — the board by `pi-bytefly-team`, browse
 * and review by `pi-bytefly-code` — and neither may depend on the other, so the instrument lives here
 * and each pack holds the rows for its own pages. A body that reached a fragment and not the script is
 * a throw in this harness rather than a `ReferenceError` on somebody's first paint.
 *
 * The plan review is the one page that is an ES module rather than a bundle (#1301): it has no fragment
 * list to lose a body from, and nothing here could load it without a resolver, so its guards live with
 * its own script.
 */

import { describe, expect, test } from "bun:test";
import { bundle, type Fragment } from "@gavin-hu/pi-bytefly/lib/surface/page/bundle.ts";

/** One page: the script it serves, its fragment list, and the body whose loss it must refuse. */
export interface Page {
	name: string;
	script: string;
	fragments: Fragment[];
	/** The fragment dropped to prove the page's needs bite, and the name it leaves bindingless. */
	missing: { fragment: string; need: string };
}

/** An element nothing has been asked of yet, for the builders a page declares but never runs. */
function emptyElement(): object {
	return {
		style: {},
		textContent: "",
		hidden: false,
		classList: { add: () => undefined, remove: () => undefined, toggle: () => undefined },
		appendChild: () => undefined,
		removeChild: () => undefined,
		setAttribute: () => undefined,
		getAttribute: () => null,
		addEventListener: () => undefined,
		querySelector: () => null,
		querySelectorAll: () => [],
	};
}

/** A document with none of the page's elements: every lookup is a `null`, as the markup has not arrived. */
function emptyDocument(): object {
	return {
		readyState: "loading",
		title: "",
		documentElement: { getAttribute: () => null, setAttribute: () => undefined },
		body: emptyElement(),
		getElementById: () => null,
		querySelector: () => null,
		querySelectorAll: () => [],
		createElement: emptyElement,
		createTextNode: () => ({}),
		addEventListener: () => undefined,
	};
}

/** A window with no stream, no storage and no media query: the page's own bodies are all it has. */
function emptyWindow(document: object): Record<string, unknown> {
	const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
	return {
		document,
		location: { hash: "", href: "http://page/", search: "", assign: () => undefined, reload: () => undefined },
		history: { replaceState: () => undefined, pushState: () => undefined },
		localStorage: storage,
		sessionStorage: storage,
		matchMedia: () => ({ matches: false, addEventListener: () => undefined, addListener: () => undefined }),
		addEventListener: () => undefined,
		setTimeout: () => 0,
		clearTimeout: () => undefined,
		requestAnimationFrame: () => 0,
		getSelection: () => null,
	};
}

/** Run one page's script as a browser would load it, against a document that holds nothing yet. */
function load(page: Page): void {
	const document = emptyDocument();
	const window = emptyWindow(document);
	// The two globals a page reads by name, and the four it reaches through `window`: the script is
	// a page's own, so a parameter named `globalThis` is the page's `window` and not this one.
	const evaluate = new Function(
		"window",
		"document",
		"location",
		"localStorage",
		"sessionStorage",
		"fetch",
		"navigator",
		"globalThis",
		page.script,
	);
	evaluate(
		window,
		document,
		window.location,
		window.localStorage,
		window.sessionStorage,
		() => Promise.reject(new Error("no server")),
		{},
		window,
	);
}

/** The cases one pack's pages share, run over its own rows. */
export function servePages(pages: readonly Page[]): void {
	describe("each page's served script", () => {
		for (const page of pages) {
			test(`${page.name} loads against a document that has none of its elements`, () => {
				// The failure this replaces: a body the page calls but no fragment spliced, which parses,
				// passes every scan, and throws the moment the browser runs it.
				expect(() => load(page), `${page.name} threw on load`).not.toThrow();
			});

			test(`${page.name} declares every name its fragments bind and every name they read`, () => {
				// Both halves, because a page reads a name it does not bind in its own fragment: the
				// renderer calls `el` and the dialog calls `renderInline`, and neither declares them.
				const named = page.fragments.flatMap((fragment) => [...fragment.provides, ...(fragment.needs ?? [])]);
				const missing = [...new Set(named)].filter(
					(name) => !new RegExp(`(?:function|var|const|let) ${name}\\b`).test(page.script),
				);
				expect(missing, "a fragment names a body the served script does not carry").toEqual([]);
				expect(page.script).not.toMatch(/__(?!PROTO__)[A-Z][A-Z0-9_]*__/);
			});

			test(`${page.name} refuses to build without the fragment that binds what it reads`, () => {
				const kept = page.fragments.filter((fragment) => fragment.name !== page.missing.fragment);
				expect(kept.length).toBe(page.fragments.length - 1);
				expect(() => bundle(kept)).toThrow(`needs \`${page.missing.need}\``);
			});
		}
	});
}
