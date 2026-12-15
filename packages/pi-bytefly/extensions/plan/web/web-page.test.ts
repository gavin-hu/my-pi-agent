/** The review page's own contract: its tab, roles, island, print rules, and the fragments its bundle splices. */

import { describe, expect, test } from "bun:test";
import { WEB_HIDDEN_CSS, WEB_RESET_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/reset.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { WEB_SHELL_CSS, NOTES_DRAWER_MAX } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { WEB_THEME_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { argumentlessCalls, declaredFunctions, missingBundleBodies } from "../../../../../test/helpers/bundle.ts";
import { islandOf, reviewPage } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { REVIEW_CLIENT_JS } from "./web-client.ts";
import { REVIEW_CSS, PLAN_COLLAPSE_MAX } from "./web-page.ts";
import { approvalFacts } from "../review/approval.ts";
import { kitNamesIn } from "../../../../../test/helpers/web-classes.ts";
describe("the review's tab", () => {
	test("names the plan in the document head, before a script runs", () => {
		// A tab is read in a browser's tab strip, so the title has to be in the document: a
		// script that sets it later is a tab named "Plan review" for as long as the page loads.
		// Lowercase, like the lockup that names the page under it, and the plan's title after
		// one separator: the three served pages read as one product in a strip of tabs.
		expect(reviewPage()).toContain("<title>plan · Add rate limiting</title>");
		expect(reviewPage({ title: "Fix <the> parser" })).toContain("<title>plan · Fix &lt;the&gt; parser</title>");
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
		expect(html).toContain('<script type="module" src="/client.js"></script>');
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
		expect(html).toContain('href="#plan-main"');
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
		expect(data.limits).toEqual({ notes: 200, note: 2000, quote: 500 });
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

	test("quotes the consequences the screen quotes, from the one function that words them", () => {
		// The terminal's `y/N` and this dialog are one decision: the words are `approvalFacts`', and the
		// page draws them rather than restating them, so the two cannot name different prices.
		const facts = approvalFacts({ steps: 2, setsGoal: true });
		const html = reviewPage({ approval: { steps: 2, setsGoal: true }, notes: [] });

		expect(html).toContain(facts);
		expect(facts).toBe("plan mode off \u00b7 2 steps to todo \u00b7 goal set");
	});

	test("counts the notes an approval would carry, leaving drafts out", () => {
		const sent = { at: "2026-12-09T10:00:00.000Z", section: "steps", text: "a note" };
		const html = reviewPage({ approval: { steps: 0, setsGoal: false }, notes: [{ note: sent }] });
		expect(html).toContain("1 note carried");

		// A draft is the reader's until they send it, so it is not one of the notes an approval carries.
		const draft = reviewPage({ approval: { steps: 0, setsGoal: false }, notes: [{ note: { ...sent, draft: true } }] });
		expect(draft).not.toContain("note carried");
	});

	test("keeps plan text out of the markup outside the island", () => {
		const html = reviewPage({ blocks: [{ start: 0, end: 0, kind: "paragraph", lines: ["UNIQUE_PLAN_TEXT"] }] });
		const markup = html.slice(0, html.indexOf('<script type="application/json"'));
		expect(markup).not.toContain("UNIQUE_PLAN_TEXT");
	});

	test("gives a finger's targets a thumb's width, and leaves the chrome to the kit", () => {
		// The page's own four boxes grow here; the chrome's two are `.bf-btn--icon`, and the 44 they
		// owe a finger is stated in the components layer beside the mouse's 30px box (#1691), so a
		// rule here would be this page's second answer to the kit's one question.
		expect(REVIEW_CSS).toContain("@media (pointer:coarse){");
		expect(REVIEW_CSS).toContain('.bf-block__add::after{content:"";position:absolute;inset:-10px}');
		expect(REVIEW_CSS).not.toContain(".bf-app__chrome .bf-btn{min-width:44px;min-height:44px}");
	});

	test("gives the disabled view's reason a line of its own", () => {
		// The line under the switch says what the view hid, and the reason says why a segment is off.
		// Both lived in one paragraph separated by a space, so the Comments view read "33 hidden No
		// earlier review of this plan to compare against" — two sentences and one subject.
		expect(REVIEW_CSS).toContain("#review-view-why{display:block");
	});

	test("shows the review facts, the shell's rule, and the keyboard sheet", () => {
		const html = reviewPage();
		expect(html).toContain('id="review-facts"');
		// The column's head is the list's length, with the open split beside it only when something is
		// settled: two spans, so no reader takes a total for an open count (#1674).
		expect(html).toContain('id="notes-count"');
		expect(html).toContain('id="notes-open"');
		// Three facts the page can measure: what a machine can prove, how long the review is, and how
		// much has been said. The step meter that read `0/5 ticked` could not move before approval.
		expect(html).toContain('id="fact-proof"');
		expect(html).toContain('id="fact-size"');
		expect(html).toContain('id="comment-total"');
		// The coloured scroll rule is gone: the shell splits its two rows with a plain line.
		expect(html).toContain('<div class="bf-app__rule"></div>');
		expect(html).toContain('id="keys-dialog"');
		expect(html).toContain("Approve and run the plan");
	});

	test("offers the three views, with Changed off when there is nothing to compare", () => {
		const html = reviewPage({ blockMarks: true });
		expect(html).toContain('data-value="all"');
		expect(html).toContain('data-value="changed"');
		expect(html).toContain('data-value="comments"');
		// The client disables Changed from the island, so the flag has to be in it.
		expect(html).toContain('"blockMarks":true');
	});

	test("omits the approve key and its sheet row on a comment-only review", () => {
		const html = reviewPage({ canApprove: false });
		// The keymap has one home — the `?` sheet — so a key this page does not offer is absent from
		// the label and the shortcut alike, rather than named somewhere a reader could act on.
		expect(html).not.toContain("Approve and run the plan");
		expect(html).not.toContain('data-keyshortcut="a"');
		expect(html).toContain("Toggle this sheet");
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
		expect(html).toContain('<div class="bf-app__ctl review-ctl">');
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
		expect(head).toContain('<div class="bf-app__rule"></div><div class="bf-app__ctl review-ctl">');
		expect(html).not.toMatch(/<\/header>\s*<div class="bf-app__ctl/);
		// The page spends 2px of its own row's padding so the kit's 24px target does not push the
		// document start (#1708), and it reaches the row by controlsClass, never a shell selector.
		expect(REVIEW_CSS).toContain(".review-ctl{padding-top:4px;padding-bottom:4px}");
	});

	test("wears the kit's document instead of a second one", () => {
		// One document vocabulary (lib/web): a plan and a file rendered as Markdown read at the same
		// size, with the same rules for a heading, a paragraph, a fence and a table. A page rule for
		// one of those is the second vocabulary this case exists to prevent.
		expect(reviewPage()).toContain('<div class="bf-pane__content bf-pane__column bf-review bf-md" id="plan"');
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
		expect(REVIEW_CSS).toContain(".bf-review.bf-md{overflow-x:hidden;overflow-y:auto}");
	});

	test("drops the page's own layout rules instead of re-declaring the kit's", () => {
		const own = [".review-heading{", ".review-title{", ".review-state{", ".review-status{", ".review-controls{"];
		for (const rule of own) expect(REVIEW_CSS, rule).not.toContain(rule);
		// The outline collapses with the shell's rules at the review's width; its disclosure names it.
		expect(REVIEW_CSS).toContain("@media (max-width:1180px){");
		expect(REVIEW_CSS).not.toContain(".bf-app__sidebar{position:static");
		expect(REVIEW_CSS).toContain(".review-outline .bf-outline__title{display:none}");
		// A title is read from its head, unlike the paths the kit cuts, and it is the page's name: the
		// kit's path ink is 13px mono --dim, so the review restates the type here (#1676).
		expect(REVIEW_CSS).toContain(".review-bar .bf-context--subject{direction:ltr;text-align:left;");
		expect(REVIEW_CSS).toContain("font:var(--fw-semibold) var(--fs-base)/20px var(--font-ui);color:var(--text)}");
	});

	test("gives the reading line the row, and the rail's finish sentence its foot", () => {
		// Capped at 24ch it read "§ Cache the price tabl…" with ~600px empty beside it; the full name
		// was already its title, so only the cap was the defect (#1679). The finish sentence left the
		// rail's head — where it was the page's only boxed thing — for the foot (#1680).
		expect(REVIEW_CSS).toContain(".review-where{flex:1 1 auto;min-width:0;");
		expect(REVIEW_CSS).not.toContain("max-width:24ch");
		expect(REVIEW_CSS).toContain(".review-finish{margin:0 0 var(--space-2);padding:0;");
		expect(REVIEW_CSS, "no frame on the one sentence").not.toContain(
			".review-finish{margin:0 0 var(--space-2);padding:0;color:var(--muted);font-size:var(--fs-xs);line-height:var(--lh-snug);border",
		);
		const html = reviewPage();
		const foot = html.slice(html.indexOf('class="bf-rail__foot"'));
		expect(foot, "the sentence is the foot's, under the outline").toContain('class="review-finish"');
		expect(html, "the `?` sheet is the keymap's one home").not.toContain('class="review-hints"');
		expect(html.slice(0, html.indexOf('class="bf-rail__foot"'))).not.toContain('class="review-finish"');
	});

	test("wears the kit's inline button instead of sizing its own", () => {
		const rule = ".bf-comment__actions .bf-btn{";
		expect(REVIEW_CSS, rule).not.toContain(rule);
	});

	test("leaves the composer's pin rule to the kit", () => {
		expect(REVIEW_CSS.split(".bf-composer__pin{").length - 1).toBe(1);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-composer__pin{");
	});

	test("draws the view switch as the kit's tabs, with the current view marked", () => {
		// The kit renamed the segmented control to tabs; a page that kept the old class drew three bare
		// buttons with no current mark, which is a dead class and not a style choice.
		const html = reviewPage();
		expect(html).toContain('id="review-view" role="group" aria-labelledby="review-view-label"');
		expect(html).toContain('id="review-view-all" data-value="all" aria-pressed="true">All</button>');
		expect(html).not.toContain("bf-segmented");
	});
});

describe("the panel each role is owed", () => {
	test("gives the owner the measurable facts, the finish block, and no name control", () => {
		const html = reviewPage();
		expect(html).toContain('id="fact-proof"');
		expect(html).toContain("Proof");
		expect(html).toContain("<strong>Approve &amp; run</strong>");
		expect(html).toContain("<strong>Save feedback</strong>");
	});

	test("names only Save when this review cannot approve", () => {
		const html = reviewPage({ canApprove: false });
		expect(html).toContain("<strong>Save feedback</strong>");
		expect(html).not.toContain("<strong>Approve &amp; run</strong>");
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

	test("leaves the kit's face and case alone", () => {
		// The page wears the kit's language: a label is the UI's.
		expect(own()).not.toContain("text-transform");
	});

	test("writes no class the kit and the page do not both answer for", () => {
		// A renamed kit class is silent: the markup keeps a word no rule knows and the control loses its
		// shape. Every `bf-*` word the page emits is looked up in the sheet the page ships.
		const emitted = new Set(kitNamesIn(reviewPage()));
		// One class has no rule by design: the theme toggle, which the kit's script binds (its glyph is
		// what the sheet styles).
		const hooks = new Set(["bf-theme-toggle"]);
		for (const name of emitted) {
			if (hooks.has(name)) continue;
			if (!name.startsWith("bf-") && !name.startsWith("review-")) continue;
			expect(REVIEW_CSS, name).toContain(`.${name}`);
		}
	});

	test("names the review's band width for the notes drawer, one number", () => {
		// The drawer starts under the band's row, so the shell's notes module has to know where the
		// review's collapse begins: the review's own constant and the drawer's boundary are one number.
		expect(NOTES_DRAWER_MAX).toBe(PLAN_COLLAPSE_MAX);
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
