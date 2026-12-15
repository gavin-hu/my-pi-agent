/**
 * The page's bundle: it parses as one script, writes only to the page's own
 * routes, and never turns a comment into markup.
 *
 * A served page is a template literal no type checker reads, so the checks here
 * are text: the routes it names are the router's, every write carries the page's
 * token and snapshot, and no body is injected as HTML.
 */

import { describe, expect, test } from "bun:test";
import {
	duplicateDeclarations,
	duplicateFunctions,
	unfilledPlaceholders,
} from "../../../../../../test/helpers/bundle.ts";
import { SIDE_FOLD_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/side.ts";
import { REVIEW_CLIENT_JS } from "./client.ts";
import { REVIEW_CSS } from "./styles.ts";
import { REVIEW_COMMENTS_JS } from "./client-comments.ts";
import { REVIEW_COMPOSER_JS } from "./client-composer.ts";
import { REVIEW_DRAFTS_JS } from "./client-drafts.ts";
import { REVIEW_FILTER_JS } from "./client-filter.ts";
import { REVIEW_KEYS_CLIENT_JS } from "./client-keys.ts";
import { REVIEW_LIVE_JS } from "./client-live.ts";
import { REVIEW_PLACE_JS } from "./client-place.ts";
import { REVIEW_REVEAL_JS } from "./client-reveal.ts";
import { REVIEW_STATE_JS } from "./client-state.ts";
import { REVIEW_VIEWFILE_JS } from "./client-viewfile.ts";

/** The URLs the bundle posts to, without the mount prefix. */
function postPaths(source: string): string[] {
	return [...new Set([...source.matchAll(/"(\/api\/[a-z]+)"/g)].map((match) => match[1]))].sort();
}

describe("the review bundle", () => {
	test("parses as one script, with the prefix reader it calls defined", () => {
		expect(() => new Function(REVIEW_CLIENT_JS)).not.toThrow();
		expect(REVIEW_CLIENT_JS).toContain("function pageBase(");
	});

	test("writes only to the four routes the page serves", () => {
		expect(postPaths(REVIEW_CLIENT_JS)).toEqual(["/api/comment", "/api/drop", "/api/reviewed", "/api/send"]);
	});

	test("every write carries the page's token and the snapshot it rendered", () => {
		expect(REVIEW_CLIENT_JS).toContain("payload.token = deps.token;");
		expect(REVIEW_CLIENT_JS).toContain("payload.rev = deps.rev;");
		expect(REVIEW_CLIENT_JS).toContain("deps.postJson(deps.base + path, payload)");
	});

	test("reads the revision it compares against through the kit's one GET", () => {
		// The compose box's stale check is a read, and a read carries no body, so `postJson` is not
		// it: the kit's `getJson` is, and a second hand-rolled chain here is what this pins against.
		expect(REVIEW_CLIENT_JS).toContain('deps.getJson(deps.base + "/rev?token="');
	});

	test("reads its mount prefix from the page, not from the origin's root", () => {
		expect(REVIEW_CLIENT_JS).toContain("var base = pageBase();");
	});

	test("never writes a comment as markup", () => {
		expect(REVIEW_CLIENT_JS).not.toContain("innerHTML");
		expect(REVIEW_CLIENT_JS).not.toContain("insertAdjacentHTML");
		expect(REVIEW_CLIENT_JS).not.toContain("document.write");
	});

	test("measures each file head into the diff kit's head-height lever", () => {
		expect(REVIEW_CLIENT_JS).toContain('setProperty("--diff-head-h"');
		expect(REVIEW_CLIENT_JS).not.toContain("--rv-head-h");
	});

	test("derives the thread and composer inset from the diff's gutter lever", () => {
		const inset = "margin:0 var(--space-4) var(--space-1) calc(var(--diff-gutter) + var(--space-6))";
		expect(REVIEW_CSS).toContain(`.rv-thread{display:block;${inset}`);
		expect(REVIEW_CSS).toContain(`.rv-compose{display:block;${inset}`);
		expect(REVIEW_CSS).toContain(
			".rv-thread[data-parent]{margin-left:calc(var(--diff-gutter) + var(--space-6) + var(--space-5))}",
		);
		expect(REVIEW_CSS, "no literal gutter arithmetic").not.toContain("132px");
	});

	test("draws its composer and thread with the kit's classes, with no local reset", () => {
		expect(REVIEW_CSS).not.toContain(".rv-compose__");
		expect(REVIEW_CSS).not.toContain(".rv-thread .bf-comment{");
		expect(REVIEW_CLIENT_JS).toContain('"rv-compose bf-composer"');
		expect(REVIEW_CLIENT_JS).toContain('"bf-composer__head"');
		expect(REVIEW_CLIENT_JS).toContain('"bf-textarea"');
		expect(REVIEW_CLIENT_JS).toContain('"bf-composer__row"');
		expect(REVIEW_DRAFTS_JS).toContain('wrap.querySelector(".bf-textarea")');
	});

	test("keeps an unsent composer by the id it carries, across the snapshot it was typed on", () => {
		expect(REVIEW_CLIENT_JS).toContain('var DRAFT_KEY = "rv-review-drafts";');
		// One record per draft, and the record's rev is provenance rather than the write's gate:
		// the composer says where it came from, and every write still carries the page's rev. The id is
		// what a save deletes, so the composer wears it and a relocated record moves with its anchor.
		expect(REVIEW_CLIENT_JS).toContain("function newDraftId(deps, all)");
		expect(REVIEW_CLIENT_JS).toContain('wrap.setAttribute("data-draft-id"');
		expect(REVIEW_CLIENT_JS).not.toContain("function draftKey(");
		expect(REVIEW_CLIENT_JS).toContain("moved: kept.rev !== deps.rev");
		expect(REVIEW_CLIENT_JS).toContain("typed on the earlier diff");
	});

	test("a stale write reveals the reload chip through the bound badge", () => {
		expect(REVIEW_CLIENT_JS).toContain("answer.status === 409");
		expect(REVIEW_CLIENT_JS).toContain("liveBadge.stale()");
		expect(REVIEW_CLIENT_JS).not.toContain('const hint = byId(deps.doc, "reload-hint");');
	});

	test("follows the page's stream, and reveals the same reload when a frame says the tree moved", () => {
		expect(REVIEW_CLIENT_JS).toContain("liveStream({");
		expect(REVIEW_CLIENT_JS).toContain('url: deps.base + "/events"');
		// A moved tree arrives as a frame now, not only as a refusal in the tab that wrote.
		expect(REVIEW_CLIENT_JS).toContain("if (frame.moved)");
		expect(REVIEW_CLIENT_JS).toContain("deps.live.stale()");
		// The badge is bound once with the review's own settled word.
		expect(REVIEW_CLIENT_JS).toContain("liveBind(document, {");
		expect(REVIEW_CLIENT_JS).toContain('tone: "muted", label: "review closed"');
	});

	/**
	 * The clause with a consequence: a frame that lands under an open composer is held, and the
	 * box closing is what releases it. A drop that nothing flushed would be indistinguishable from
	 * a tab that stopped updating, which is why both halves are asserted here rather than one.
	 *
	 * This is the cheap half of the proof and it is a guard, not evidence: it says the bundle
	 * carries both calls, and it was green while the page drew nothing, because a call being
	 * present is not a call drawing anything. `view/live.test.ts` is the half that reads the page.
	 */
	test("holds a frame an open composer would lose, and lands it when the box closes", () => {
		expect(REVIEW_CLIENT_JS).toMatch(
			/if \(liveTyping\(deps\)\) \{[\s\S]*deps\.livePending = frame\.review;[\s\S]*return;/,
		);
		expect(REVIEW_CLIENT_JS).toMatch(/function closeComposer\(deps, wrap\) \{[\s\S]*deps\.liveFlush\(\);[\s\S]*\}/);
		expect(REVIEW_CLIENT_JS).toContain("function liveFlush(deps)");
	});

	test("turns the first write's id into the page's address", () => {
		expect(REVIEW_CLIENT_JS).toContain("deps.win.history.replaceState");
		expect(REVIEW_CLIENT_JS).toContain('url.searchParams.set("token", deps.token);');
	});

	test("records the view it is on load, so a key switch is remembered like a click", () => {
		// The landing re-opens the view a tab read last, and `b` is as much a switch as the click (#1640).
		expect(REVIEW_CLIENT_JS).toContain('localStorage.setItem("codebase-view", "review")');
	});

	test("binds the shared rail fold and calls it with the page's own width", () => {
		expect(REVIEW_CLIENT_JS).toContain(SIDE_FOLD_JS);
		expect(REVIEW_CLIENT_JS).toContain('deps.doc.querySelector("details.bf-app__sidebar")');
		expect(REVIEW_CLIENT_JS).toContain(`deps.win.matchMedia("(max-width: " + deps.data.narrow + "px)"`);
	});

	/**
	 * The split's own hazard: fragments concatenated into one closure, which no compiler
	 * reads. A fragment left out is a `ReferenceError` on the first paint, and two fragments
	 * declaring one name is which body a caller reaches decided by concatenation order.
	 */
	test("assembles every fragment, each name once", () => {
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_STATE_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_DRAFTS_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_COMMENTS_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_COMPOSER_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_REVEAL_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_VIEWFILE_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_PLACE_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_FILTER_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_KEYS_CLIENT_JS);
		expect(REVIEW_CLIENT_JS).toContain(REVIEW_LIVE_JS);
		expect(duplicateFunctions(REVIEW_CLIENT_JS)).toEqual([]);
		expect(duplicateDeclarations(REVIEW_CLIENT_JS)).toEqual([]);
		expect(unfilledPlaceholders(REVIEW_CLIENT_JS)).toEqual([]);
	});

	/**
	 * The keyboard's layers, in the order the page applies them.
	 *
	 * The sheet's first row documents `?`, and the kit's dialog script wires only the button's
	 * click — so the key is this handler's to answer. A modal outranks it: the send dialog's own
	 * Escape and Tab are the kit's, and no content key acts behind its scrim; the sheet is the
	 * layer under it, so `?` toggles it and every other key waits for it to close.
	 */
	test("copies a comment's reference from the one body that prints it", () => {
		// Copy-all prints the reference the bar, a thread and the dialog print, so a comment on an
		// old-side line or a span does not copy one the page itself would never name.
		expect(REVIEW_CLIENT_JS).toContain("pathRef(comment.rel, comment.line, comment.endLine");
		expect(REVIEW_CLIENT_JS).not.toContain('comment.rel + ":" + comment.line');
	});

	test("lets a dialog own the keyboard, and opens the sheet from the key it documents", () => {
		const handler = REVIEW_CLIENT_JS.slice(REVIEW_CLIENT_JS.indexOf("function keydown("));
		const send = handler.indexOf("deps.win.rvSend");
		const sheetKey = handler.indexOf('event.key === "?"');
		const sheet = handler.indexOf("deps.win.bfKeys");
		// Each layer is present, and they are applied in that order: dialog, then `?`, then sheet.
		expect(send).toBeGreaterThan(-1);
		expect(sheetKey).toBeGreaterThan(-1);
		expect(sheet).toBeGreaterThan(-1);
		expect(send).toBeLessThan(sheetKey);
		expect(sheetKey).toBeLessThan(sheet);
		// The sheet's toggle is the kit's own dialog runtime, exposed by its script.
		expect(handler).toContain("bfKeys.toggle()");
	});
});
