/**
 * The review page's client: one script, no build step, assembled here from typed fragments.
 *
 * The element builder, the typing test, and the JSON POST come from the kit's runtime, and the
 * page's own code is spliced into this one IIFE: the shared state helpers (`client-state.ts`),
 * the drafts and the comments (`client-drafts.ts`, `client-comments.ts`), the composer and send
 * dialog (`client-composer.ts`), the reveal and the place (`client-reveal.ts`,
 * `client-place.ts`), the rail filter and hunk jumps (`client-filter.ts`), the whole-file link
 * (`client-viewfile.ts`), the wiring and keys (`client-keys.ts`), and the stream
 * (`client-live.ts`).
 * It is one closure and not a namespace because the fragments share state — `cursor`,
 * `anchor`, `currentFile`, `restoring`, `expectedScroll` — and a second copy of any of it is
 * what a page split across `window.*` objects always drifts into. The state they share is
 * declared here, below, so no fragment owns a name another reads; each fragment reads and
 * writes it through the deps adapter this root builds for the capability it is calling.
 *
 * The review arrives as the `#rv-data` island, so a comment is written into the document with
 * `textContent` and never as markup. Drafts are this tab's, one per line: an unsent composer's
 * text is kept in sessionStorage against its anchor and the diff it was typed on, so a reload
 * brings back every one whose line is still drawn, and a moved one says where it came from.
 * A write always carries the page's `rev`, never a record's — the server draws the line or not.
 */

