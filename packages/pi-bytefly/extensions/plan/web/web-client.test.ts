/**
 * The shipped review client, read as source: the routes it posts to, the draft it
 * keeps, the stream it holds open, and the `safeHref` the page actually evaluates.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clientFunction, linkFor } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { splitModule } from "../../../../../test/helpers/bundle.ts";
import { REVIEW_CLIENT_JS } from "./web-client.ts";
import { WEB_NOTE_JS } from "./web-note.ts";
import { WEB_VIEWS_JS } from "./web-views.ts";
import { approveReview, cancelReview, refineReview, saveReview, submitNotes, WEB_SETTLE_JS } from "./web-settle.ts";
import { RUNTIME_PROVIDES } from "@gavin-hu/pi-bytefly/lib/surface/page/client-script.ts";

describe("review client", () => {
	test("is a module that imports the kit, and reads no kit name it did not import", () => {
		// The page is one module now, so its body is everything after the import block, and the block is
		// all it fetches — the router suite proves each path answers. The coverage half is the failure a
		const [imports, body] = splitModule(REVIEW_CLIENT_JS);
		expect(imports).toEqual([
			'import { pageBase } from "./kit/base.js";',
			'import { el, paintLive, paintLiveState, paintStatus, postJson, liveStream, typing } from "./kit/runtime.js";',
			'import { renderInline } from "./kit/inline.js";',
			'import { shape } from "./kit/shape.js";',
		]);
		expect(() => new Function(body)).not.toThrow();
		const undeclared = [...RUNTIME_PROVIDES, "pageBase", "renderInline", "shape"].filter(
			(name) =>
				!new RegExp(`\\b${name}\\b`).test(imports.join(" ")) &&
				!new RegExp(`(?:function|var|let|const)\\s+${name}\\b`).test(body) &&
				new RegExp(`(^|[^\\w.$])${name}(?![\\w$])`, "m").test(body),
		);
		expect(undeclared).toEqual([]);
	});

	test("has no external URLs beyond the autolink scheme", () => {
		const withoutScheme = REVIEW_CLIENT_JS.replace('"http://" + url', "");
		expect(withoutScheme).not.toContain("http://");
		expect(REVIEW_CLIENT_JS).not.toContain("https://");
		expect(REVIEW_CLIENT_JS).not.toContain("//cdn");
	});

	test("uses only same-origin routes with the session token", () => {
		// Every route a settlement writes to is in one module now; the stream stays in the
		// bundle, because it is wiring rather than a rule.
		expect(WEB_SETTLE_JS).toContain('deps.base() + "/api/feedback"');
		expect(WEB_SETTLE_JS).toContain('deps.base() + "/api/approve"');
		expect(WEB_SETTLE_JS).toContain('deps.base() + "/api/cancel?token="');
		expect(WEB_SETTLE_JS).toContain('"?token=" + encodeURIComponent(deps.token())');
		// The stream is the one route whose query the client builds: this page hands over its token
		// and the URL it names is its path alone.
		expect(REVIEW_CLIENT_JS).not.toContain("/events?token=");
	});

	test("an owner's save parks the page, and an approve settles it", () => {
		// A save hands the comments to the model and leaves the tab standing for the revision; only
		// the two decisions — approve and cancel — end the review.
		const save = String(saveReview);
		expect(save).toContain('deps.base() + "/api/feedback"');
		expect(save).toContain("deps.markParked()");
		expect(save).not.toContain("deps.settleStream()");
		expect(String(approveReview)).toContain('deps.markSettled("approved")');
	});

	test("a refine parks too, and the parked chip says the page is working", () => {
		// A refine is answered like a save — the model rewrites and `present` runs again — so the page
		// keeps its stream and waits; the chip's word is "working", with Pi named as who has it (#1724).
		const refine = String(refineReview);
		expect(refine).toContain('deps.base() + "/api/refine"');
		expect(refine).toContain("deps.markParked()");
		expect(refine).not.toContain("deps.markSettled");
		expect(refine).not.toContain("deps.settleStream()");
		expect(REVIEW_CLIENT_JS).toContain('paintLive(stateEl, "accent", "working \\u00b7 with Pi" + suffix)');
	});

	test("shows the server's own reason when a write conflicts", () => {
		// A 409 is the plan having moved on disk, and the server's sentence says so, so the
		// page must not assume anything else.
		const submit = String(submitNotes);
		expect(submit).toContain("function submitNotes(");
		// The parsed body carries the server's sentence, so a conflict says which of the two
		// it was rather than always the plan-changed one.
		expect(submit).toContain("body.error");
		// A conflict is a revision this page can still recover from, so it re-reads and carries the
		// draft rather than disabling the writes and sending the reader to a reload.
		expect(submit).toContain("deps.reload(");
		expect(submit).toContain("deps.planMoved");
		// The plan-changed sentence is the fallback now, not the only thing said.
		expect(submit).not.toContain('setStatus("The plan changed');
	});

	test("counts what a view hid in the note under the switch, never in the header", () => {
		// The count went to the status line, and nothing cleared it when the reader went back to
		// the whole plan, so the header claimed 62 of 79 blocks above all 79 of them. The note is
		// rewritten from the view on every render, which is why it cannot outlive its view.
		expect(REVIEW_CLIENT_JS).toContain('getElementById("review-note")');
		// The sentence is decided here and written by web-views.ts into the note's own span: the line
		// also carries the switch's reason, and a live region wrapping both would announce that
		// reason as if the view had changed.
		expect(REVIEW_CLIENT_JS).toContain("syncSwitch(viewSwitch, view, offered, viewNote(view, counts), reason)");
		expect(clientFunction("syncView")).not.toContain("setStatus");
		expect(REVIEW_CLIENT_JS).not.toContain("the rest hidden"); // The view that matched nothing keeps the document whole, so the words are the only signal —
		// and there is one per way it can have nothing: no prose matched, or only headings did.
		for (const sentence of [
			"Nothing changed since the last review",
			"Only headings changed since the last review",
			"No comments on this plan yet",
			"The only comments are on headings",
		])
			expect(REVIEW_CLIENT_JS).toContain(sentence);
	});

	test("gives the disabled view's reason one home, and describes the switch with it", () => {
		// The shape this replaces put the sentence in a title on the disabled button: a control that
		// leaves the tab order, so a keyboard reader never reaches it and a touch reader never hovers
		// it. It is the note line's second sentence now, and the group describes itself with it.
		// The decision is the client's (which views this page offers) and the writing is web-views.ts's,
		// so both halves are pinned: the reason is chosen here and put in the line there.
		expect(clientFunction("syncView")).toContain('offered.indexOf("changed") < 0 ? changedUnavailable() : ""');
		expect(WEB_VIEWS_JS).toContain('setAttribute("aria-describedby", "review-view-why")');
		expect(WEB_VIEWS_JS).toContain('removeAttribute("aria-describedby")');
		// No title: the theme toggle in the shared runtime keeps its own, and this sentence's home is
		// the note line rather than a second copy on a control nobody can reach.
		expect(WEB_VIEWS_JS).not.toContain(".title");
		expect(WEB_VIEWS_JS).toContain("nodes.reason.hidden = reason");
		// The sentence lives with the switch's other sentences and crosses into the bundle, so the
		// page and this suite read one copy of it.
		expect(WEB_NOTE_JS).toContain('"No earlier review of this plan to compare against"');
		expect(REVIEW_CLIENT_JS).toContain("changedUnavailable");
	});

	test("paints the narrow band's row from the same state the rail reads", () => {
		// The band is one 44px row, so the folded rail cannot show its own facts: the row carries
		// the pressed view and both counts instead, and they are a second format of the same
		// numbers, not a second source — data.steps and annotations, the two the facts rows read.
		const counts = clientFunction("paintBandCounts");
		expect(counts).toContain('getElementById("band-steps")');
		expect(counts).toContain('getElementById("band-comments")');
		expect(counts).toContain("steps.total === 0");
		// Short because the row is 44px: the rail's own sentence is for the reader who opened it.
		expect(counts).not.toContain("ticked");
		expect(counts).not.toContain("open · ");
		// The view chip takes its words from the button the reader pressed, not a second list.
		const view = clientFunction("syncView");
		expect(view).toContain("paintBandView(");
		expect(clientFunction("paintBandView")).toContain('getElementById("band-view")');
		// The header's count is the open ones, and it says so: a bare "3 notes" beside a column headed
		// "Notes 3" read as a note gone missing, because the column counts the settled ones too.
		expect(clientFunction("updateState")).toContain('" open note"');
	});

	test("puts the tab stop back after it rebuilds the block it was in", () => {
		// Focus is restored only when the reviewer's own action destroyed it, never on
		// a repaint the stream caused, and the status region says what happened.
		// The rule is web-plan.ts's now: focus comes back only when it was inside the plan — or in the
		// notes column beside it, where a card's tab stop lives.
		expect(REVIEW_CLIENT_JS).toContain("threadsEl.contains(deps.focused)");
		expect(REVIEW_CLIENT_JS).toContain("keepFocus = !!(");
		expect(REVIEW_CLIENT_JS).toContain('active.querySelector(".bf-block__add")');
		expect(REVIEW_CLIENT_JS).toContain("Note added.");
		expect(REVIEW_CLIENT_JS).toContain("Note updated.");
	});

	test("keys its unsaved draft on the plan revision and this tab", () => {
		// A draft is this tab's own work for this plan text: never another writer's,
		// and never restored onto a plan that changed underneath it.
		expect(REVIEW_CLIENT_JS).toContain('var DRAFT_KEY = "bf-review-draft"');
		expect(REVIEW_CLIENT_JS).toContain("window.sessionStorage.setItem(DRAFT_KEY");
		expect(REVIEW_CLIENT_JS).toContain('draft.rev !== String(data.rev || "")');
		expect(REVIEW_CLIENT_JS).toContain("var mine = notes.slice();");
		// A viewer writes nothing, so it keeps no draft to restore: the reader's page has no
		// composer for one to belong to.
		expect(REVIEW_CLIENT_JS).toContain('var restoredTyping = role === "viewer" ? undefined : restoreDraft();');
	});

	test("keeps a half-typed comment in the same draft record", () => {
		// The composer's text is not a comment yet, so it is the draft's second half:
		// written on every keystroke, dropped when the composer closes, and reopened
		// with its caret at the end after a reload. The line comes off the thread box the
		// composer is drawn in, because the block itself is that box's sibling: this pin
		// said `.bf-block` for as long as nothing drove it, and the browser suite now does.
		expect(clientFunction("captureComposer")).toContain('area.closest(".bf-comments")');
		expect(REVIEW_CLIENT_JS).toContain('box.getAttribute("data-line")');
		expect(clientFunction("saveDraft")).toContain("record.typing = typing");
		expect(clientFunction("openComposer")).toContain('area.addEventListener("input"');
		expect(clientFunction("reopenComposer")).toContain("blockAtLine(deps.planEl, blocks, typing.anchor)");
		expect(clientFunction("restoreDraft")).toContain("return typing;");
		// A close with nothing open must not rewrite, and so drop, a restored draft.
		const close = clientFunction("closeComposer");
		expect(close).toContain("if (open)");
		expect(close).toContain("deps.saveDraft();");
		expect(REVIEW_CLIENT_JS).toContain("function closeOpenComposer() {");
	});

	test("keeps the selection a composer was quoting", () => {
		// The text alone restores a different note: the quote is what the comment is
		// about, so the chip's value travels with the draft and comes back on reopen.
		expect(clientFunction("openComposer")).toContain('composer.setAttribute("data-quote", quote)');
		expect(clientFunction("captureComposer")).toContain('composer.getAttribute("data-quote")');
		expect(clientFunction("restoreDraft")).toContain('quote: typeof stored.quote === "string"');
		expect(clientFunction("reopenComposer")).toContain('typing.quote || ""');
	});

	test("closes the review only for its owner and reads a terminal frame", () => {
		expect(String(cancelReview)).toContain('deps.role() !== "owner" || deps.settled()');
		// The terminal frames the bundle reads off the stream.
		expect(REVIEW_CLIENT_JS).toContain('kind === "closed"');
	});

	test("hands a verb back only where the page offers it", () => {
		// The one place a verb comes back reads the island's caps and the in-flight flag (#1700).
		expect(REVIEW_CLIENT_JS).toContain("canApprove: data.canApprove === true");
		expect(REVIEW_CLIENT_JS).toContain("pending || !(owner && caps.canApprove)");
		expect(REVIEW_CLIENT_JS).toContain("refineButton.disabled");
		expect(REVIEW_CLIENT_JS).toContain("function unpark() {\n    parked = false;\n    enableActions(pageCaps());");
		expect(REVIEW_CLIENT_JS).toContain('if (say) setStatus(say, "error");\n    enableActions(pageCaps());');
	});

	test("never assigns plan or comment text as markup", () => {
		expect(REVIEW_CLIENT_JS).not.toContain("innerHTML");
		expect(REVIEW_CLIENT_JS).toContain(".textContent =");
	});

	test("opens the approval confirmation instead of posting on the keypress", () => {
		expect(REVIEW_CLIENT_JS).toContain('getElementById("approve-dialog")');
		expect(REVIEW_CLIENT_JS).toContain('getElementById("approve-confirm")');
		expect(REVIEW_CLIENT_JS).toContain("window.bfApprove.open()");
		expect(REVIEW_CLIENT_JS).toContain("askApprove()");
	});

	test("gives the refine dialog the keyboard, its own submit, and the fourth answer", () => {
		// A dialog owns the keyboard: an open refine that modalOpen() did not know about would let `?`
		// open the sheet behind it and `s` save under it. The field's Enter is a newline, so the button
		// is the submit, and the key and the button open the same dialog (§1685).
		expect(REVIEW_CLIENT_JS).toContain("window.bfRefine.isOpen()");
		expect(REVIEW_CLIENT_JS).toContain('getElementById("refine-send")');
		expect(REVIEW_CLIENT_JS).toContain("refineReview(settlement()");
		expect(REVIEW_CLIENT_JS).toContain('deps.base() + "/api/refine"');
		// One function for both doors: the key row and the button cannot drift apart.
		const askRefine = REVIEW_CLIENT_JS.slice(REVIEW_CLIENT_JS.indexOf("function askRefine"));
		expect(askRefine).toContain("window.bfRefine.open()");
	});

	test("announces a status to its own quiet node, not the header line", () => {
		// The header is where a reader looks for the state, and a live region there interrupts on
		// every frame the stream paints (lib/surface/web/README.md). The sentence a screen reader hears is
		// its own node, written beside the line the reader sees.
		expect(REVIEW_CLIENT_JS).toContain('getElementById("review-announce")');
		expect(REVIEW_CLIENT_JS).toContain("announceEl.textContent = text");
	});

	test("refuses to leave a draft, hides empty steps, and offers a delete back", () => {
		// The rule is `web-draft.ts`'s now: the client keeps its sentence and its status
		// line, and hands both to the one guard.
		expect(REVIEW_CLIENT_JS).toContain("guardDraft(planEl, statusEl, DRAFT_REFUSAL, paintStatus)");
		expect(REVIEW_CLIENT_JS).toContain("Add or discard the comment you are writing.");
		// The facts are the plan's own marks now, so the bundle reads no step fact at all.
		expect(REVIEW_CLIENT_JS).not.toContain('getElementById("step-fact")');
		expect(REVIEW_CLIENT_JS).toContain('getElementById("fact-proof")');
		expect(REVIEW_CLIENT_JS).toContain('button.id = "undo-delete"');
		expect(REVIEW_CLIENT_JS).toContain("function removeNote(note)");
	});

	test("leaves the shortcut sheet's Esc to the shared dialog runtime", () => {
		// One copy of the close: the kit's capture listener owns it, so the page
		// keymap cannot drift from the sheet's own behavior.
		expect(REVIEW_CLIENT_JS).not.toContain("window.bfKeys.close()");
	});

	test("rejects a protocol-relative link", () => {
		expect(linkFor("//evil.com")).toBeNull();
	});

	test("refuses a link that is only cross-origin after URL parsing", () => {
		// trim keeps an interior tab, and the URL parser deletes it: without
		// resolving first, "/\t/evil.com" reads as a same-origin path.
		expect(linkFor("/\t/evil.com")).toBeNull();
		expect(linkFor("/\n/x.com")).toBeNull();
	});

	test("refuses a non-web scheme and a credentialed URL", () => {
		for (const target of ["javascript:alert(1)", "data:text/html,x", "https://user:pw@example.com/x"]) {
			expect(linkFor(target)).toBeNull();
		}
	});

	test("keeps web, mail, anchor, and same-origin relative links", () => {
		expect(linkFor("https://example.com/x")).toBe("https://example.com/x");
		expect(linkFor("mailto:a@b.example")).toBe("mailto:a@b.example");
		expect(linkFor("#section")).toBe("http://127.0.0.1:1234/?token=t#section");
		expect(linkFor("docs/x.md")).toBe("http://127.0.0.1:1234/docs/x.md");
	});

	test("keeps a stream open so the server sees the tab close", () => {
		// One stream, opened by the client every served page runs, so a dropped connection means
		// the same thing on all three. The token that admits it is handed over, not spliced: a
		// page that built its own query could drop the one credential its routes check.
		expect(REVIEW_CLIENT_JS).toContain("stream = liveStream({");
		expect(REVIEW_CLIENT_JS).toContain("token: token,");
		// The page's other routes still build their own query; the stream's does not, because the
		// client appends the token and this URL is its path alone.
		expect(REVIEW_CLIENT_JS).not.toContain('pageBase() + "/events?');
		// A closed tab is a dropped stream the server times out; a beacon would also
		// cancel the review on a reload, which the 409 path offers on purpose.
		expect(REVIEW_CLIENT_JS).not.toContain("sendBeacon");
		expect(REVIEW_CLIENT_JS).not.toContain("beforeunload");
	});

	test("closes the stream once the review has settled, and leaves the tab's close to the kit", () => {
		expect(REVIEW_CLIENT_JS).toContain("function settleStream()");
		expect(REVIEW_CLIENT_JS).toContain("stream.close()");
		// A page going away is the stream client's own teardown now, on all three pages: a second
		// `pagehide` listener here would be the copy that drifts.
		expect(REVIEW_CLIENT_JS).not.toContain('addEventListener("pagehide"');
	});

	test("offers a reload when the plan changed on disk", () => {
		expect(REVIEW_CLIENT_JS).toContain("result.status === 409");
		expect(REVIEW_CLIENT_JS).toContain("window.location.reload()");
	});

	test("takes its caps from the island instead of retyping them", () => {
		expect(REVIEW_CLIENT_JS).toContain("var limits = data.limits || fallback.limits;");
		expect(REVIEW_CLIENT_JS).toContain("area.maxLength = limits.note;");
		expect(REVIEW_CLIENT_JS).toContain("notes.length >= limits.notes");
		expect(REVIEW_CLIENT_JS).toContain("slice(0, limits.quote)");
		expect(REVIEW_CLIENT_JS).not.toContain(">= 200");
	});

	test("settles on a terminal state instead of Offline", () => {
		// The kit's pill carries the page's own words, lowercased like the other served pages'.
		expect(REVIEW_CLIENT_JS).toContain('"approved" + suffix');
		expect(REVIEW_CLIENT_JS).toContain('"saved" + suffix');
		expect(REVIEW_CLIENT_JS).toContain('"closed" + suffix');
		// The four connection states are the shared client's, painted through the kit's one table;
		// a settled review is decided above all four.
		expect(REVIEW_CLIENT_JS).toContain("paintLiveState(stateEl, liveState, suffix)");
		expect(REVIEW_CLIENT_JS).toContain('if (!settled && liveState === "dead") offerReload()');
	});

	test("paints the kit's live pill and offers the kit's one reload control", () => {
		// The shape is shared (`paintLive`, `#reload-hint`); the settled words are this page's, and a
		// stale page — a dropped stream or a plan that moved — reveals the chip rather than building
		// a button into the controls.
		expect(REVIEW_CLIENT_JS).toContain('getElementById("reload-hint")');
		expect(REVIEW_CLIENT_JS).toContain('paintLive(stateEl, "success", "approved" + suffix)');
		expect(REVIEW_CLIENT_JS).toContain("function offerReload()");
		expect(REVIEW_CLIENT_JS).not.toContain(".review-controls");
	});

	test("ignores Enter while an IME composition is open", () => {
		expect(REVIEW_CLIENT_JS).toContain("event.isComposing");
	});

	test("marks a changed outline section with a labelled dot", () => {
		expect(REVIEW_CLIENT_JS).toContain('"review-changed"');
		expect(REVIEW_CLIENT_JS).toContain("Changed since your last review");
		expect(REVIEW_CLIENT_JS).toContain("item.changed");
	});
});

/**
 * The modules that build a page: every `web-*.ts` beside this suite that declares a fragment.
 *
 * A sibling that only *serves* the bundle — `web-router.ts` hands `REVIEW_CLIENT_JS` to the browser —
 * is a consumer rather than a builder, so it is not one of these.
 */
