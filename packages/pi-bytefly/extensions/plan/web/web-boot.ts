/**
 * What the review page attaches, and the order it starts in.
 *
 * The tail of the client template `web-client.ts` ships: `WEB_BOOT_JS` is interpolated into
 * `REVIEW_CLIENT_JS` after the adapters and the one repaint, so every rule and every handler
 * it names is already defined. It attaches the two dialogs and their buttons — approve and the
 * one Save and Back to Pi share — remembers the selection a rail button would collapse, wires
 * the keys sheet and the reader's shortcut switch, the key and view listeners, the reload chip,
 * the live stream, and the theme toggle; then at boot it restores the draft, folds the sections
 * list and the row's quieter actions on their narrow widths, and paints the frame, reopening
 * the composer a reload left holding text.
 *
 * The order is the page's: the dialogs open before anything attaches to them, the stream
 * starts before the first paint reads its state, and the folds run once, here, so a repaint
 * never closes one a reader opened.
 */

import { dialogScript, keysDialogScript } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { WEB_CONFIRM_JS } from "./web-confirm.ts";
import { MORE_ACTIONS_MAX, PLAN_COLLAPSE_MAX } from "./web-page.ts";

export const WEB_BOOT_JS = String.raw`  // Approving runs the plan and cannot be undone from the page, so the header
  // button and the a key open the confirmation instead of posting. The dialog
  // script is the same one the shortcut sheet uses: native modal, Esc, focus back
  // on whatever opened it.
  ${dialogScript({ dialogId: "approve-dialog", closeId: "approve-cancel", globalName: "bfApprove" })}
  var approveDialog = document.getElementById("approve-dialog");

  function askApprove() {
    if (saved || approved || closed) return;
    if (confirmNoDraft()) return;
    if (!approveDialog || !window.bfApprove) { approve(); return; }
    window.bfApprove.open();
  }
  function confirmApprove() {
    if (window.bfApprove) window.bfApprove.close();
    approve();
  }
  if (approveButton) approveButton.addEventListener("click", askApprove);
  var approveConfirm = document.getElementById("approve-confirm");
  if (approveConfirm) approveConfirm.addEventListener("click", confirmApprove);

  // Save and Back to Pi share one confirmation: the review has comments the file does not
  // have, and the action they end would drop them. The words and the action behind the
  // accept button change; the dialog runtime, its focus containment and the Esc are the shared one.
  ${dialogScript({ dialogId: "confirm-dialog", closeId: "confirm-cancel", globalName: "bfConfirm" })}
  var confirmDialog = document.getElementById("confirm-dialog");
  var confirmTitle = document.getElementById("confirm-title");
  var confirmBody = document.getElementById("confirm-body");
  var confirmAccept = document.getElementById("confirm-accept");

  // Refine is a door of its own — the fourth beside approve, save and back — so it opens a dialog
  // rather than the composer: a direction is the round's words, not a note filed under a block.
  ${dialogScript({ dialogId: "refine-dialog", closeId: "refine-cancel", globalName: "bfRefine" })}

${WEB_CONFIRM_JS}

  // Remember a selection made inside a block so clicking the rail button can
  // still quote it after the button press has collapsed the selection.
  document.addEventListener("mouseup", function (event) {
    rememberSelection(event.target, {
      planEl: planEl,
      settled: function () { return saved || approved || closed; },
      selectionIn: selectionIn,
      setPending: function (quote) { pendingQuote = quote; },
    });
  });

  // The sheet's own wiring — trigger, close button, backdrop, initial focus, and Esc —
  // is shared with browse; the page keeps only its own keymap.
  ${keysDialogScript("keys-open")}

  // The reader's own switch, in the sheet that documents the keys: a checkbox, persisted for
  // this browser, that makes the single keys inert while the buttons, Escape, and ? stay.
  var shortcutsToggle = null;
  var shortcutsList = null;

  function applyShortcuts() {
    if (shortcutsToggle) shortcutsToggle.checked = shortcutsOn;
    if (shortcutsList) shortcutsList.classList.toggle("bf-keys--off", !shortcutsOn);
    var controls = document.querySelectorAll("[data-keyshortcut]");
    for (var i = 0; i < controls.length; i++) {
      var control = controls[i];
      var key = control.getAttribute("data-keyshortcut");
      if (shortcutsOn) control.setAttribute("aria-keyshortcuts", key);
      else control.removeAttribute("aria-keyshortcuts");
    }
  }

  function setShortcuts(on) {
    shortcutsOn = on;
    try { window.localStorage.setItem("bf-review-shortcuts", on ? "on" : "off"); } catch (error) {}
    applyShortcuts();
  }

  function setupShortcuts() {
    var stored = null;
    try { stored = window.localStorage.getItem("bf-review-shortcuts"); } catch (error) { stored = null; }
    shortcutsOn = stored !== "off";
    var panel = document.querySelector("#keys-dialog .bf-dialog__panel");
    shortcutsList = document.querySelector("#keys-dialog .bf-keys");
    if (panel && !document.getElementById("shortcuts-toggle")) {
      var row = el("label", "bf-keys__toggle");
      shortcutsToggle = el("input");
      shortcutsToggle.type = "checkbox";
      shortcutsToggle.id = "shortcuts-toggle";
      shortcutsToggle.checked = shortcutsOn;
      shortcutsToggle.addEventListener("change", function () {
        setShortcuts(shortcutsToggle.checked);
        setStatus(shortcutsToggle.checked ? "Keyboard shortcuts on." : "Keyboard shortcuts off.");
      });
      row.appendChild(shortcutsToggle);
      row.appendChild(el("span", "", "Keyboard shortcuts"));
      panel.appendChild(row);
    }
    applyShortcuts();
  }

  /**
   * Refine the whole plan: the dialog every other door has, and the only one that asks for words.
   *
   * A direction is the page's own answer rather than a note, so this opens the refine dialog the row
   * and the r key share: the round's verbs are approve, refine and save. The words it carries are the
   * round's refinement, and the comments the reader typed on the way are settled first.
   */
  function askRefine() {
    if (saved || approved || closed) return;
    if (confirmNoDraft()) return;
    var dialog = document.getElementById("refine-dialog");
    var field = document.getElementById("refine-text");
    if (!dialog || !window.bfRefine) { postRefine(); return; }
    if (field) field.value = "";
    window.bfRefine.open();
  }

  /** The dialog's submit: nothing typed is not a direction, so it stays open and says so. */
  function confirmRefine() {
    var field = document.getElementById("refine-text");
    var words = field ? String(field.value || "").replace(/\s+/g, " ").trim() : "";
    if (words === "") { setStatus("Type what should change.", "error"); if (field) field.focus(); return; }
    if (window.bfRefine) window.bfRefine.close();
    postRefine(words);
  }
  if (refineButton) refineButton.addEventListener("click", askRefine);
  var refineSend = document.getElementById("refine-send");
  if (refineSend) refineSend.addEventListener("click", confirmRefine);
  // The field's own Enter is a newline, so the submit is the button and "the reader meant to send"
  // is a click or a modifier the browser keeps out of the keymap.

  /**
   * What a key may do, built where the state and the handlers are.
   *
   * The listener below stays in the bundle with the rest of the wiring; the map of key to
   * action is web-keys.ts, which is the part with a rule to it.
   */
  function keyActions() {
    return {
      role: role,
      composerOpen: function () { return !!(planEl && (planEl.ownerDocument || planEl).querySelector(".bf-composer")); },
      closeComposer: closeOpenComposer,
      editOpen: function () { return editingCard(planEl); },
      closeEdit: closeOpenEdit,
      modalOpen: function () {
        return !!((window.bfApprove && window.bfApprove.isOpen()) ||
          (window.bfConfirm && window.bfConfirm.isOpen()) ||
          (window.bfRefine && window.bfRefine.isOpen()));
      },
      shortcutsOn: function () { return shortcutsOn; },
      cancel: askCancel,
      sheetOpen: function () { return window.bfKeys.isOpen(); },
      toggleSheet: function () { window.bfKeys.toggle(); },
      moveActive: function (delta) {
        var list = blockElements(planEl);
        var next = moveActive(planEl, activeIndex, delta);
        if (next === null) return;
        activeIndex = next;
        // The wash is the mark and the scroll is the place on screen; the keyboard and the quiet
        // region are the reader's, which a step used to leave behind (#1723).
        placeReader(list[next], next, list.length);
      },
      moveComment: moveComment,
      cycleView: cycleView,
      commentOnActive: function () { activeIndex = commentOnActive(composer(), activeIndex, blocks()); },
      askRefine: askRefine,
      askApprove: askApprove,
      save: askSave,
      hasSaveControl: function () { return !!saveButton; },
      hasApproveControl: function () { return !!approveButton; },
      typing: typing,
    };
  }

  // On paper the plan is the whole document and the column is gone, so each thread is drawn under its
  // own block for the print job and taken away when it ends. Both are the page's, not the printer's:
  // the copy is a clone of the drawn card, so nothing is rendered twice.
  window.addEventListener("beforeprint", printThreads);
  window.addEventListener("afterprint", unprintThreads);

  // A note from the notes column's own control: the reading line decides which block it is about,
  // which is the same door the key takes. A viewer's page is served no button, so nothing is bound.
  var noteAdd = document.getElementById("note-add");
  if (noteAdd) {
    noteAdd.addEventListener("click", function () {
      activeIndex = commentOnActive(composer(), activeIndex, blocks());
    });
  }

  var viewButtons = document.querySelectorAll("[data-value]");
  for (var v = 0; v < viewButtons.length; v++) {
    viewButtons[v].addEventListener("click", function (event) {
      var next = event.target && event.target.getAttribute ? event.target.getAttribute("data-value") : null;
      if (next !== "all" && next !== "changed" && next !== "comments") return;
      // The filter repaints the document, which closes the composer: a half-written
      // comment would go with it, so the click refuses the way the ways off the page do.
      if (confirmNoDraft()) return;
      view = next;
      renderAll();
    });
  }

  document.addEventListener("keydown", function (event) {
    handleKey(event, keyActions());
  });

  // A closed tab is detected by the stream below: the server sees the last
  // client go away and cancels after a grace period, and a reload reconnects
  // inside it. A beacon here would cancel the review on every reload, including
  // the reload a 409 offers.

  // The one reload control both stale reasons offer (a conflict, or a stream that has gone)
  // is the kit's chip, so the page wires it here rather than building a button of its own.
  if (reloadEl) reloadEl.addEventListener("click", function () { window.location.reload(); });

  // The stream's job is noticing a closed tab and saying whether this page is still true; it
  // never writes. One state machine for every served page, and this page's words for it —
  // which is also why the kit closes it as the page leaves, and this page does not.
  stream = liveStream({
    url: pageBase() + "/events",
    token: token,
    words: function (state) { liveState = state; updateState(); },
    frame: refreshFromServer,
    // A drop is a hole in what this page was told: the frames sent while the tab slept, lost
    // its network, or sat in the background landed nowhere, so a stream that comes back asks
    // for one re-read rather than leaving the chip live over a document nobody sent.
    sync: catchUp,
  });

  ${THEME_TOGGLE_JS}

  // A reload during a review keeps this tab's unsaved work: the comments it added
  // and the composer it was typing into, which needs the blocks rendered first. A viewer
  // writes nothing, so it has no draft to keep and none to restore.
  var restoredTyping = role === "viewer" ? undefined : restoreDraft();
  // Two folds, at boot only: the sections list under the shell's band width — the switch and its
  // count sit above it, so a reader keeps the filter — and the row's quieter actions on a phone.
  // A reader who opens either afterwards is not fought by a repaint, and one who shrinks the
  // window keeps what they had; that trade is the reason this runs once and not on every resize.
  var folds = { "review-sections": ${PLAN_COLLAPSE_MAX}, "review-more": ${MORE_ACTIONS_MAX} };
  for (var foldId in folds) {
    var fold = document.getElementById(foldId);
    if (fold && window.matchMedia && window.matchMedia("(max-width:" + folds[foldId] + "px)").matches) fold.open = false;
  }
  setupShortcuts();
  // The plan's scroll is the column's position: one drive per frame follows it, and a stacked column
  // (a phone) is a row of its own that scrolls itself, so the drive is a guarded no-op there.
  var columnFrame = 0;
  if (planEl) {
    planEl.addEventListener("scroll", function () {
      if (columnFrame) return;
      columnFrame = window.requestAnimationFrame(function () {
        columnFrame = 0;
        syncColumn(planEl, notesList);
        // The card is placed from its words' viewport position, so a scroll moves them out from
        // under it: the frame that drives the column puts the card back where they are.
        repositionComposer();
      });
    });
  }
  // A reshaped window changes every distance the column was placed by, and a font that lands after
  // the first paint moves the blocks: both owe a measure, and the drive after it.
  function remeasure() {
    measurePads(planEl, notesList);
    syncColumn(planEl, notesList);
  }
  window.addEventListener("resize", remeasure);
  window.addEventListener("load", remeasure);
  // The band and the notes drawer are exclusive at this width: opening the fold hides the column, so a
  // view switched from the fold's own head is measured against a display:none box. Shutting the fold
  // brings the column back with the pads of nothing, so the toggle owes the measure a resize does.
  var sectionsFold = document.getElementById("review-sections");
  if (sectionsFold) sectionsFold.addEventListener("toggle", remeasure);
  // A card a focus move asks for may sit below the fold: a wheel here is the plan's (below), but a
  // focus is not a wheel, so the focus is what brings the card into the box — overflow hidden is
  // still scrollable in script — and the plan's next scroll takes the box back.
  if (notesList) {
    notesList.addEventListener("focusin", function (event) {
      var target = event.target;
      var card = target && target.closest ? target.closest(".bf-comment") : null;
      if (!card) return;
      var box = notesList.getBoundingClientRect();
      var own = card.getBoundingClientRect();
      if (own.top >= box.top && own.bottom <= box.bottom) return;
      var range = Math.max(0, notesList.scrollHeight - notesList.clientHeight);
      var next = Math.max(0, Math.min(notesList.scrollTop + own.top - box.top - 8, range));
      if (next !== notesList.scrollTop) notesList.scrollTop = next;
    });
    // The column has no scroll of its own beside the pane — the plan's scroll is its position — so a
    // wheel over the list is the plan's wheel, and the scroll listener above carries the column with
    // it. Stacked, the box is a row that scrolls itself, and a control in it keeps its own wheel.
    if (planEl) {
      notesList.addEventListener(
        "wheel",
        function (event) {
          var target = event.target;
          if (target && target.closest && target.closest("textarea, input, select")) return;
          if (event.ctrlKey || !besidePane(planEl, notesList)) return;
          event.preventDefault();
          var step = event.deltaY;
          if (event.deltaMode === 1) step *= 16;
          else if (event.deltaMode === 2) step *= planEl.clientHeight;
          planEl.scrollTop += step;
        },
        { passive: false },
      );
    }
  }
  renderAll();
  // The chain is read after the first paint, because a page with no revision to compare is the page
  // every reader gets and a request per load should not delay it.
  loadRevisions();
  if (role !== "viewer")
    reopenComposer(composer(), restoredTyping, { saved: saved, approved: approved, closed: closed }, blocks());`;
