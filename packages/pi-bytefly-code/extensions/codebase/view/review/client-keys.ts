/**
 * The review page's wiring: the controls, the two document handlers, and the keys.
 *
 * A fragment of the same IIFE `client.ts` ships — `REVIEW_KEYS_JS` is interpolated into
 * `REVIEW_CLIENT_JS` after the comments and the place, because a fragment's top-level
 * statements run in the order they are concatenated and the page's start block is last.
 * Nothing here owns state: every handler calls a function one of the two fragments above
 * declares, and the keys only decide which of them a key press means.
 */
import { keysClientJs } from "../../shell/keys.ts";
import { BROWSE, switchHref } from "../../shell/views.ts";
export const REVIEW_KEYS_JS = String.raw`  // The rail folds below this page's own width, as the tree does, so the diff keeps the height the
  // band would spend and the summary is where a reader opens it.
  syncSide(
    document.querySelector("details.bf-app__sidebar"),
    window.matchMedia ? window.matchMedia("(max-width: " + data.narrow + "px)") : null
  );

  // The page wraps below the fold whatever the button said, so the button speaks for the diff and
  // not for itself (#814): it starts pressed there, and only the reader's own press crosses over.
  codeWrap({
    button: byId("rv-wrap"),
    panels: nodeList(".rv-diff"),
    store: {
      get: function (key) {
        try { return window.localStorage.getItem(key); } catch (error) { return null; }
      },
      set: function (key, value) {
        try { window.localStorage.setItem(key, value); } catch (error) { /* private mode */ }
      }
    },
    key: "review-wrap",
    narrow: window.matchMedia("(max-width: " + data.narrow + "px)"),
  });

  var reloadHint = byId("reload-hint");
  if (reloadHint) reloadHint.addEventListener("click", function () { window.location.reload(); });

  byId("cb-filter").addEventListener("input", filtered);
  byId("cb-filter").addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    // Inside the field, Escape is the field's: clear both halves and leave the field.
    event.stopPropagation();
    byId("cb-filter").value = "";
    pressView(false);
    filtered();
    byId("cb-filter").blur();
  });
  // The rail's narrowing is one fact with two halves, so one press pair owns both segments. The
  // strip is the shell's, and its items are named from the strip's id.
  function pressView(only) {
    byId("cb-filter-mode-all").setAttribute("aria-pressed", String(!only));
    byId("cb-filter-mode-commented").setAttribute("aria-pressed", String(only));
  }
  byId("cb-filter-mode-all").addEventListener("click", function () { pressView(false); filtered(); });
  byId("cb-filter-mode-commented").addEventListener("click", function () { pressView(true); filtered(); });
  byId("rv-rail-clear").addEventListener("click", clearFilter);
  byId("rv-filter-clear").addEventListener("click", clearFilter);
  byId("rv-copy").addEventListener("click", function () {
    // The one reference body the bar, a thread and the dialog print, so an old-side line and a span
    // copy the anchor the page itself would name — never a hand-joined rel:line.
    var text = (data.comments || [])
      .map(function (comment) {
        var ref = pathRef(comment.rel, comment.line, comment.endLine, comment.side === "old" ? "old" : undefined);
        return ref + "\n" + comment.body;
      })
      .join("\n\n");
    var done = function () { toast(text ? "Copied every comment as Markdown" : "No comments yet"); };
    try { navigator.clipboard.writeText(text || "no comments yet").then(done, done); } catch (error) { toast("The clipboard is blocked here"); }
  });
  byId("rv-send").addEventListener("click", openSend);
  byId("rv-send-cancel").addEventListener("click", closeSend);
  byId("rv-send-confirm").addEventListener("click", sendNow);
  byId("rv-sel-clear").addEventListener("click", clearSelection);
  byId("rv-sel-comment").addEventListener("click", commentOnSelection);
  byId("rv-sel-copy").addEventListener("click", function () {
    var ref = byId("rv-selbar-ref").getAttribute("data-ref");
    var done = function () { toast("Copied " + ref); };
    try { navigator.clipboard.writeText(ref).then(done, done); } catch (error) { toast(ref); }
  });

  document.addEventListener("click", function (event) {
    var gutter = event.target.closest ? event.target.closest(".browse-diff-no") : null;
    if (gutter) {
      // A click on a gutter is a selection: the row it belongs to becomes the cursor.
      var section = gutter.closest(".rv-file");
      var path = section.getAttribute("data-path");
      var row = gutter.closest(".bf-diff-line");
      var index = numberedRows(section).indexOf(row);
      if (index < 0) return;
      if (event.shiftKey && cursor && cursor.path === path) {
        anchor = anchor && anchor.path === path ? anchor : { path: path, row: cursor.row };
        cursor = { path: path, row: index };
        currentFile = path;
        followCursor(path);
      } else {
        placeCursor(path, index, false);
      }
      return;
    }
    var reviewed = event.target.closest ? event.target.closest("[data-reviewed]") : null;
    if (reviewed) {
      markReviewed(reviewed.getAttribute("data-reviewed"), reviewed.checked);
      return;
    }
    var rail = event.target.closest ? event.target.closest(".cb-rail-row") : null;
    if (rail) {
      // The rail navigates: it says which file the reader is in and drops the line cursor, so
      // no bar opens and no line is invented. The anchor's own jump does the scrolling.
      currentFile = rail.getAttribute("data-path");
      cursor = null;
      anchor = null;
      paintSelection(false);
      writePlace();
    }
  });

  /** Enter acts on the cursor only when the page or a diff row has focus, never on a control. */
  function actsOnCursor(target) {
    if (!target || target === document.body) return true;
    if (target.id === "rv-main") return true;
    return !!(target.classList && target.classList.contains("bf-diff-line"));
  }

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      // The kit's dialog script owns Escape while the send dialog is open: its capture listener
      // closes, restores the opener and stops propagation, so this handler never sees that layer.
      // The composer Escape closes is the one the focus is in: with one per line, closing them all
      // would take text the reviewer was not done writing. The textarea itself stops the event, so
      // this branch is the Save and Cancel buttons' own.
      var inComposer = document.activeElement && document.activeElement.closest ? document.activeElement.closest(".rv-compose") : null;
      if (inComposer) { cancelComposer(inComposer); return; }
      var filter = byId("cb-filter");
      if (document.activeElement === filter || filter.value !== "") {
        filter.value = "";
        pressView(false);
        filtered();
        filter.blur();
        return;
      }
      clearSelection();
      return;
    }
    if (typing(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
    // A dialog owns the keyboard. The send dialog's own Escape and Tab are the kit's, and no
    // content key acts behind its scrim — the sheet is the layer under it, so "?" is its toggle
    // and every other key waits for it to close.
    if (window.rvSend && window.rvSend.isOpen()) return;
    if (event.key === "?") { event.preventDefault(); if (window.bfKeys) window.bfKeys.toggle(); return; }
    if (window.bfKeys && window.bfKeys.isOpen()) return;
    // The map, and where the switch leads: the one vocabulary this handler reads. A key that is
    // not in the map is a key the page does not have.
    var action = pageKeyAction(event);
    if (action === "filter") { event.preventDefault(); byId("cb-filter").focus(); return; }
    if (action === "wrap") {
      // A whole file draws no wrap button — the panel is wrapped and there is no diff to speak for — so
      // the key has nothing to press there rather than a null to throw through.
      var wrapToggle = byId("rv-wrap");
      if (wrapToggle) wrapToggle.click();
      return;
    }
    // The arrows are the same moves as j and k, and the sheet prints the letters: an alias is the
    // page's own, not a second row in the map.
    if (action === "next-line" || event.key === "ArrowDown") { event.preventDefault(); moveCursor(1, event.shiftKey); return; }
    if (action === "previous-line" || event.key === "ArrowUp") { event.preventDefault(); moveCursor(-1, event.shiftKey); return; }
    if (action === "next-hunk") { moveHunk(1, false); return; }
    if (action === "previous-hunk") { moveHunk(-1, false); return; }
    if (action === "next-commented") { moveHunk(1, true); return; }
    if (action === "previous-commented") { moveHunk(-1, true); return; }
    if (action === "view-browse") { event.preventDefault(); window.location.assign(BROWSE_HREF); return; }
    if (action === "reload") { event.preventDefault(); window.location.reload(); return; }
    // Enter is the page's own: it acts on the cursor and is not a key the sheet prints.
    if (event.key === "Enter" && cursor && actsOnCursor(event.target)) {
      event.preventDefault();
      commentOnSelection();
      return;
    }
    if (action === "comment" && cursor) {
      event.preventDefault();
      commentOnSelection();
      return;
    }
    if (action === "mark-reviewed") {
      var marked = currentFile || (cursor && cursor.path);
      if (marked) markReviewed(marked, !reviewedSet().has(marked));
      return;
    }
    if (action === "whole-file") {
      event.preventDefault();
      followMode();
      return;
    }
  });

  /**
   * v, as the head's own link spells it: the mode, followed rather than rebuilt.
   *
   * The head draws the act — "whole file" while the pane draws a diff, "diff" while it draws the whole
   * file — and syncViewFile keeps the first on the cursor's line. So the key follows that link: one
   * builder of the address, and both doors land on the same place.
   */
  function followMode() {
    var at = currentFile || (cursor && cursor.path);
    var found = sections();
    for (var i = 0; i < found.length; i += 1) {
      if (at && found[i].getAttribute("data-path") !== at) continue;
      var link = found[i].querySelector(".rv-file__acts a[data-mode]");
      if (link) window.location.assign(link.getAttribute("href"));
      return;
    }
  }
`;

/** The map and the switch's address, spliced ahead of the handler that reads them. */
const REVIEW_KEYS_PRELUDE = `${keysClientJs("review")}\n  var BROWSE_HREF = ${JSON.stringify(switchHref(BROWSE))};`;

export const REVIEW_KEYS_CLIENT_JS = REVIEW_KEYS_JS.replace(
	'  document.addEventListener("keydown", function (event) {',
	`${REVIEW_KEYS_PRELUDE}\n  document.addEventListener("keydown", function (event) {`,
);
