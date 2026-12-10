/**
 * The file view's own script: the page's stream, the wrap control, the theme toggle, the row the
 * address lands on, and the two keys those controls owe.
 *
 * Served at {@link FILE_CLIENT_JS_PATH} and loaded with `src`, because the page's CSP is
 * `script-src 'self'` and refuses an inline one. The review page's client cannot come along:
 * its comment, place and send wiring belongs to a page that writes, and this one only reads.
 *
 * The stream is the point. A review's lifetime is its page's streams, so a tab that shows a
 * file without attaching one looks to the mount exactly like a tab that left — the closed-tab
 * grace runs out and the review is gone. The file view is the same page in the same tab, so it
 * attaches the page's own stream from the address and holds the review open. It paints nothing
 * from it: what a frame means is the diff page's business, and a page with nothing to say is
 * why `words` is a seam.
 *
 * Three shared bodies, spliced: `pageBase`, the `liveStream` client (one stream implementation
 * for every page, not a second `EventSource`), and the theme toggle. Each guard is its own, so
 * a page without a token, without a diff or without the button is still safe.
 */

import { pageSource } from "../../../../lib/base/text.ts";
import { bundle, type Fragment } from "../../../../lib/surface/page/bundle.ts";
import { CLIENT_BASE_JS } from "../../../../lib/surface/page/client/base.ts";
import { liveStream, next } from "../../../../lib/surface/stream/client.ts";
import { THEME_TOGGLE_JS } from "../../../../lib/surface/page/theme.ts";
import { CODE_WRAP_JS } from "../wrap.ts";

/** Where the file view's script is served, beside the shared theme restore. */
export const FILE_CLIENT_JS_PATH = "/file.js";

/**
 * The file view's script.
 *
 * A comment inside this body is prose without backticks: they would end the template. The
 * splice helpers are `pageSource`ed, so no annotation or replacement pattern may survive into
 * the string — the bodies are the shared ones, and this file contributes none.
 */
/**
 * The page's fragments: its own body, and the four kit pieces spliced into its closure.
 *
 * `liveStream` reads `next`, and both are spliced inside the page's IIFE rather than beside
 * it, so `bundle()` refuses a file view whose stream lost the table it folds through — the
 * failure that looks like a working page until the first frame is missed.
 */
export function fileFragments(): Fragment[] {
	return [
		{ name: "base", provides: ["pageBase"], source: CLIENT_BASE_JS, into: { host: "file", at: "__CLIENT_BASE__" } },
		{
			name: "streamNext",
			provides: ["next"],
			source: pageSource(next),
			into: { host: "file", at: "__NEXT__" },
		},
		{
			name: "liveStream",
			provides: ["liveStream"],
			needs: ["next"],
			source: pageSource(liveStream),
			into: { host: "file", at: "__LIVE_STREAM__" },
		},
		{
			name: "codeWrap",
			provides: ["codeWrap"],
			source: CODE_WRAP_JS,
			into: { host: "file", at: "__CODE_WRAP__" },
		},
		{ name: "theme", provides: [], source: THEME_TOGGLE_JS, into: { host: "file", at: "__THEME_TOGGLE__" } },
		{ name: "file", provides: [], needs: ["pageBase", "codeWrap", "next", "liveStream"], source: fileSource },
	];
}

const fileSource = `(function () {
__CLIENT_BASE__
__NEXT__
__LIVE_STREAM__
__CODE_WRAP__
  var params = new URLSearchParams(location.search);
  var token = params.get("token") || "";
  if (token !== "") {
    liveStream({
      url: pageBase() + "/events",
      token: token,
      words: function () {},
      frame: function () {},
    });
  }

  var button = document.getElementById("rv-wrap");
  // The server drew the mode the page was rendered in, so the button starts on the panel's own
  // answer. This page keeps no stored choice: one reader's file route cannot speak for the browse
  // page, and the browse page's key is its own (browse-wrap).
  codeWrap({ button: button, panels: document.querySelectorAll("pre.bf-code") });
  /**
   * Land on the line the address named: that row is marked, and brought where the reader can see it.
   *
   * A mark left off-screen is the same as no mark, so the browser does the scrolling rather than this
   * script: a short file scrolls its panel and a long one scrolls the document, and which of the two a
   * page needs is its own geometry, not a guess to hard-code.
   */
  var at = Number(params.get("line") || "");
  var rows = document.querySelectorAll("pre.bf-code .bf-code__line");
  if (at > 0 && at <= rows.length) {
    var row = rows[at - 1];
    row.setAttribute("data-at", "true");
    if (row.scrollIntoView) row.scrollIntoView({ block: "center" });
  }

  /** Whether the event came from something a reader types into, which owns its own keys. */
  function inField(node) {
    var tag = node && node.tagName ? node.tagName.toLowerCase() : "";
    return tag === "input" || tag === "textarea" || tag === "select" || (!!node && node.isContentEditable === true);
  }

  // Two keys, because the page draws a wrap button and a way back: a control a reader can only reach
  // with a mouse is half a control. Escape loads the review's own address rather than history.back(),
  // because a pasted link has no history behind it and the address the page names is the page to be on.
  document.addEventListener("keydown", function (event) {
    if (event.metaKey || event.ctrlKey || event.altKey || inField(event.target)) return;
    if (event.key === "w") {
      if (button) button.click();
      return;
    }
    if (event.key === "Escape") {
      var back = document.getElementById("rv-back");
      if (back) location.href = back.getAttribute("href");
    }
  });

  __THEME_TOGGLE__
})();`;

/** The script the file view serves. */
export const FILE_CLIENT_JS = bundle(fileFragments());
