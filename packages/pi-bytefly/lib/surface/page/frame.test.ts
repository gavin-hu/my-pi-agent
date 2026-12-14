/**
 * The one body a served page is: four slots, the shell's anatomy, and the page's own tail.
 *
 * A page supplies the document head, the head's rows, the rail and the pane, and whatever must follow
 * the footer; this suite holds the envelope they land in — the order, the ids the skip link and the
 * clients read, and the one branch the frame owns (a page with no rail).
 */

import { describe, expect, test } from "bun:test";
import { raw } from "../../base/html.ts";
import { pageSource } from "../../base/text.ts";
import { WIDTH_WARNING_TEXT } from "./atoms.ts";
import { pageFrame, type PageFrameOptions, type PageFrameRail } from "./frame.ts";
import { SIDE_FOLD_JS, syncSide } from "./side.ts";

/** The smallest frame a page can hand over: no rail, one document. */
function frame(overrides: Partial<PageFrameOptions> = {}): string {
	return String(
		pageFrame({
			doc: { title: "review · repo", css: raw(""), base: "/review", heading: raw('<h1 class="sr-only">review</h1>') },
			head: { product: "review", subject: { label: "repo", title: "/tmp/repo" }, facts: raw("") },
			body: { pane: { mainId: "rv-main", label: "diff", body: raw("DOC") } },
			tail: { footer: { facts: "review" }, after: raw("<script>TAIL</script>") },
			...overrides,
		}),
	);
}

describe("the frame", () => {
	test("says the window is too narrow, above everything the page draws", () => {
		const page = frame();
		expect(page).toContain(`<div class="bf-app__width-warning" role="status">${WIDTH_WARNING_TEXT}</div>`);
		// Once, because a second copy would be a page disagreeing with the shell about its own width.
		expect(page.split('class="bf-app__width-warning"').length - 1).toBe(1);
		// Before the skip link, so a reader's first stop is the page's own control and not the notice.
		expect(page.indexOf('class="bf-app__width-warning"')).toBeLessThan(page.indexOf('class="skip"'));
	});

	test("leaves the narrow-width sentence out when the page owns its narrow layout", () => {
		// The review draws a band at 1180, a notes row at 860 and a More menu at 640: the shell's
		// sentence names a width the page does not need, and costs a phone a row of its header.
		const page = frame({ widthWarning: false });
		expect(page).not.toContain("bf-app__width-warning");
		expect(page).toContain('class="skip"');
	});

	test("writes the document in order, from the skip link to the page's own tail", () => {
		const page = frame();
		const order = [
			'<html lang="en" data-base="/review">',
			'<a class="skip" href="#rv-main">Skip to diff</a>',
			'<h1 class="sr-only">review</h1>',
			'<header class="bf-app__head">',
			'<div class="bf-app__body bf-app__body--single">',
			'<main class="bf-app__main bf-pane" id="rv-main"',
			'<footer class="bf-app__foot">',
			"<script>TAIL</script>",
			"</body>",
		];
		let at = -1;
		for (const piece of order) {
			const found = page.indexOf(piece);
			expect(found, `${piece} is missing or out of order`).toBeGreaterThan(at);
			at = found;
		}
	});

	test("gives a page with no rail one column, and a page with a rail the two", () => {
		expect(frame()).toContain('<div class="bf-app__body bf-app__body--single">');
		const railed = frame({
			body: {
				rail: { label: "Changed files", summary: raw("Files"), list: raw("ROWS") },
				pane: { mainId: "rv-main", label: "diff", body: raw("DOC") },
			},
		});
		expect(railed).toContain('<div class="bf-app__body">');
		expect(railed).not.toContain("--single");
	});

	test("draws the rail's three parts in order, and only the ones a page passes", () => {
		const railed = (rail: { head?: string; foot?: string }): string =>
			frame({
				body: {
					rail: {
						label: "Changed files",
						summary: raw("Files"),
						list: raw("ROWS"),
						...(rail.head === undefined ? {} : { head: raw(rail.head) }),
						...(rail.foot === undefined ? {} : { foot: raw(rail.foot) }),
					},
					pane: { mainId: "rv-main", label: "diff", body: raw("DOC") },
				},
			});
		const bare = railed({});
		expect(bare).toContain('<details class="bf-app__sidebar" open>');
		expect(bare).toContain('<summary class="bf-panel__summary">Files</summary>');
		expect(bare).toContain('<aside class="bf-panel bf-rail" aria-label="Changed files">');
		expect(bare).not.toContain("bf-rail__head");
		expect(bare).not.toContain("bf-rail__foot");

		const full = railed({ head: "FILTERS", foot: "OUTLINE" });
		expect(full.indexOf("FILTERS")).toBeLessThan(full.indexOf("ROWS"));
		expect(full.indexOf("ROWS")).toBeLessThan(full.indexOf("OUTLINE"));
	});

	test("puts the pane's head above its column, and the page's ids on the boxes a client reads", () => {
		const page = frame({
			body: {
				rail: { label: "Files", summary: raw("Files"), list: raw("ROWS") },
				pane: {
					mainId: "main",
					label: "content",
					mainClass: "browse-page",
					head: raw("CRUMBS"),
					contentId: "browse-body",
					body: raw("DOC"),
				},
			},
		});
		expect(page).toContain('<main class="bf-app__main bf-pane browse-page" id="main"');
		expect(page.indexOf("CRUMBS")).toBeLessThan(page.indexOf('id="browse-body"'));
		expect(page).toContain('<div class="bf-pane__content bf-pane__column" id="browse-body">DOC</div>');
	});

	test("escapes what a page names, and leaves the page's own markup alone", () => {
		const page = frame({
			doc: {
				title: 'plan "x"',
				css: raw(""),
				base: "",
				heading: raw('<h1 class="sr-only">plan &amp; code</h1>'),
			},
			body: { pane: { mainId: "plan", label: "a & <b>", body: raw("<em>kept</em>") } },
		});
		expect(page).toContain("<title>plan &quot;x&quot;</title>");
		expect(page).toContain("Skip to a &amp; &lt;b&gt;");
		expect(page).toContain("<em>kept</em>");
		expect(page).not.toContain('data-base=""');
	});

	/**
	 * The rail's options are the ones its markup reads, and nothing more.
	 *
	 * `maxWidth` and `own` were declared and documented and read by nobody, so a page that passed one
	 * believed the frame folded its rail — while the fold is the page's own sheet's
	 * (`collapsedShell`), and no page can hand the frame a rule. The type has dropped both, and tsc is
	 * what proves a caller cannot pass them; this holds the drawing side, so the next page to reach
	 * for a field the frame ignores gets a type error rather than a quiet no-op.
	 */
	test("draws a rail from the fields it reads, whatever else it is handed", () => {
		const pane = { mainId: "rv-main", label: "diff", body: raw("DOC") };
		const rail = { label: "Changed files", summary: raw("Files"), list: raw("ROWS") };
		const extra = { ...rail, maxWidth: 900, own: ".rv-rail{display:none}" } as unknown as PageFrameRail;
		expect(frame({ body: { rail: extra, pane } })).toBe(frame({ body: { rail, pane } }));
	});
});

