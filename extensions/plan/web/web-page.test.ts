/** The review page's own contract: its tab, roles, island, print rules, and the fragments its bundle splices. */

import { describe, expect, test } from "bun:test";
import { WEB_HIDDEN_CSS, WEB_RESET_CSS } from "../../../lib/surface/web/reset.ts";
import { WEB_COMPONENTS_CSS } from "../../../lib/surface/web/components.ts";
import { WEB_SHELL_CSS } from "../../../lib/surface/web/shell.ts";
import { WEB_THEME_CSS } from "../../../lib/surface/web/tokens.ts";
import { argumentlessCalls, declaredFunctions, missingBundleBodies } from "../../../test/helpers/bundle.ts";
import { islandOf, reviewPage } from "../../../test/helpers/fixtures/plan-web.ts";
import { REVIEW_CLIENT_JS } from "./web-client.ts";
import { REVIEW_CSS } from "./web-page.ts";
import { kitNamesIn } from "../../../test/helpers/web-classes.ts";
describe("the review's tab", () => {
	test("names the plan in the document head, before a script runs", () => {
		// A tab is read in a browser's tab strip, so the title has to be in the document: a
		// script that sets it later is a tab named "Plan review" for as long as the page loads.
		// Lowercase, like the lockup that names the page under it, and the plan's title after
		// one separator: the three served pages read as one product in a strip of tabs.
		expect(reviewPage()).toContain("<title>plan review · Add rate limiting</title>");
		expect(reviewPage({ title: "Fix <the> parser" })).toContain("<title>plan review · Fix &lt;the&gt; parser</title>");
	});

	test("leaves the tab title to the head rather than a second copy in script", () => {
		// One sentence, one owner: the head renders it from the same `title` the header paints.
		expect(REVIEW_CLIENT_JS).not.toContain("document.title");
	});

	test("links the brand mark as the tab icon", () => {
		expect(reviewPage()).toContain('rel="icon"');
		expect(reviewPage()).toContain('href="data:image/svg+xml,');
	});
});

describe("review page roles", () => {
	test("gives the owner Share, the link list, and the matching dialog", () => {
		const html = reviewPage();
		expect(html).toContain('id="share"');
		expect(html).toContain('id="share-dialog"');
		expect(html).toContain('id="share-qr"');
		// One row per teammate: the list is filled on request, and New link adds one.
		expect(html).toContain('id="share-links"');
		expect(html).toContain('id="share-new"');
		expect(html).toContain('id="share-stop"');
		expect(html).not.toContain('id="name-dialog"');
	});

	test("gives a reviewer a name dialog and only the post action", () => {
		const html = reviewPage({ role: "reviewer", canApprove: false });
		expect(html).toContain('id="reviewer-name"');
		expect(html).toContain('id="name-dialog"');
		expect(html).toContain('id="post"');
		expect(html).toContain("Post comments");
		// Nothing that decides the review, closes it, or mints another link.
		expect(html).not.toContain('id="share"');
		expect(html).not.toContain('id="share-dialog"');
		expect(html).not.toContain('id="save"');
		expect(html).not.toContain('id="cancel"');
		expect(html).not.toContain('id="approve"');
		expect(html).not.toContain('id="approve-dialog"');
		expect(html).not.toContain("Back to Pi");
	});

	test("names the reviewer's write action as posting, not saving", () => {
		const reviewer = reviewPage({ role: "reviewer", canApprove: false });
		expect(reviewer).toContain("Post your comments to the plan");
		expect(reviewer).not.toContain("Save feedback and return to Pi");
		expect(reviewer).not.toContain("or the review");

		const owner = reviewPage();
		expect(owner).toContain("Save feedback and return to Pi");
		expect(owner).not.toContain('id="post"');
	});

	test("never puts a reviewer token in the page source", () => {
		// The share link is minted on request; the page only knows its own token.
		const html = reviewPage({ role: "reviewer", canApprove: false, token: "reviewer-token" });
		expect(html).toContain('id="review-data"');
		expect(html).not.toContain("share-link?token=");
	});
});