function builders(): { name: string; text: string }[] {
	return readdirSync(import.meta.dir)
		.filter((file) => /^web-.*\.ts$/.test(file) && !file.endsWith(".test.ts"))
		.map((file) => ({ name: file, text: readFileSync(join(import.meta.dir, file), "utf-8") }))
		.filter(({ text }) => /export const [A-Z][A-Z0-9_]*_JS =/.test(text));
}

/** The `*_JS` fragments a builder imports from a sibling and never interpolates, sorted. */
function uninterpolated(text: string): string[] {
	const names = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"\.\/web-[\w-]+\.ts";/g)].flatMap((match) =>
		(match[1] ?? "")
			.split(",")
			.map((name) => name.trim())
			.filter((name) => /^[A-Z][A-Z0-9_]*_JS$/.test(name)),
	);
	return [...new Set(names)].filter((name) => !text.includes(`\${${name}}`)).sort();
}

describe("the page's fragments", () => {
	test("interpolates every sibling fragment a builder imports", () => {
		// #1136 split the root three ways: state, composition, boot. A fragment imported and not
		// spliced is half a page served, and the bundle still parses — `new Function` sees valid
		// JavaScript and the page dies on its first draw, where no suite here looks. The scan beside
		// the page holds the functions a bundle *calls*; this holds the whole module, statements and all.
		expect(
			builders().flatMap(({ name, text }) => uninterpolated(text).map((fragment) => `${name}: ${fragment}`)),
			"interpolate the fragment into the template, or drop the import",
		).toEqual([]);
	});

	test("the scan reports a fragment a builder imports and never interpolates", () => {
		// A case that has never failed is a case nobody knows holds: the same scan over a fixture
		// names the two it leaves out, and leaves the spliced one and the non-fragment alone.
		const fixture = [
			'import { SPLICED_JS } from "./web-a.ts";',
			'import { LEFT_OUT_JS, ALSO_OUT_JS } from "./web-b.ts";',
			'import { NOT_A_FRAGMENT } from "./web-c.ts";',
			"export const X_JS = `${SPLICED_JS}`;",
		].join("\n");
		expect(uninterpolated(fixture)).toEqual(["ALSO_OUT_JS", "LEFT_OUT_JS"]);
	});
});