describe("the rail's fold", () => {
	test("ships the shared body as the kit's spliced source", () => {
		expect(SIDE_FOLD_JS).toBe(pageSource(syncSide));
		expect(SIDE_FOLD_JS).toContain("function syncSide(");
	});

	test("folds the panel from the query at once and follows every change", () => {
		const listeners: Array<() => void> = [];
		const media = {
			matches: true,
			addEventListener: (type: string, run: () => void) => {
				if (type === "change") listeners.push(run);
			},
		};
		const panel = { open: true };
		syncSide(panel, media);
		expect(panel.open).toBe(false);
		media.matches = false;
		for (const run of listeners) run();
		expect(panel.open).toBe(true);
	});

	test("is a no-op without a panel or query, and follows a legacy listener", () => {
		expect(() => syncSide(null, { matches: true })).not.toThrow();
		expect(() => syncSide({ open: true }, undefined)).not.toThrow();
		const listeners: Array<() => void> = [];
		const panel = { open: true };
		const media = { matches: true, addListener: (run: () => void) => listeners.push(run) };
		syncSide(panel, media);
		expect(panel.open).toBe(false);
		media.matches = false;
		for (const run of listeners) run();
		expect(panel.open).toBe(true);
	});
});

describe("the notes column", () => {
	const withNotes = (aside: { id: string; label: string; head?: boolean; foot?: boolean }): string =>
		frame({
			body: {
				rail: { label: "Sections", summary: raw("Sections"), list: raw("ROWS") },
				aside: {
					id: aside.id,
					label: aside.label,
					...(aside.head === true ? { head: raw("HEAD") } : {}),
					list: raw("CARDS"),
					...(aside.foot === true ? { foot: raw("DETACHED") } : {}),
				},
				pane: { mainId: "rv-main", label: "plan", body: raw("DOC") },
			},
		});

	test("is a third region of the body, after the pane and before the footer", () => {
		const page = withNotes({ id: "review-notes", label: "Notes" });
		expect(page).toContain('<div class="bf-app__body bf-app__body--notes">');
		expect(page).toContain('<aside class="bf-app__aside" id="review-notes" aria-label="Notes">');
		expect(page.indexOf("bf-app__aside")).toBeGreaterThan(page.indexOf('<main class="bf-app__main bf-pane"'));
		expect(page.indexOf("bf-app__aside")).toBeLessThan(page.indexOf('<footer class="bf-app__foot">'));
	});

	test("draws its head, list and foot in that order, and only what a page passes", () => {
		const page = withNotes({ id: "review-notes", label: "Notes", head: true, foot: true });
		const head = page.indexOf('class="bf-aside__head"');
		const list = page.indexOf('class="bf-aside__list"');
		const foot = page.indexOf('class="bf-aside__foot"');
		expect(head).toBeGreaterThan(-1);
		expect(head).toBeLessThan(list);
		expect(list).toBeLessThan(foot);
		const bare = withNotes({ id: "review-notes", label: "Notes" });
		expect(bare).not.toContain("bf-aside__head");
		expect(bare).not.toContain("bf-aside__foot");
	});

	test("leaves a page without one exactly as it was", () => {
		const railed = frame({
			body: {
				rail: { label: "Changed files", summary: raw("Files"), list: raw("ROWS") },
				pane: { mainId: "rv-main", label: "diff", body: raw("DOC") },
			},
		});
		expect(railed).not.toContain("bf-app__aside");
		expect(railed).not.toContain("--notes");
	});
});
