/**
 * The review page's client: one script, no build step, assembled here from six fragments.
 *
 * The element builder, the typing test, and the JSON POST come from the kit's runtime, and the
 * page's own code is four capabilities spliced into this one IIFE: the drafts and the comments
 * (`client-drafts.ts`, `client-comments.ts`), the reveal and the place (`client-reveal.ts`,
 * `client-place.ts`), the wiring and keys (`client-keys.ts`), and the stream (`client-live.ts`).
 * It is one closure and not a namespace because the fragments share state — `cursor`,
 * `anchor`, `currentFile`, `restoring`, `expectedScroll` — and a second copy of any of it is
 * what a page split across `window.*` objects always drifts into. The state they share is
 * declared here, below, so no fragment owns a name another reads.
 *
 * The review arrives as the `#rv-data` island, so a comment is written into the document with
 * `textContent` and never as markup. Drafts are this tab's, one per line: an unsent composer's
 * text is kept in sessionStorage against its anchor and the diff it was typed on, so a reload
 * brings back every one whose line is still drawn, and a moved one says where it came from.
 * A write always carries the page's `rev`, never a record's — the server draws the line or not.
 *
 * The fragments are concatenated in load order — drafts, comments, reveal, place, keys, live —
 * because their top-level statements run in that order, and the page's start block is last for
 * the same reason: it is the first thing that reads what the fragments declare.
 */

import { PATH_REF_JS, PLURAL_JS } from "../../../lib/core/text.ts";
import { CLIENT_RUNTIME_JS } from "../../../lib/page/client-script.ts";
import { CLIENT_BASE_JS } from "../../../lib/page/client/base.ts";
import { dialogScript, keysDialogScript } from "../../../lib/page/keys.ts";
import { THEME_TOGGLE_JS } from "../../../lib/page/theme.ts";
import { REVIEW_COMMENTS_JS } from "./client-comments.ts";
import { REVIEW_DRAFTS_JS } from "./client-drafts.ts";
import { REVIEW_KEYS_JS } from "./client-keys.ts";
import { REVIEW_LIVE_JS } from "./client-live.ts";
import { REVIEW_PLACE_JS } from "./client-place.ts";
import { REVIEW_REVEAL_JS } from "./client-reveal.ts";

export const REVIEW_CLIENT_JS = String.raw`(function () {
  "use strict";
${CLIENT_BASE_JS}
${CLIENT_RUNTIME_JS}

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

  function byId(id) { return document.getElementById(id); }
  function nodeList(selector) { return Array.prototype.slice.call(document.querySelectorAll(selector)); }
  function sections() { return nodeList(".rv-file"); }
  function sectionFor(path) {
    return sections().filter(function (section) { return section.getAttribute("data-path") === path; })[0] || null;
  }
  function railFor(path) {
    var rows = nodeList(".rv-rail");
    return rows.filter(function (row) { return row.getAttribute("data-path") === path; })[0] || null;
  }
  function rowFor(path, line, side) {
    var section = sectionFor(path);
    if (!section) return null;
    var rows = section.querySelectorAll(".bf-diff-line");
    for (var index = 0; index < rows.length; index++) {
      var numbers = rows[index].querySelectorAll(".browse-diff-no");
      var wanted = side === "old" ? numbers[0] : numbers[1];
      if (wanted && wanted.textContent.trim() === String(line)) return rows[index];
    }
    return null;
  }
  function drafts() { return (data.comments || []).filter(function (c) { return c.state === "draft"; }); }
  function reviewedSet() { return new Set(data.reviewed || []); }
  function commentsFor(path) { return (data.comments || []).filter(function (c) { return c.rel === path; }); }
  function stateOf(path) {
    if (reviewedSet().has(path)) return "reviewed";
    return commentsFor(path).length > 0 ? "commented" : "new";
  }
  function stateWord(state) {
    if (state === "reviewed") return "marked reviewed";
    // A file without a comment is not "unread": the page cannot know that.
    return "no comment";
  }
  /**
   * What a row says about itself on its title, where the visible line no longer says it.
   *
   * The same rule as page.ts's railNote: the count if there is one, then the state where the
   * count leaves it unsaid. Two copies because the client is a spliced body and cannot import —
   * stateWord and plural are already split the same way, and the markup case and the browser case
   * hold the two to one answer (#817).
   */
  function railNote(path) {
    var count = commentsFor(path).length;
    var state = stateOf(path);
    if (count === 0) return stateWord(state);
    return plural(count, "comment") + (state === "reviewed" ? ", marked reviewed" : "");
  }
  function splitPath(path) {
    var cut = path.lastIndexOf("/");
    return cut < 0 ? { dir: "", name: path } : { dir: path.slice(0, cut), name: path.slice(cut + 1) };
  }
  // The counted noun is lib/format.ts's body, spliced by the module that carries it to a page — board
  // reads the same constant — so the page cannot count differently from the notice it sends.
${PLURAL_JS}
  // A comment's reference is lib/format.ts's own body, spliced rather than copied, so the bar, the
  // send dialog and a thread label print what the notice and the comments tool print.
${PATH_REF_JS}

  function toast(message) {
    var el = byId("rv-toast");
    if (!el) return;
    // The bar owns the bottom slot while it is open, so a toast shown then sits above it. The
    // clearance is the bar's own measurement, shared with the diff's inset (#930); a closed bar
    // answers 0 and leaves the sheet's 64px alone.
    var clearance = barClearance(window.innerHeight);
    el.style.bottom = clearance > 0 ? clearance + "px" : "";
    el.textContent = message;
    el.setAttribute("data-open", "true");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.setAttribute("data-open", "false"); }, 3200);
  }

${REVIEW_DRAFTS_JS}
${REVIEW_COMMENTS_JS}
${REVIEW_REVEAL_JS}
${REVIEW_PLACE_JS}
${REVIEW_KEYS_JS}
${REVIEW_LIVE_JS}

  // The file the reader is in starts as the one the server marked current.
  var startRail =
    nodeList(".rv-rail").filter(function (row) { return row.getAttribute("aria-current") === "true"; })[0] ||
    nodeList(".rv-rail")[0];
  if (startRail) currentFile = startRail.getAttribute("data-path");
  measureHeads();
  observeHeads();
  paintThreads();
  paintChrome();
  // Drafts before the place: a restored composer is height above the line the hash names, and the
  // reveal measures the viewport it lands in — restoring afterwards would scroll to where the line
  // was before the box opened.
  restoreDrafts();
  fitTail();
  restorePlace();
  var reviewMain = byId("rv-main");
  if (reviewMain) reviewMain.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", remeasure);
  // A hash-only navigation does not reload, and the fragment names no element: without this the
  // browser has nothing to scroll to and the reader stays where they were.
  window.addEventListener("hashchange", restorePlace);
${THEME_TOGGLE_JS}
${dialogScript({ dialogId: "rv-send-dialog", closeId: "rv-send-close", globalName: "rvSend" })}
${keysDialogScript("keys-open")}
})();`;
