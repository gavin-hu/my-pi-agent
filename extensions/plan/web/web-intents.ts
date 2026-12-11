/**
 * The review page's one row: what a note is, and how far a refine reaches.
 *
 * A fragment of the same IIFE `web-client.ts` ships (`WEB_INTENTS_JS` is interpolated into
 * `REVIEW_CLIENT_JS`), kept apart from the composer and the cards because the vocabulary is the one
 * thing both of them share: the composer that writes a note and the editor that reopens one build
 * this row, so a saved note can become a directive without a second set of words.
 *
 * It owns no state the page keeps — the row's own object travels with the element it is drawn in —
 * and it is the fifth reader of the kinds table in `doc/notes.ts`: the words on the buttons, the
 * gloss under them and the composer's own copy all come from that one table rather than a list here.
 */

export const WEB_INTENTS_JS = String.raw`  /**
   * The three answers a note can carry, and how far a refine reaches.
   *
   * One row, built twice: the composer that writes a note and the editor that reopens one share the
   * vocabulary, so a saved note can become a refine without a second set of words. onChange runs on
   * the reader's press and not on the first paint, so opening an editor marks nothing dirty.
   */
  function intentRow(initialIntent, initialScope, onChange) {
    var state = { intent: initialIntent || "note", scope: initialScope || "section" };
    var box = el("div", "bf-intents");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "What this note is");
    var buttons = [];
    var scopeChip = el("button");
    scopeChip.type = "button";
    scopeChip.className = "bf-btn bf-scope";
    var show = function (changed) {
      box.setAttribute("data-intent", state.intent);
      box.setAttribute("data-scope", state.scope);
      buttons.forEach(function (button) {
        button.setAttribute("aria-pressed", button.getAttribute("data-intent") === state.intent ? "true" : "false");
      });
      // A scope is a refine's only: a note argues with the words it quotes and an ask returns them.
      scopeChip.hidden = state.intent !== "refine";
      scopeChip.textContent = "this " + state.scope;
      scopeChip.setAttribute("aria-label", "How far this refine reaches: " + state.scope);
      if (changed && onChange) onChange(state.intent, state.scope);
    };
    ["note", "refine", "ask"].forEach(function (name) {
      var button = el("button");
      button.type = "button";
      button.className = "bf-btn bf-intent";
      button.setAttribute("data-intent", name);
      button.textContent = name.charAt(0).toUpperCase() + name.slice(1);
      button.addEventListener("click", function () {
        state.intent = name;
        show(true);
      });
      buttons.push(button);
      box.appendChild(button);
    });
    // Widenable in one direction, because a wider direction is the reader's whole point and a
    // control that cycled both ways would need a label to say which way a press went.
    var reach = ["block", "section", "plan"];
    scopeChip.addEventListener("click", function () {
      state.scope = reach[(reach.indexOf(state.scope) + 1) % reach.length];
      show(true);
    });
    box.appendChild(scopeChip);
    show(false);
    return { el: box, state: state };
  }`;