describe("review page", () => {
	test("ships each shared stylesheet block once", () => {
		// The kit cannot check this: it does not know which page concatenates it.
		for (const [name, block] of [
			["base", WEB_RESET_CSS],
			["theme", WEB_THEME_CSS],
			["layout", WEB_SHELL_CSS],
			["components", WEB_COMPONENTS_CSS],
		] as const) {
			expect(REVIEW_CSS.split(block).length - 1, `${name} block`).toBe(1);
		}
	});

	test("prints the whole plan, whichever view the reader had", () => {
		// The base layer hides a filtered block with !important, so the print rule has to
		// match it: without that, a printed Changed view is a partial plan, which is the one
		// thing the print block promises it is not.
		expect(WEB_HIDDEN_CSS).toBe("[hidden]{display:none!important}");
		expect(REVIEW_CSS).toContain(".bf-block[hidden]{display:block!important}");
		expect(REVIEW_CSS).toContain(".bf-comments[hidden]{display:flex!important}");
	});

	test("loads the first-party client as a module, the shared theme, and the review controls", () => {
		const html = reviewPage();
		// A module is deferred by definition and fetches the kit it imports, so the tag carries no
		// `defer` and no inline body: the page stays a shell until its own script runs.
		expect(html).toContain('<script type="module" src="/client.js"></script>');
		expect(html).not.toContain('<script src="/client.js"');
		expect(html).toContain('<script src="/theme.js">');
		expect(html).toContain('id="theme-toggle"');
		expect(html).toContain('id="keys-open"');
		expect(html).toContain('id="save"');
		expect(html).toContain('id="cancel"');
	});

	test("offers Approve & run only when the review may approve", () => {
		const approvable = reviewPage();
		expect(approvable).toContain('id="approve"');
		expect(approvable).toContain("Approve &amp; run");

		const commentOnly = reviewPage({ canApprove: false });
		expect(commentOnly).not.toContain('id="approve"');
		expect(commentOnly).toContain('id="save"');
	});

	test("frames the plan with a section outline and the document body", () => {
		const html = reviewPage();
		expect(html).toContain('id="outline-list"');
		expect(html).toContain('id="plan"');
		expect(html).toContain('href="#plan"');
		expect(html).toContain("bf-review");
	});

	test("drops the outline column when the plan has no headings", () => {
		const html = reviewPage({ outline: [] });
		expect(html).toContain("bf-app__body--single");
		expect(html).not.toContain('id="outline-list"');
	});

	test("carries the review data in one JSON island", () => {
		const data = islandOf(reviewPage({ code: { "2": ['<span class="tok-keyword">const</span>'] } }));

		expect(data.title).toBe("Add rate limiting");
		expect(data.token).toBe("secret-token");
		expect(data.steps).toEqual({ done: 0, total: 0 });
		expect(data.outline[0]).toEqual({ id: "s-0", line: 0, level: 1, text: "Add rate limiting" });
		expect(data.code["2"]?.[0]).toContain("tok-keyword");
		expect(data.limits).toEqual({ comments: 200, comment: 2000, quote: 500 });
	});

	test("escapes a plan line that would close the island", () => {
		const html = reviewPage({
			blocks: [{ start: 0, end: 0, kind: "paragraph", lines: ["</script><script>alert(1)</script>"] }],
		});
		expect(html).not.toContain("</script><script>alert(1)");
		expect(html).toContain("\\u003c/script>");
	});

	test("confirms approval instead of running it from one click", () => {
		const html = reviewPage();
		expect(html).toContain('id="approve-dialog" hidden');
		expect(html).toContain("Approve and run the plan?");
		expect(html).toContain('id="approve-cancel"');
		expect(html).toContain('id="approve-confirm"');
		expect(reviewPage({ canApprove: false })).not.toContain('id="approve-dialog"');
	});

	test("keeps plan text out of the markup outside the island", () => {
		const html = reviewPage({ blocks: [{ start: 0, end: 0, kind: "paragraph", lines: ["UNIQUE_PLAN_TEXT"] }] });
		const markup = html.slice(0, html.indexOf('<script type="application/json"'));
		expect(markup).not.toContain("UNIQUE_PLAN_TEXT");
	});

	test("shows the review facts, the shell's rule, and the keyboard sheet", () => {
		const html = reviewPage();
		expect(html).toContain('id="review-facts"');
		expect(html).toContain('id="step-fact"');
		expect(html).toContain('id="step-count"');
		// The coloured scroll rule is gone: the shell splits its two rows with a plain line.
		expect(html).toContain('<div class="bf-app__rule"></div>');
		expect(html).toContain('id="keys-dialog"');
		expect(html).toContain("Approve and run the plan");
	});

	test("offers the three views, with Changed off when there is nothing to compare", () => {
		const html = reviewPage({ blockMarks: true });
		expect(html).toContain('data-view="all"');
		expect(html).toContain('data-view="changed"');
		expect(html).toContain('data-view="comments"');
		// The client disables Changed from the island, so the flag has to be in it.
		expect(html).toContain('"blockMarks":true');
	});

	test("omits the approve hint and shortcut on a comment-only review", () => {
		const html = reviewPage({ canApprove: false });
		expect(html).not.toContain("to approve");
		expect(html).not.toContain("Approve and run the plan");
		expect(html).toContain("for all shortcuts");
	});
});

