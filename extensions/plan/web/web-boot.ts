/**
 * What the review page attaches, and the order it starts in.
 *
 * The tail of the client template `web-client.ts` ships: `WEB_BOOT_JS` is interpolated into
 * `REVIEW_CLIENT_JS` after the adapters and the one repaint, so every rule and every handler
 * it names is already defined. It attaches the four dialogs and their buttons — approve, the
 * one Save, Post and Back to Pi share, share, and name — remembers the selection a rail button
 * would collapse, wires the keys sheet and the reader's shortcut switch, the key and view
 * listeners, the reload chip, the live stream, and the theme toggle; then at boot it restores
 * the draft, folds the sections list and the row's quieter actions on their narrow widths, and
 * paints the name and the frame, reopening the composer a reload left holding text.
 *
 * The order is the page's: the dialogs open before anything attaches to them, the stream
 * starts before the first paint reads its state, and the folds run once, here, so a repaint
 * never closes one a reader opened.
 */

import { dialogScript, keysDialogScript } from "../../../lib/surface/page/keys.ts";
import { THEME_TOGGLE_JS } from "../../../lib/surface/page/theme.ts";
import { WEB_CONFIRM_JS } from "./web-confirm.ts";
import { MORE_ACTIONS_MAX, PLAN_COLLAPSE_MAX } from "./web-page.ts";

export const WEB_BOOT_JS = String.raw`  // Approving runs the plan and cannot be undone from the page, so the header
  // button and the a key open the confirmation instead of posting. The dialog
  // script is the same one the shortcut sheet uses: Tab trapped, Esc, focus back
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

  // Save, Post and Back to Pi share one confirmation: the review has comments the file does
  // not have, and the action they end would drop them. The words and the action behind the
  // accept button change; the dialog runtime, the Tab trap and the Esc are the shared one.
  ${dialogScript({ dialogId: "confirm-dialog", closeId: "confirm-cancel", globalName: "bfConfirm" })}
  var confirmDialog = document.getElementById("confirm-dialog");
  var confirmTitle = document.getElementById("confirm-title");
  var confirmBody = document.getElementById("confirm-body");
  var confirmAccept = document.getElementById("confirm-accept");

${WEB_CONFIRM_JS}

  // The share and name dialogs. The fragment above holds their behaviour; this
  // is the wiring, which needs the page's own element handles.
  var shareButton = document.getElementById("share");
  var shareDialogNode = document.getElementById("share-dialog");
  var shareLinksEl = document.getElementById("share-links");
  var shareQrEl = document.getElementById("share-qr");
  var shareStop = document.getElementById("share-stop");
  var shareNew = document.getElementById("share-new");
  var shareNote = document.getElementById("share-note");
  var nameButton = document.getElementById("reviewer-name");
  var nameInput = document.getElementById("name-input");

  if (shareButton) shareButton.addEventListener("click", shareNow);
  if (shareStop) shareStop.addEventListener("click", stopSharing);
  if (shareNew) shareNew.addEventListener("click", newLink);
  ${dialogScript({ dialogId: "share-dialog", closeId: "share-close", globalName: "bfShare" })}

  if (nameButton) nameButton.addEventListener("click", askName);
  var nameSave = document.getElementById("name-save");
  if (nameSave) nameSave.addEventListener("click", saveName);
  ${dialogScript({ dialogId: "name-dialog", closeId: "name-cancel", globalName: "bfName" })}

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

  // The sheet's own wiring — trigger, close button, backdrop, Tab trap, and Esc —
  // is shared with browse; the page keeps only its own keymap.
  ${keysDialogScript("keys-open")}

  // The reader's own switch, in the sheet that documents the keys: a checkbox, persisted for
  // this browser, that makes the single keys inert while the buttons, Escape, and ? stay.
  var shortcutsToggle = null;
  var shortcutsList = null;

  function applyShortcuts() {
    if (shortcutsToggle) shortcutsToggle.checked = shortcutsOn;
    if (shortcutsList) shortcutsList.classList.toggle("bf-keys--off", !shortcutsOn);
    var hints = document.querySelector(".review-hints");
    if (hints) hints.hidden = !shortcutsOn;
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
   * What a key may do, built where the state and the handlers are.
   *
   * The listener below stays in the bundle with the rest of the wiring; the map of key to
   * action is web-keys.ts, which is the part with a rule to it.
   */
  function keyActions() {
    return {
      role: role,
      composerOpen: function () { return !!(planEl && planEl.querySelector(".bf-composer")); },
      closeComposer: closeOpenComposer,
      editOpen: function () { return !!(planEl && planEl.querySelector(".bf-comment textarea")); },
      closeEdit: closeOpenEdit,
      modalOpen: function () {
        return !!((window.bfApprove && window.bfApprove.isOpen()) ||
          (window.bfConfirm && window.bfConfirm.isOpen()) ||
          (window.bfShare && window.bfShare.isOpen()) ||
          (window.bfName && window.bfName.isOpen()));
      },
      shortcutsOn: function () { return shortcutsOn; },
      cancel: askCancel,
      sheetOpen: function () { return window.bfKeys.isOpen(); },
      toggleSheet: function () { window.bfKeys.toggle(); },
      moveActive: function (delta) {
        var next = moveActive(planEl, activeIndex, delta);
        if (next !== null) activeIndex = next;
      },
      moveComment: moveComment,
      cycleView: cycleView,
      commentOnActive: function () { activeIndex = commentOnActive(composer(), activeIndex, blocks()); },
      askApprove: askApprove,
      save: askSave,
      postComments: askPost,
      hasSaveControl: function () { return !!saveButton; },
      hasApproveControl: function () { return !!approveButton; },
      typing: typing,
    };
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
  renderName();
  renderAll();
  if (role !== "viewer")
    reopenComposer(composer(), restoredTyping, { saved: saved, approved: approved, closed: closed }, blocks());`;
