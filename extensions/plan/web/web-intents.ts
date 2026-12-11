/**
 * The review page's one row: what a note is, and how far a refine reaches.
 *
 * A fragment of the same IIFE `web-client.ts` ships (`WEB_INTENTS_JS` is interpolated into
 * `REVIEW_CLIENT_JS`), kept apart from the composer and the cards because the vocabulary is the one
 * thing both of them share: the composer that writes a note and the editor that reopens one build
 * this row, so a saved note can become a directive without a second set of words.
 *
 * It is the fifth reader of the kinds table in `doc/notes.ts` and the only one in the page: the pills,
 * the gloss under them, and the composer's own button and placeholder are the table's words, inlined
 * when the bundle is written, so the page can never name a kind the ledger does not have.
 */

import { NOTE_INTENT_IDS, NOTE_KINDS, NOTE_SCOPES } from "../doc/notes.ts";

/** The vocabulary as the page reads it: the table, inlined once at build time. */
const INTENT_IDS = JSON.stringify(NOTE_INTENT_IDS);
const INTENT_KINDS = JSON.stringify(
	Object.fromEntries(
		NOTE_KINDS.map((kind) => [kind.id, { obligation: kind.obligation, add: kind.add, hint: kind.hint }]),
	),
);
const INTENT_SCOPES = JSON.stringify(NOTE_SCOPES);

export const WEB_INTENTS_JS = String.raw`  // The record's vocabulary, read from the table that owns it (doc/notes.ts) when this bundle is
  // written: an id the page knew and the ledger did not would be a save refused after the reader
  // pressed Add. The page keeps no list of its own.
  var INTENTS = ${INTENT_IDS};
  var INTENT_KINDS = ${INTENT_KINDS};
  var SCOPES = ${INTENT_SCOPES};

  /** What a kind puts on the composer: the button it adds with, and the hint in the field. */
  function intentCopy(intent) {
    return INTENT_KINDS[intent] || INTENT_KINDS.note;
  }

  /**
   * The three answers a note can carry, and how far a refine reaches.
   *
   * One row, built twice: the composer that writes a note and the editor that reopens one share the
   * vocabulary, so a saved note can become a refine without a second set of words. onChange runs on
   * the reader's press and not on the first paint, so opening an editor marks nothing dirty.
   *
   * The gloss answers "what does this word mean" where the choice is made: the table's own clause,
   * under the pills, following the press — a reader who never opens the docs still meets it.
   */
  function intentRow(initialIntent, initialScope, onChange) {
    var state = {
      intent: INTENT_KINDS[initialIntent] ? initialIntent : "note",
      scope: initialScope || "section"
    };
    var wrap = el("div", "bf-intents");
    var row = el("div", "bf-intents__row");
    var kinds = el("div", "bf-intents__kinds");
    // One answer out of three, so this is a radio group and not three switches: a screen reader says
    // which is chosen and how many there are, and the arrow keys move the choice as a group does.
    kinds.setAttribute("role", "radiogroup");
    kinds.setAttribute("aria-label", "What this note is");
    var gloss = el("p", "bf-intents__gloss");
    var buttons = [];
    var scopeChip = el("button");
    scopeChip.type = "button";
    scopeChip.className = "bf-btn bf-scope";
    var show = function (changed) {
      wrap.setAttribute("data-intent", state.intent);
      wrap.setAttribute("data-scope", state.scope);
      buttons.forEach(function (button) {
        var on = button.getAttribute("data-intent") === state.intent;
        button.setAttribute("aria-checked", on ? "true" : "false");
        // A radio group is one tab stop: the chosen answer holds the key, its neighbours a click.
        button.setAttribute("tabindex", on ? "0" : "-1");
      });
      // A scope is a refine's only: a note argues with the words it quotes and an ask returns them.
      // Hiding it while it holds the keyboard would drop the focus on the floor, so the press that
      // hides it hands the focus to the answer it just chose.
      var held = scopeChip.ownerDocument && scopeChip.ownerDocument.activeElement === scopeChip;
      scopeChip.hidden = state.intent !== "refine";
      scopeChip.setAttribute("tabindex", state.intent === "refine" ? "0" : "-1");
      scopeChip.textContent = "this " + state.scope;
      scopeChip.setAttribute("aria-label", "How far this refine reaches: " + state.scope);
      gloss.textContent = intentCopy(state.intent).obligation + ".";
      if (held && scopeChip.hidden) {
        var chosen = buttons[INTENTS.indexOf(state.intent)];
        if (chosen && chosen.focus) chosen.focus();
      }
      if (changed && onChange) onChange(state.intent, state.scope);
    };
    INTENTS.forEach(function (name) {
      var button = el("button");
      button.type = "button";
      button.className = "bf-btn bf-intent";
      button.setAttribute("role", "radio");
      button.setAttribute("data-intent", name);
      button.textContent = name.charAt(0).toUpperCase() + name.slice(1);
      button.addEventListener("click", function () {
        state.intent = name;
        show(true);
      });
      // Arrow keys are the group's own: they move the choice and the focus together, which is what a
      // radio group promises and what the tab key alone cannot give.
      button.addEventListener("keydown", function (event) {
        var step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
          : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        var at = (INTENTS.indexOf(state.intent) + step + INTENTS.length) % INTENTS.length;
        state.intent = INTENTS[at];
        show(true);
        buttons[at].focus();
      });
      buttons.push(button);
      kinds.appendChild(button);
    });
    // Widenable in one direction, because a wider direction is the reader's whole point and a
    // control that cycled both ways would need a label to say which way a press went.
    var reach = SCOPES;
    scopeChip.addEventListener("click", function () {
      state.scope = reach[(reach.indexOf(state.scope) + 1) % reach.length];
      show(true);
    });
    row.appendChild(kinds);
    row.appendChild(scopeChip);
    wrap.appendChild(row);
    wrap.appendChild(gloss);
    show(false);
    return { el: wrap, state: state };
  }`;