describe("the page's chrome", () => {
	test("wears the kit's toolbar, control bar, and footer", () => {
		// One shape for every served page (lib/web): the toolbar says what the page is and how
		// it is doing, the bar holds the page's own actions, and the footer says where the
		// content came from — so a reader who has used /board already knows this page.
		const html = reviewPage();
		expect(html).toContain('<div class="bf-app__id review-bar">');
		expect(html).toContain(
			'<span class="bf-context bf-context--subject" id="plan-title" title="~/.pi/agent/plans/repo-key/add-rate-limiting.md"><bdi>Add rate limiting</bdi></span>',
		);
		expect(html).toContain('<div class="bf-app__facts">');
		expect(html).toContain('<span class="bf-live bf-tone--accent" id="review-state"');
		expect(html).toContain('<span class="bf-live__text">connecting…</span>');
		expect(html).toContain('id="reload-hint"');
		expect(html).toContain('<div class="bf-app__chrome">');
		expect(html).toContain('<div class="bf-app__ctl">');
		expect(html).toContain('<footer class="bf-app__foot">');
		expect(html).toContain("plan ~/.pi/agent/plans/repo-key/add-rate-limiting.md");
		// The header line is painted, never announced: a reader looks here for the state, and the
		// sentence a screen reader hears is its own quiet node, as browse's copy status is.
		expect(html).toContain('<span class="bf-status" id="status"></span>');
		expect(html).toContain('<p class="sr-only" id="review-announce" role="status" aria-live="polite"></p>');
	});

	test("keeps the control bar inside the header, as the kit's second row", () => {
		// The kit's head is two rows split by the rule and closed by one hairline
		// (lib/surface/web/README.md). The bar used to hang under the head, where nothing closed it: the
		// reader saw a floating strip of buttons between two rules that did not belong to it.
		const html = reviewPage();
		const head = /<header class="bf-app__head">[\s\S]*?<\/header>/.exec(html)?.[0] ?? "";
		expect(head).toContain('<div class="bf-app__rule"></div><div class="bf-app__ctl">');
		expect(html).not.toMatch(/<\/header>\s*<div class="bf-app__ctl/);
	});

	test("wears the kit's document instead of a second one", () => {
		// One document vocabulary (lib/web): a plan and a file rendered as Markdown read at the same
		// size, with the same rules for a heading, a paragraph, a fence and a table. A page rule for
		// one of those is the second vocabulary this case exists to prevent.
		expect(reviewPage()).toContain('<main class="bf-app__main bf-review bf-md" id="plan"');
		for (const rule of [
			".bf-block h1{",
			".bf-block h2{",
			".bf-block h3{",
			".bf-block p{",
			".bf-block blockquote{",
			".bf-block hr{",
			".bf-block code{",
		]) {
			expect(REVIEW_CSS, rule).not.toContain(rule);
		}
		// What the page keeps is its box: the measure belongs to the blocks, the scroll to the shell.
		expect(REVIEW_CSS).toContain(".bf-review.bf-md{max-width:none;overflow-x:hidden;overflow-y:auto}");
	});

	test("drops the page's own layout rules instead of re-declaring the kit's", () => {
		const own = [".review-heading{", ".review-title{", ".review-state{", ".review-status{", ".review-controls{"];
		for (const rule of own) expect(REVIEW_CSS, rule).not.toContain(rule);
		// The outline collapses with the shell's rules at the review's width; its disclosure names it.
		expect(REVIEW_CSS).toContain("@media (max-width:1180px){");
		expect(REVIEW_CSS).not.toContain(".bf-app__sidebar{position:static");
		expect(REVIEW_CSS).toContain(".review-nav__title{display:none}");
		// A title is read from its head, unlike the paths the kit cuts; one page rule says so.
		expect(REVIEW_CSS).toContain(".review-bar .bf-context--subject{direction:ltr;text-align:left}");
	});

	test("wears the kit's inline button and quiet control instead of sizing its own", () => {
		for (const rule of [
			".review-share__actions .bf-btn{",
			".bf-comment__actions .bf-btn{",
			".review-identity .bf-btn{",
		]) {
			expect(REVIEW_CSS, rule).not.toContain(rule);
		}
		// What is the page's own: the name a reviewer signs with is smaller than a control, and
		// a bound link must not fade the name it holds.
		expect(REVIEW_CSS).toContain(".review-identity .bf-btn--ghost{font-size:var(--fs-xs);color:var(--muted)}");
		expect(REVIEW_CSS).toContain(".review-identity .bf-btn--ghost:disabled{opacity:1;color:var(--text)}");
		expect(reviewPage({ role: "reviewer" })).toContain('class="bf-btn bf-btn--ghost" id="reviewer-name"');
		// The row actions are the small button, and the composer's own row is not: it is a
		// dialog-sized action, not one inside a line of text.
		expect(REVIEW_CLIENT_JS).toContain('"bf-btn bf-btn--sm"');
	});

	test("draws the view switch as the kit's tabs, with the current view marked", () => {
		// The kit renamed the segmented control to tabs; a page that kept the old class drew three bare
		// buttons with no current mark, which is a dead class and not a style choice.
		const html = reviewPage();
		expect(html).toContain('aria-labelledby="review-view-label" id="review-view"');
		expect(html).toContain(
			'<button type="button" class="bf-tabs__item" data-view="all" aria-pressed="true">All</button>',
		);
		expect(html).not.toContain("bf-segmented");
	});
});

describe("the panel each role is owed", () => {
	test("gives the owner the step meter, the finish block, and no name control", () => {
		const html = reviewPage();
		expect(html).toContain('id="step-fact"');
		expect(html).toContain("Plan steps");
		expect(html).toContain("<strong>Approve &amp; run</strong>");
		expect(html).toContain("<strong>Save feedback</strong>");
		expect(html).not.toContain('id="reviewer-name"');
	});

	test("names only Save when this review cannot approve", () => {
		const html = reviewPage({ canApprove: false });
		expect(html).toContain("<strong>Save feedback</strong>");
		expect(html).not.toContain("<strong>Approve &amp; run</strong>");
	});

	test("gives a reviewer their name and the comment count, and no approval facts", () => {
		const html = reviewPage({ role: "reviewer", canApprove: false });
		expect(html).toContain('<div class="review-identity">');
		expect(html).toContain('id="reviewer-name"');
		expect(html).toContain("<strong>Post comments</strong>");
		expect(html).toContain('id="comment-total"');
		// The plan's step progress is what approval seeds, so it is the owner's fact alone.
		expect(html).not.toContain('id="step-fact"');
		expect(html).not.toContain("<span>Plan steps</span>");
	});
});

describe("the client bundle", () => {
	/** The fragments this page assembles from: every `web-*.ts` beside the suite. */
	const fragments = (): string[] => declaredFunctions(import.meta.dir, /^web-.*\.ts$/);

	test("carries every fragment function the bundle calls", () => {
		// `applyView`, `surfaceOf`, and `keyRows` were exactly this: called by the shipped
		// script, documented, and absent from it — a ReferenceError on the page's first
		// render and on every content key, with the whole suite green.
		expect(missingBundleBodies(REVIEW_CLIENT_JS, fragments())).toEqual([]);
	});

	test("the scan reports a name the bundle calls and does not define", () => {
		// The helper's own contract, pinned where it is used: `test/helpers/` has no suite
		// of its own, and a scan that silently reported nothing would pass every page.
		const bundle = "function drawn() { return 1; }\n	drawn();\n	missing();";
		expect(missingBundleBodies(bundle, ["drawn", "missing", "unused"])).toEqual(["missing"]);
	});

	test("passes every bundle helper the arguments it declares", () => {
		// `renderFacts()` was called beside `function renderFacts(steps, comments, counters,
		// entries)`: the refetch threw, a trailing `.catch` ate it, and the plan-changed
		// banner never appeared. The declaration reaches the bundle only as source, so this
		// scan is the one checker that sees both halves of the call.
		expect(argumentlessCalls(REVIEW_CLIENT_JS, fragments())).toEqual([]);
	});

	test("the scan reports a call that drops the arguments its helper declares", () => {
		// A bare `renderFacts()` is the failure; `deps.renderFacts()` is another declaration
		// with a type of its own, and a helper that takes nothing is called as it declares.
		const bundle = [
			"function renderFacts(steps, comments) { return steps.total + comments.length; }",
			"function closeComposer() { return 1; }",
			"renderFacts();",
			"closeComposer();",
			"deps.renderFacts();",
		].join("\n");
		expect(argumentlessCalls(bundle, ["renderFacts", "closeComposer", "unused"])).toEqual(["renderFacts"]);
	});
});

describe("the page's own design rules", () => {
	/** The page's own rules: everything after the last kit block, which is where its sheet starts. */
	const own = () => REVIEW_CSS.split(WEB_COMPONENTS_CSS)[1] ?? "";

	test("leaves the kit's face and case alone, and keeps mono for a URL and code", () => {
		// The page wears the kit's language: a label is the UI's, and mono survives only where the text
		// is something a reader copies or reads character by character.
		expect(own()).not.toContain("text-transform");
		for (const rule of own()
			.split("\n")
			.filter((line) => line.includes("var(--font-mono)"))) {
			expect(rule, rule).toMatch(/^\.(review-share__url)\{/);
		}
	});

	test("writes no class the kit and the page do not both answer for", () => {
		// A renamed kit class is silent: the markup keeps a word no rule knows and the control loses its
		// shape. Every `bf-*` word the page emits is looked up in the sheet the page ships.
		const emitted = new Set(kitNamesIn(reviewPage()));
		// Two classes have no rule by design: the theme toggle, which the kit's script binds (its glyph
		// is what the sheet styles), and the outline's details, which the client opens and closes.
		const hooks = new Set(["bf-theme-toggle", "review-outline"]);
		for (const name of emitted) {
			if (hooks.has(name)) continue;
			if (!name.startsWith("bf-") && !name.startsWith("review-")) continue;
			expect(REVIEW_CSS, name).toContain(`.${name}`);
		}
	});

	test("names only tokens that exist, for its radius and its elevation", () => {
		// An undefined custom property is silent: `var(--radius-pill)` drew a square for as long as the
		// kit never defined it, so the page's variables are checked against the kit's and its own.
		const defined = new Set(
			[...`${WEB_THEME_CSS}${WEB_COMPONENTS_CSS}${own()}`.matchAll(/--[a-z0-9-]+:/g)].map((hit) => hit[0].slice(0, -1)),
		);
		for (const used of own().matchAll(/var\((--[a-z0-9-]+)\)/g)) {
			expect(defined.has(used[1] as string), used[1] as string).toBe(true);
		}
		for (const shadow of own().matchAll(/box-shadow:([^;}]+)/g)) {
			// A print rule clears the mark it drew on screen; everything else is a kit token.
			if ((shadow[1] as string).startsWith("inset ") || shadow[1] === "none") continue;
			expect(shadow[1], shadow[1]).toMatch(/^var\(--shadow-[12]\)$/);
		}
	});
});
