/**
 * The one frame: what a view supplies, and what the page owes regardless of which view drew it.
 *
 * The cases hold the properties that made two frames drift apart — one `h1`, one switch, one footer
 * id, one keys sheet — and the two shapes a view may take: with a rail and without one.
 */

import { describe, expect, test } from "bun:test";
import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { renderPage, type PageView } from "./page.ts";
import { REVIEW } from "./views.ts";

/** The smallest view the frame will draw: a heading, a subject, and a pane. */
function viewOf(id: "browse" | "review", over: Partial<PageView<string>> = {}): PageView<string> {
	return {
		id,
		heading: (input) => raw(`<h1 class="sr-only">${input}</h1>`),
		subject: (input) => ({ label: input, title: input }),
		facts: () => raw('<span class="fact">main</span>'),
		controls: () => raw(""),
		pane: () => ({ mainId: "main", label: "content", body: raw("<p>body</p>") }),
		footer: () => raw("served from /repo"),
		...over,
	};
}

const frame = { title: "codebase", base: "/code", keys: [] as const };

describe("the page's one frame", () => {
	test("draws one page, one h1, and the view's own subject", () => {
		const html = String(renderPage(viewOf("browse"), "aurora", frame));
		expect(html.match(/<body class="bf-app">/g)?.length).toBe(1);
		expect(html.match(/<h1/g)?.length).toBe(1);
		expect(html).toContain("aurora");
		expect(html).toContain('<link rel="stylesheet" href="/code/app.css">');
		expect(html).not.toContain("<style>");
	});

	test("draws the switch for both views, with the current one marked", () => {
		const browse = String(renderPage(viewOf("browse"), "aurora", frame));
		expect(browse).toContain('id="cb-view"');
		// Each view's own door, never the page's root: `/code` re-applies the view a reader last chose,
		// so a Browse button pointed at it could be undone by the page it landed on.
		expect(browse).toContain('href="/code/browse"');
		expect(browse).toContain('href="/code/review"');
		// One current: the drawing the reader is in.
		expect(browse.match(/aria-current="page"/g)?.length).toBe(1);
		const review = String(renderPage(viewOf("review"), "probe", frame));
		expect(review).toContain('aria-current="page"');
	});

	test("lets a view point its own end of the switch at the page it is drawing", () => {
		// A view that is a place in itself hands the address of that place, so leaving for the other
		// drawing and coming back lands where the reader was; the other end stays the table's door.
		const html = String(
			renderPage(viewOf("review"), "probe", {
				...frame,
				switchTo: { review: "/code/review/new?scope=staged&file=a.ts" },
			}),
		);
		expect(html).toContain('href="/code/review/new?scope=staged&amp;file=a.ts"');
		expect(html).toContain('href="/code/browse"');
	});

	test("prints the change count on the review's end, and nothing when nothing changed", () => {
		const counted = String(renderPage(viewOf("browse"), "aurora", { ...frame, changed: 5 }));
		expect(counted).toContain('<span class="bf-tabs__count">5</span>');
		const quiet = String(renderPage(viewOf("browse"), "aurora", { ...frame, changed: 0 }));
		expect(quiet).not.toContain("bf-tabs__count");
	});

	test("gives the footer the id a client reads, and draws the keys sheet", () => {
		const html = String(
			renderPage(viewOf("browse"), "aurora", {
				...frame,
				keys: [{ keys: ["b"], label: "Browse: the tree" }],
			}),
		);
		expect(html).toContain('id="cb-facts"');
		expect(html).toContain('id="keys-dialog"');
		expect(html).toContain("Browse: the tree");
	});

	test("draws the rail when a view has one, and no band when it does not", () => {
		const withRail = String(
			renderPage(
				viewOf("browse", {
					rail: () => ({
						label: "Files",
						summary: raw("Files"),
						head: raw("<span>filter</span>"),
						list: raw("<nav>rows</nav>"),
					}),
				}),
				"aurora",
				frame,
			),
		);
		expect(withRail).toContain("bf-rail__head");
		expect(withRail).toContain("<nav>rows</nav>");
		expect(withRail).toContain('<div class="bf-app__body">');

		const withoutRail = String(renderPage(viewOf("review"), "probe", frame));
		expect(withoutRail).not.toContain("bf-rail__head");
		expect(withoutRail).toContain("bf-app__body--single");
	});

	test("draws no width warning: both drawings fold and stack long before that sentence is true", () => {
		// The shell's sentence names 860px, and the page has already become a band above it — a reader on a
		// phone was told the page needs a desk it does not need (#1640).
		expect(String(renderPage(viewOf("browse"), "aurora", frame))).not.toContain("bf-app__width-warning");
		expect(String(renderPage(viewOf("review"), "probe", frame))).not.toContain("bf-app__width-warning");
	});

	test("puts the view's own actions after the switch, so the way between drawings never moves", () => {
		const html = String(
			renderPage(viewOf("review", { controls: () => raw('<button id="rv-send">send</button>') }), "probe", frame),
		);
		expect(html.indexOf('id="cb-view"')).toBeLessThan(html.indexOf('id="rv-send"'));
	});

	test("names the product once, from the table, so a page cannot call itself something else", () => {
		const browse = String(renderPage(viewOf("browse"), "aurora", frame));
		const review = String(renderPage(viewOf("review"), "probe", frame));
		for (const html of [browse, review]) {
			// The identity row says the page, not the drawing: both are the codebase page,
			// named in the lowercase the kit's product names and tab titles share.
			expect(html).toContain(">codebase<");
		}
		expect(REVIEW.path).toBe("review");
	});
});