import { PATH_REF_JS, PLURAL_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { bundle, type Fragment } from "@gavin-hu/pi-bytefly/lib/surface/page/bundle.ts";
import { CLIENT_RUNTIME_JS, RUNTIME_PROVIDES } from "@gavin-hu/pi-bytefly/lib/surface/page/client-script.ts";
import { CLIENT_BASE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client/base.ts";
import { dialogScript, keysDialogScript } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { SIDE_FOLD_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/side.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { CODE_WRAP_JS } from "../wrap.ts";
import { VIEW_STORE_KEY } from "../../shell/views.ts";
import { REVIEW_COMMENTS_JS } from "./client-comments.ts";
import { REVIEW_COMPOSER_JS } from "./client-composer.ts";
import { REVIEW_DRAFTS_JS } from "./client-drafts.ts";
import { REVIEW_FILTER_JS } from "./client-filter.ts";
import { BROWSE_HREF, REVIEW_KEY_ROWS, REVIEW_KEYS_CLIENT_JS } from "./client-keys.ts";
import { REVIEW_LIVE_JS } from "./client-live.ts";
import { REVIEW_PLACE_JS } from "./client-place.ts";
import { REVIEW_REVEAL_JS } from "./client-reveal.ts";
import { REVIEW_STATE_JS } from "./client-state.ts";
import { REVIEW_VIEWFILE_JS } from "./client-viewfile.ts";

/**
 * The page's fragments: its own body, and the kit pieces spliced into that closure.
 *
 * It is one closure and not a namespace because the fragments share state — `cursor`, `anchor`,
 * `currentFile` — and a second copy of any of it is what a page split across `window.*` objects
 * drifts into. So the kit's bodies are spliced *inside* the page's IIFE, which is what `into`
 * declares, and `bundle()` refuses a page that needs `liveStream` with no runtime to bind it.
 */
export function reviewFragments(): Fragment[] {
	return [
		{ name: "base", provides: ["pageBase"], source: CLIENT_BASE_JS, into: { host: "review", at: "__CLIENT_BASE__" } },
		{
			name: "runtime",
			provides: RUNTIME_PROVIDES,
			source: CLIENT_RUNTIME_JS,
			into: { host: "review", at: "__CLIENT_RUNTIME__" },
		},
		{
			name: "codeWrap",
			provides: ["codeWrap"],
			source: CODE_WRAP_JS,
			into: { host: "review", at: "__CODE_WRAP__" },
		},
		{
			name: "syncSide",
			provides: ["syncSide"],
			source: SIDE_FOLD_JS,
			into: { host: "review", at: "__SIDE_FOLD__" },
		},
		{ name: "plural", provides: ["plural"], source: PLURAL_JS, into: { host: "review", at: "__PLURAL__" } },
		{ name: "pathRef", provides: ["pathRef"], source: PATH_REF_JS, into: { host: "review", at: "__PATH_REF__" } },
		{ name: "theme", provides: [], source: THEME_TOGGLE_JS, into: { host: "review", at: "__THEME_TOGGLE__" } },
		{
			name: "sendDialog",
			provides: [],
			source: dialogScript({ dialogId: "rv-send-dialog", closeId: "rv-send-close", globalName: "rvSend" }),
			into: { host: "review", at: "__SEND_DIALOG__" },
		},
		{
			name: "keysDialog",
			provides: [],
			source: keysDialogScript("keys-open"),
			into: { host: "review", at: "__KEYS_DIALOG__" },
		},
		{
			name: "review",
			provides: [],
			needs: ["pageBase", "codeWrap", "plural", "pathRef", "syncSide", ...RUNTIME_PROVIDES],
			source: reviewSource,
		},
	];
}

const reviewSource = String.raw`(function () {
  "use strict";
__CLIENT_BASE__
__CLIENT_RUNTIME__
__CODE_WRAP__
__SIDE_FOLD__

  var base = pageBase();
  var root = document.getElementById("rv-data");
  if (!root) return;
  var data = JSON.parse(root.textContent || "{}");
  var token = data.token || "";
  var rev = data.rev || "";
  // The state the fragments share. cursor, anchor and currentFile are the place's —
  // which row the keys act on, and which file the rail marks and the spy writes; DRAFT_KEY is
  // the comments'; base, data, token, rev and toastTimer are the page's, read by both.
  var DRAFT_KEY = "rv-review-drafts";
  var cursor = null;
  var anchor = null;
  var currentFile = null;
  var toastTimer = 0;
  var restoring = true;
  var expectedScroll = null;
  var spyFrame = 0;
  var viewFileSeeds = {};
  var anchorNumber = null;
  var anchorRow = null;
  var headObserver = null;
  var unplaceableComments = [];
  var unplaceableDrafts = [];
  var livePending = null;
  var liveSettled = false;
  var liveBadge = liveBind(document, {
    chip: "rv-live",
    reload: "reload-hint",
    settled: function () { return liveSettled; },
    words: function () {
      if (!liveSettled) return null;
      return { tone: "muted", label: "review closed", title: "This review ended — run /review to open another" };
    },
  });
  var PAGE_KEYS = ${JSON.stringify(REVIEW_KEY_ROWS)};
  var BROWSE_HREF = ${JSON.stringify(BROWSE_HREF)};

  // The counted noun is lib/format.ts's body, spliced by the module that carries it to a page — board
  // reads the same constant — so the page cannot count differently from the notice it sends.
__PLURAL__
  // A comment's reference is lib/format.ts's own body, spliced rather than copied, so the bar, the
  // send dialog and a thread label print what the notice and the comments tool print.
__PATH_REF__

${REVIEW_STATE_JS}
${REVIEW_DRAFTS_JS}
${REVIEW_COMMENTS_JS}
${REVIEW_COMPOSER_JS}
${REVIEW_REVEAL_JS}
${REVIEW_VIEWFILE_JS}
${REVIEW_PLACE_JS}
${REVIEW_FILTER_JS}
${REVIEW_KEYS_CLIENT_JS}
${REVIEW_LIVE_JS}

  /**
   * The adapters the fragments read the page through: each capability gets the state, handles,
   * and sibling rules it needs, and builds them per call so no fragment owns a second copy.
   */
  function toastDeps() {
    return {
      doc: document,
      win: window,
      barClearance: function (edgeBottom) { return barClearance(placeDeps(), edgeBottom); },
      setTimer: function (callback, ms) { return setTimeout(callback, ms); },
      clearTimer: function (id) { clearTimeout(id); },
      get toastTimer() { return toastTimer; },
      set toastTimer(value) { toastTimer = value; }
    };
  }

  function revealDeps() {
    return {
      doc: document,
      win: window,
      get currentFile() { return currentFile; },
      set currentFile(value) { currentFile = value; },
      get restoring() { return restoring; },
      get expectedScroll() { return expectedScroll; },
      set expectedScroll(value) { expectedScroll = value; },
      get spyFrame() { return spyFrame; },
      set spyFrame(value) { spyFrame = value; },
      paintRail: function () { paintRail(placeDeps()); }
    };
  }

  function viewFileDeps() {
    return {
      doc: document,
      win: window,
      get cursor() { return cursor; },
      get viewFileSeeds() { return viewFileSeeds; },
      cursorAnchor: function () { return cursorAnchor(placeDeps()); }
    };
  }

  function draftsDeps() {
    return {
      doc: document,
      win: window,
      data: data,
      rev: rev,
      DRAFT_KEY: DRAFT_KEY,
      get unplaceableDrafts() { return unplaceableDrafts; },
      set unplaceableDrafts(value) { unplaceableDrafts = value; },
      composer: function (path, line, side, opts) { composer(composerDeps(), path, line, side, opts); },
      paintSend: function () { paintSend(commentsDeps()); },
      paintOrphans: function () { paintOrphans(commentsDeps()); },
      liveFlush: function () { liveFlush(liveDeps()); },
      toast: function (message) { toast(toastDeps(), message); },
      now: function () { return Date.now(); },
      random: function () { return Math.random(); }
    };
  }

  function commentsDeps() {
    return {
      doc: document,
      win: window,
      data: data,
      token: token,
      rev: rev,
      base: base,
      get unplaceableComments() { return unplaceableComments; },
      set unplaceableComments(value) { unplaceableComments = value; },
      get unplaceableDrafts() { return unplaceableDrafts; },
      el: function (tag, className, text) { return el(tag, className, text); },
      postJson: postJson,
      focusCursor: function () { focusCursor(placeDeps()); },
      filtered: function () { filtered(filterDeps()); },
      measureHeads: function () { measureHeads(placeDeps()); },
      paintProgress: function () { paintProgress(filterDeps()); },
      pressComposer: function (path, line, side, opts) { pressComposer(composerDeps(), path, line, side, opts); },
      discardDraft: function (id) { discardDraft(draftsDeps(), id); },
      forgetDraft: function (id) { forgetDraft(draftsDeps(), id); },
      closeComposer: function (wrap) { closeComposer(draftsDeps(), wrap); },
      revealReload: function () { liveBadge.stale(); },
      toast: function (message) { toast(toastDeps(), message); }
    };
  }

  function composerDeps() {
    return {
      doc: document,
      win: window,
      data: data,
      el: function (tag, className, text) { return el(tag, className, text); },
      addComment: function (wrap, text) { addComment(commentsDeps(), wrap, text); },
      post: function (path, payload, done) { return post(commentsDeps(), path, payload, done); },
      staleCheck: function (done) { staleCheck(liveDeps(), done); },
      revealReload: function () { liveBadge.stale(); },
      toast: function (message) { toast(toastDeps(), message); },
      focusCursor: function () { focusCursor(placeDeps()); },
      paintThreads: function () { paintThreads(commentsDeps()); },
      paintChrome: function () { paintChrome(commentsDeps()); },
      paintSend: function () { paintSend(commentsDeps()); },
      selectionSpan: function () { return selectionSpan(placeDeps()); },
      typedComposers: function () { return typedComposers(commentsDeps()); },
      storedDrafts: function () { return storedDrafts(draftsDeps()); },
      newDraftId: function (all) { return newDraftId(draftsDeps(), all); },
      keepDraft: function (span) { keepDraft(draftsDeps(), span); },
      forgetDraft: function (id) { forgetDraft(draftsDeps(), id); },
      closeComposer: function (wrap) { closeComposer(draftsDeps(), wrap); },
      cancelComposer: function (wrap) { cancelComposer(draftsDeps(), wrap); },
      keepTyping: function (event) { keepTyping(draftsDeps(), event); }
    };
  }

  function placeDeps() {
    return {
      doc: document,
      win: window,
      data: data,
      get cursor() { return cursor; },
      set cursor(value) { cursor = value; },
      get anchor() { return anchor; },
      set anchor(value) { anchor = value; },
      get currentFile() { return currentFile; },
      set currentFile(value) { currentFile = value; },
      get anchorNumber() { return anchorNumber; },
      set anchorNumber(value) { anchorNumber = value; },
      get anchorRow() { return anchorRow; },
      set anchorRow(value) { anchorRow = value; },
      get restoring() { return restoring; },
      set restoring(value) { restoring = value; },
      get headObserver() { return headObserver; },
      set headObserver(value) { headObserver = value; },
      createResizeObserver: function (handler) {
        if (typeof ResizeObserver === "undefined") return null;
        return new ResizeObserver(handler);
      },
      reveal: function (row, keep) { reveal(revealDeps(), row, keep); },
      syncViewFile: function () { syncViewFile(viewFileDeps()); },
      fitTail: function () { fitTail(revealDeps()); }
    };
  }

  function filterDeps() {
    return {
      doc: document,
      data: data,
      get cursor() { return cursor; },
      get currentFile() { return currentFile; },
      cursorRow: function () { return cursorRow(placeDeps()); },
      placeCursor: function (path, row, extend, place) { placeCursor(placeDeps(), path, row, extend, place); },
      toast: function (message) { toast(toastDeps(), message); }
    };
  }

  function liveDeps() {
    return {
      doc: document,
      base: base,
      token: token,
      rev: rev,
      live: liveBadge,
      get livePending() { return livePending; },
      set livePending(value) { livePending = value; },
      get liveSettled() { return liveSettled; },
      set liveSettled(value) { liveSettled = value; },
      adoptReview: function (review) { adopt(commentsDeps(), { body: { review: review } }); },
      paintThreads: function () { paintThreads(commentsDeps()); },
      paintChrome: function () { paintChrome(commentsDeps()); },
      paintSendList: function () { paintSendList(composerDeps()); },
      isSendOpen: function () { return !!(window.rvSend && window.rvSend.isOpen()); },
      getJson: getJson,
      liveStream: liveStream
    };
  }

  function keysDeps() {
    return {
      doc: document,
      win: window,
      data: data,
      get cursor() { return cursor; },
      set cursor(value) { cursor = value; },
      get anchor() { return anchor; },
      set anchor(value) { anchor = value; },
      get currentFile() { return currentFile; },
      set currentFile(value) { currentFile = value; },
      keyRows: PAGE_KEYS,
      browseHref: BROWSE_HREF,
      syncSide: function (panel, query) { syncSide(panel, query); },
      codeWrap: function (options) { codeWrap(options); },
      paintSelection: function (focus) { paintSelection(placeDeps(), focus); },
      writePlace: function () { writePlace(placeDeps()); },
      followCursor: function (path, place) { followCursor(placeDeps(), path, place); },
      placeCursor: function (path, row, extend, place) { placeCursor(placeDeps(), path, row, extend, place); },
      moveCursor: function (step, extend) { moveCursor(placeDeps(), step, extend); },
      moveHunk: function (step, inFile) { moveHunk(filterDeps(), step, inFile); },
      clearSelection: function () { clearSelection(placeDeps()); },
      commentOnSelection: function () { commentOnSelection(composerDeps()); },
      openSend: function () { openSend(composerDeps()); },
      closeSend: function () { closeSend(composerDeps()); },
      sendNow: function () { sendNow(composerDeps()); },
      markReviewed: function (path, reviewed) { markReviewed(commentsDeps(), path, reviewed); },
      filtered: function () { filtered(filterDeps()); },
      clearFilter: function () { clearFilter(filterDeps()); },
      cancelComposer: function (wrap) { cancelComposer(draftsDeps(), wrap); },
      toast: function (message) { toast(toastDeps(), message); }
    };
  }

  landWholeLine(viewFileDeps());
  wireKeys(keysDeps());
  startLive(liveDeps());

  // The file the reader is in starts as the one the server marked current.
  var startRail =
    nodeList(document, ".cb-rail-row").filter(function (row) { return row.getAttribute("aria-current") === "true"; })[0] ||
    nodeList(document, ".cb-rail-row")[0];
  if (startRail) currentFile = startRail.getAttribute("data-path");
  measureHeads(placeDeps());
  observeHeads(placeDeps());
  paintThreads(commentsDeps());
  paintChrome(commentsDeps());
  // Drafts before the place: a restored composer is height above the line the hash names, and the
  // reveal measures the viewport it lands in — restoring afterwards would scroll to where the line
  // was before the box opened.
  restoreDrafts(draftsDeps());
  fitTail(revealDeps());
  restorePlace(placeDeps());
  // The view this page is, so the landing re-opens it after a key switch as well as a click (#1640).
  try { localStorage.setItem(${JSON.stringify(VIEW_STORE_KEY)}, "review"); } catch (error) { /* storage refused: the page still reads */ }
  var reviewMain = document.getElementById("rv-main");
  if (reviewMain) reviewMain.addEventListener("scroll", function () { onScroll(revealDeps()); }, { passive: true });
  window.addEventListener("resize", function () { remeasure(placeDeps()); });
  // A hash-only navigation does not reload, and the fragment names no element: without this the
  // browser has nothing to scroll to and the reader stays where they were.
  window.addEventListener("hashchange", function () { restorePlace(placeDeps()); });
__THEME_TOGGLE__
__SEND_DIALOG__
__KEYS_DIALOG__
})();`;

/** The page's script, as the browser receives it. */
export const REVIEW_CLIENT_JS = bundle(reviewFragments());
