/**
 * The four served scripts that are built from a fragment list, run in `bun`.
 *
 * `bundle.test.ts` holds the instrument's refusals on fragments written for the case; this holds
 * the pages. Each served script is run against an empty document — the page as a browser has it
 * before the server's markup arrives — so a body that reached a fragment and not the script is a
 * throw here rather than a `ReferenceError` on somebody's first paint. Dropping the fragment that
 * binds a name a page reads is the other half: the page's own list has to refuse in `bun`, which
 * is what makes the graph the guard rather than a description of one.
 *
 * The plan review is the one page that is an ES module rather than a bundle (#1301): it has no
 * fragment list to lose a body from, and nothing here could load it without a resolver, so its
 * guards live with its own script — the import block pin, the kit-name coverage, and a browser
 * suite that boots the served page.
 *
 * The scripts are the pages' own constants, not rebuilds: a case that rebuilt them would prove the
 * assembler agrees with itself.
 */

import { describe, expect, test } from "bun:test";
import { BOARD_CLIENT_JS, boardFragments } from "../../../extensions/board/view/client.ts";
import { FILE_CLIENT_JS, fileFragments } from "../../../extensions/codebase/view/review/file-client.ts";
import { REVIEW_CLIENT_JS, reviewFragments } from "../../../extensions/codebase/view/review/client.ts";
import { CLIENT_JS as BROWSE_CLIENT_JS, browseFragments } from "../../../extensions/codebase/view/browse/client.ts";
import { bundle, type Fragment } from "./bundle.ts";

/** One page: the script it serves, its fragment list, and the body whose loss it must refuse. */
interface Page {
	name: string;
	script: string;
	fragments: Fragment[];
	/** The fragment dropped to prove the page's needs bite, and the name it leaves bindingless. */
	missing: { fragment: string; need: string };
}

const PAGES: Page[] = [
	{ name: "board", script: BOARD_CLIENT_JS, fragments: boardFragments(), missing: { fragment: "runtime", need: "el" } },
	{
		name: "browse",
		script: BROWSE_CLIENT_JS,
		fragments: browseFragments(),
		missing: { fragment: "runtime", need: "el" },
	},
	{
		name: "review",
		script: REVIEW_CLIENT_JS,
		fragments: reviewFragments(),
		missing: { fragment: "runtime", need: "el" },
	},
	{
		name: "file view",
		script: FILE_CLIENT_JS,
		fragments: fileFragments(),
		missing: { fragment: "liveStream", need: "liveStream" },
	},
];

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

describe("each page's served script", () => {
	for (const page of PAGES) {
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
