/**
 * The review page's notes: the composer, the cards, and the thread under a block.
 *
 * A fragment of the same IIFE `web-client.ts` ships (`WEB_COMMENTS_JS` is
 * interpolated into `REVIEW_CLIENT_JS`), kept apart so what a note *is* — its quote, its
 * section, and who may change it — is read in one place. It mutates the page's `notes`
 * array and asks the page to repaint; it owns no state.
 *
 * One list, one control. A note hangs under the block the reader clicked `+` on, it is filed
 * under that block's section, and the quote is the words the reader had selected; the plan
 * carries the record, and the page places it by the line the island derived. There is no
 * second kind of comment here: the margin note and the "note on a row" were one idea drawn
 * twice, and the row no longer exists.
 */

export const WEB_COMMENTS_JS = String.raw`  function commentsBoxAfter(wrap) {
    var next = wrap.nextElementSibling;
    if (next && next.classList && next.classList.contains("bf-comments")) return next;
    var box = el("div", "bf-comments");
    // The line it belongs to, so a filtered view can hide the thread with its block.
    box.setAttribute("data-line", wrap.getAttribute("data-line") || "");
    wrap.insertAdjacentElement("afterend", box);
    return box;
  }

  // A note belongs to whoever wrote it, and only the owner writes: a viewer's page draws the
  // owner's notes read-only, and an untagged record is the owner's on every page.
  function isMine(note) {
    return role !== "viewer";
  }

  // Enter submits a note; Shift+Enter is left for the browser.
  function submitOnEnter(area, submit) {
    area.addEventListener("keydown", function (event) {
      // An IME uses Enter to commit a composition; submitting then would send a
      // half-typed note.
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      submit();
    });
  }

  // One seam for "this writer changed a note": the unsaved marker now, and the
  // draft this tab keeps across a reload beside it.
  function markDirty() {
    dirty = true;
    saveDraft();
  }

  // The draft is this tab's own: the notes it holds and has not saved, and the text
  // in a composer that has not become one, keyed by the plan revision the server
  // rendered. It never travels to the server.
  var DRAFT_KEY = "bf-review-draft";
  var DRAFT_LIMIT = 131072;
  // The record's vocabulary, mirrored here because this fragment is hand-written JS and the table
  // that owns it (doc/notes.ts) is not in the page: an intent or scope outside these is one the save
  // would refuse, so a restored draft carries neither.
  var INTENTS = ["note", "refine", "ask"];
  var SCOPES = ["block", "section", "plan"];

  // The open composer's block line, text, quote and caret are read by captureComposer
  // (web-draft.ts): one reading of an open field, so a reload and a live repaint restore
  // the same thing. Only the composer counts as "typing": an edit's text already lives in this
  // tab's notes, which the draft keeps, and reading it here would restore it as a second,
  // empty note after a reload.
  function saveDraft() {
    if (saved || approved || closed) return;
    var mine = notes.slice();
    var typing = captureComposer(planEl);
    if (mine.length === 0 && !typing) { clearDraft(); return; }
    try {
      var record = { rev: String(data.rev || ""), notes: mine };
      if (typing) record.typing = typing;
      var text = JSON.stringify(record);
      if (text.length > DRAFT_LIMIT) return;
      window.sessionStorage.setItem(DRAFT_KEY, text);
    } catch (error) {}
  }

  function clearDraft() {
    try { window.sessionStorage.removeItem(DRAFT_KEY); } catch (error) {}
  }

  /**
   * Put this tab's unsaved work back after a reload of the same plan.
   *
   * A draft for a different plan revision is dropped rather than re-placed: this page holds no
   * island to carry it from, and a note against text nobody read is worse than a note that is
   * gone. What carries a draft across a rewrite is the live path, which still has both islands.
   * Returns the composer text to reopen, which needs the blocks to have rendered.
   */
  function restoreDraft() {
    var raw = null;
    try { raw = window.sessionStorage.getItem(DRAFT_KEY); } catch (error) { raw = null; }
    if (!raw) return null;
    var draft = null;
    try { draft = JSON.parse(raw); } catch (error) { draft = null; }
    var mine = draft && Array.isArray(draft.notes) ? draft.notes : [];
    var stored = draft && draft.typing && typeof draft.typing.text === "string" ? draft.typing : null;
    // Rebuilt field by field: storage is hand-editable, and a card rendered from a non-string
    // quote or section would read as [object Object].
    var typing = null;
    var caret = stored && typeof stored.caret === "number" ? stored.caret : undefined;
    if (stored && typeof stored.anchor === "number") {
      typing = { anchor: stored.anchor, text: stored.text, caret: caret, quote: typeof stored.quote === "string" ? stored.quote : "" };
      // The reader's choice survives too, read against the record's own vocabulary: storage is hand
      // editable, and an intent the ledger has no name for would make the next save malformed.
      if (INTENTS.indexOf(stored.intent) >= 0) typing.intent = stored.intent;
      if (SCOPES.indexOf(stored.scope) >= 0) typing.scope = stored.scope;
      if (stored.offset && typeof stored.offset[0] === "number" && typeof stored.offset[1] === "number" && stored.offset[1] > stored.offset[0]) {
        typing.offset = [stored.offset[0], stored.offset[1]];
      }
    }
    if (!draft || draft.rev !== String(data.rev || "") || (mine.length === 0 && !typing)) {
      clearDraft();
      return null;
    }
    if (mine.length > 0) {
      notes = mine;
      dirty = true;
    }
    return typing;
  }

  // The card's own actions repaint too, so they run the guard the ways off the page run: a
  // resolve, a delete, an undo, or a second editor over a note being written refuses and
  // leaves the text where it is. The open editor's own Save and Cancel are the explicit ends
  // of the draft, so they call neither.
  function refuseOverDraft() {
    return guardDraft(planEl, statusEl, DRAFT_REFUSAL, paintStatus);
  }

  // A write asks the frame to focus the card it changed; the renderer consumes it once.
  function requestFocusOn(note) {
    var line = typeof note.line === "number" ? note.line : -1;
    var at = notes.filter(function (other) { return other.line === note.line; }).indexOf(note);
    requestFocus(line, at);
  }

  /**
   * One composer, under the block the reader is commenting on.
   *
   * The block is read at click time, so a frame that replaced it cannot strand the composer under
   * an element nobody is looking at, and the section it files the note under is read from the same
   * block — a heading the plan no longer has is the island's to place, not this page's.
   */
  /**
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
  }

  function openComposer(target, quote, initial, chosen) {
    var wrap = target.wrap;
    var block = target.block;
    // One composer at a time, and the open one holds text the page has not committed:
    // replacing it would drop that text without a word. A restored draft passes its text
    // as the initial value, because it is the thing being reopened, not a draft to protect.
    if (!initial && refuseOverDraft()) return;
    closeOpenComposer();
    wrap.classList.add("bf-block--composing");
    // The anchor: the words the reader selected, read before anything moves, and kept as offsets into
    // the block's own text — a frame rebuilds those nodes, and the card has to find them again.
    var range = selectionRangeIn(wrap);
    var offsets = range ? offsetIn(wrap, range) : target.offset || null;
    if (range) paintAnchorMark(range);
    var composer = el("div", "bf-composer bf-anchor-card");
    composer.setAttribute("data-line", String(block.start));
    if (offsets) composer.setAttribute("data-offset", offsets.start + "-" + offsets.end);
    if (quote) {
      var chip = el("div", "bf-quote-chip");
      chip.textContent = "\u201c" + quote + "\u201d";
      composer.appendChild(chip);
      // The chip is the quote's only record; the draft reads it back from here.
      composer.setAttribute("data-quote", quote);
    }
    // What the reader means by it, and — for a refine — how far it reaches: the same row a saved
    // note's editor shows, so the vocabulary is one.
    var intents = intentRow(chosen && chosen.intent, chosen && chosen.scope, function (intent, scope) {
      composer.setAttribute("data-intent", intent);
      composer.setAttribute("data-scope", scope);
      saveDraft();
    });
    composer.setAttribute("data-intent", intents.state.intent);
    composer.setAttribute("data-scope", intents.state.scope);
    composer.appendChild(intents.el);
    var area = el("textarea", "bf-textarea");
    area.placeholder = "Leave a note on this part of the plan (Enter to add)";
    area.setAttribute("aria-label", "Note");
    area.maxLength = limits.note;
    if (initial) area.value = initial;
    // Every keystroke is this tab's draft, so a reload while typing costs nothing.
    area.addEventListener("input", function () { saveDraft(); });
    composer.appendChild(area);
    var row = el("div", "bf-composer__row");
    var cancel = el("button"); cancel.type = "button"; cancel.className = "bf-btn"; cancel.textContent = "Cancel";
    cancel.addEventListener("click", closeOpenComposer);
    var add = el("button"); add.type = "button"; add.className = "bf-btn bf-btn--primary"; add.textContent = "Add note";
    var submit = function () {
      // A settled review takes no new note: it could never reach the plan, so adding it would
      // report "Note added" about something nobody will read.
      if (saved || approved || closed) { setStatus("This review has ended; the note was not added.", "error"); return; }
      var text = area.value.replace(/\s+/g, " ").trim();
      if (!text) { area.focus(); return; }
      if (notes.length >= limits.notes) { setStatus("Note limit reached (" + limits.notes + ").", "error"); return; }
      var note = { at: new Date().toISOString(), section: block.section || "", text: text, line: block.start, intent: intents.state.intent };
      if (quote) note.quote = quote;
      if (intents.state.intent === "refine") note.scope = intents.state.scope;
      notes.push(note);
      markDirty();
      // A committed note is not a draft: the card goes, and the draft keeps only what was added.
      closeOpenComposer();
      setStatus("Note added.");
      requestFocusOn(note);
      renderAll();
    };
    add.addEventListener("click", submit);
    submitOnEnter(area, submit);
    row.appendChild(cancel); row.appendChild(add); composer.appendChild(row);
    // The layer, so the frame that rebuilds the block cannot take the open card with it. A page with
    // no pane keeps the thread box, which is where the form lived before it became a layer.
    var layer = layerOf();
    if (layer) {
      layer.appendChild(composer);
      placeCard(layer, composer, range ? range.getBoundingClientRect() : anchorRectOf(wrap, offsets));
    } else {
      commentsBoxAfter(wrap).appendChild(composer);
    }
    area.focus();
    // A restored draft resumes where it left off, with the caret at its end.
    if (initial) area.setSelectionRange(area.value.length, area.value.length);
  }

  // The open card editor's cancel, so the keymap can peel it without knowing which card it
  // belongs to. A repaint replaces the editor; the handle is used only while an editor is
  // still on the page, so a stale one cannot put an older body back over text it kept.
  var openEdit = null;

  function closeOpenEdit() {
    // The document, so a card drawn in the notes column is found as well as one in the pane.
    var scope = planEl && planEl.ownerDocument ? planEl.ownerDocument : planEl;
    var editing = scope ? scope.querySelector(".bf-comment textarea") : null;
    var handle = openEdit;
    openEdit = null;
    if (editing && handle) handle();
  }

  function startEdit(card, note) {
    if (refuseOverDraft()) return;
    // The text this editor opened on: Cancel puts it back, and clearing the field keeps the
    // old text in the draft rather than resurrecting a note with no body. The intent and the scope
    // are put back too: the row below is an edit, not a one-way door.
    var before = note.text;
    var beforeIntent = note.intent;
    var beforeScope = note.scope;
    // Escape and Cancel end the edit the same way; Save is the only path that keeps the text.
    var close = function () {
      note.text = before;
      if (beforeIntent === undefined) delete note.intent;
      else note.intent = beforeIntent;
      if (beforeScope === undefined) delete note.scope;
      else note.scope = beforeScope;
      markDirty();
      openEdit = null;
      requestFocusOn(note);
      renderAll();
    };
    openEdit = close;
    card.textContent = "";
    // The composer's own row, prefilled from the note: a plain note can become a directive, and a
    // refine can change how far it reaches, without a second vocabulary.
    var intents = intentRow(note.intent, note.scope, function (intent, scope) {
      note.intent = intent;
      if (intent === "refine") note.scope = scope;
      else delete note.scope;
      markDirty();
    });
    card.appendChild(intents.el);
    var area = el("textarea", "bf-textarea");
    area.value = note.text;
    area.setAttribute("aria-label", "Edit note");
    area.maxLength = limits.note;
    card.appendChild(area);
    // Every keystroke is the note's new text and this tab's draft, so a reload or a
    // repaint that waits for the draft keeps what was typed instead of the old body.
    area.addEventListener("input", function () {
      note.text = area.value.trim() === "" ? before : area.value;
      markDirty();
    });
    var row = el("div", "bf-comment__row");
    var cancel = el("button"); cancel.type = "button"; cancel.className = "bf-btn"; cancel.textContent = "Cancel";
    cancel.addEventListener("click", close);
    var apply = el("button"); apply.type = "button"; apply.className = "bf-btn bf-btn--primary"; apply.textContent = "Save";
    apply.addEventListener("click", function () {
      var text = area.value.replace(/\s+/g, " ").trim();
      if (!text) { area.focus(); return; }
      note.text = text;
      note.intent = intents.state.intent;
      if (intents.state.intent === "refine") note.scope = intents.state.scope;
      else delete note.scope;
      openEdit = null;
      markDirty();
      setStatus("Note updated.");
      requestFocusOn(note);
      renderAll();
    });
    submitOnEnter(area, function () { apply.click(); });
    row.appendChild(cancel); row.appendChild(apply); card.appendChild(row);
    area.focus();
  }

  // Deleting a note is one click, so it is undoable rather than confirmed: the removed
  // note is held for a few seconds and offered back in the header.
  var undo = null;

  function clearUndo() {
    if (undo && undo.timer) window.clearTimeout(undo.timer);
    if (undo && undo.button && undo.button.parentNode) undo.button.parentNode.removeChild(undo.button);
    undo = null;
  }

  function offerUndo(index, note) {
    var controls = document.querySelector(".bf-app__actions");
    clearUndo();
    if (!controls) return;
    var button = el("button", "bf-btn");
    button.type = "button";
    button.id = "undo-delete";
    button.textContent = "Undo delete";
    button.addEventListener("click", function () {
      if (refuseOverDraft()) return;
      notes.splice(Math.min(index, notes.length), 0, note);
      markDirty();
      clearUndo();
      requestFocusOn(note);
      renderAll();
      setStatus("Note restored.", "saved");
    });
    controls.appendChild(button);
    undo = { button: button, timer: window.setTimeout(clearUndo, 6000) };
  }

  function removeNote(note) {
    if (!note) return;
    if (refuseOverDraft()) return;
    var index = notes.indexOf(note);
    if (index < 0) return;
    notes.splice(index, 1);
    markDirty();
    // The deleted card's place is where the next one now sits; an empty thread falls back
    // to the block's control in the frame.
    requestFocusOn(note);
    renderAll();
    offerUndo(index, note);
    setStatus("Note deleted.");
  }

  // Resolve is the owner's to give, and the owner is the only writer.
  function canSettle(note) {
    return role === "owner";
  }

  // An outcome is the record's, so a card states it whether or not this tab watched it arrive: a
  // reopened page reads "applied in rev 3" from the ledger, which is what makes it a property of the
  // note and not of the session that happened to be looking.
  function outcomeSentence(outcome) {
    var rev = typeof outcome.rev === "string" && outcome.rev !== "" ? " in rev " + outcome.rev : "";
    if (outcome.state !== "declined") return outcome.state + rev;
    return typeof outcome.reason === "string" && outcome.reason !== "" ? "declined: " + outcome.reason : "declined";
  }

  function renderCommentCards(box, list) {
    list.forEach(function (note) {
      var card = el("div", note.resolved ? "bf-comment bf-note bf-comment--resolved" : "bf-comment bf-note");
      card.setAttribute("role", "listitem");
      // A write's focus lands here; the card joins no tab order of its own.
      card.setAttribute("tabindex", "-1");
      if (note.outcome && typeof note.outcome.state === "string") {
        card.setAttribute("data-outcome", note.outcome.state);
      }
      var head = el("div", "bf-comment__head");
      // What the note is, before who wrote it: a refine says how far it reaches, because that is
      // the fact the agent acts on. A plain note says nothing and keeps the space for its author.
      if (typeof note.intent === "string" && note.intent !== "note") {
        var intentChip = el("span", "bf-note__intent");
        intentChip.setAttribute("data-intent", note.intent);
        intentChip.textContent =
          note.intent.toUpperCase() + (typeof note.scope === "string" ? " \u00b7 this " + note.scope : "");
        head.appendChild(intentChip);
      }
      var label = el("span", "bf-comment__label");
      label.textContent = role === "owner" ? "You" : "The owner";
      head.appendChild(label);
      if (note.resolved) {
        // A settled note keeps its body: the note is the record of the question, and hiding the
        // text would leave a reloaded card with nothing to read.
        var settled = el("span", "bf-comment__resolved");
        settled.textContent = "\u2713 settled";
        settled.title = "Settled: kept in the plan as the record of the question";
        head.appendChild(settled);
      }
      head.appendChild(el("span", "bf-comment__spacer"));
      var actions = null;
      // Resolve is the owner's decision; edit and delete are the writer's, which is the same
      // person here — the split stays because a viewer's page must draw none of them.
      if (canSettle(note)) {
        actions = el("div", "bf-comment__actions");
        var settle = el("button"); settle.type = "button"; settle.className = "bf-btn";
        settle.textContent = note.resolved ? "Reopen" : "Resolve";
        settle.addEventListener("click", function () {
          if (refuseOverDraft()) return;
          if (note.resolved) delete note.resolved;
          else note.resolved = true;
          markDirty();
          requestFocusOn(note);
          renderAll();
          setStatus(note.resolved ? "Note resolved." : "Note reopened.");
        });
        actions.appendChild(settle);
      }
      if (isMine(note)) {
        if (!actions) actions = el("div", "bf-comment__actions");
        var edit = el("button"); edit.type = "button"; edit.className = "bf-btn"; edit.textContent = "Edit";
        edit.addEventListener("click", function () { startEdit(card, note); });
        var remove = el("button"); remove.type = "button"; remove.className = "bf-btn"; remove.textContent = "Delete";
        remove.addEventListener("click", function () { removeNote(note); });
        actions.appendChild(edit); actions.appendChild(remove);
      }
      if (actions) head.appendChild(actions);
      card.appendChild(head);
      if (note.quote) {
        var quote = el("div", "bf-comment__quote");
        quote.textContent = "\u201c" + note.quote + "\u201d";
        card.appendChild(quote);
      }
      var body = el("div", "bf-comment__body");
      body.textContent = note.text;
      card.appendChild(body);
      if (note.outcome && typeof note.outcome.state === "string") {
        var outcome = el("div", "bf-note__outcome");
        outcome.setAttribute("data-state", note.outcome.state);
        outcome.textContent = outcomeSentence(note.outcome);
        card.appendChild(outcome);
      }
      box.appendChild(card);
    });
  }

  /**
   * The notes that belong under one block, and the thread that holds them.
   *
   * The line is the island's — the placement doc/notes.ts derived from the note's section and
   * the words it quotes — or, for a note written here, the block it was written on. A note whose
   * words are gone from the plan sits under its section's heading, and one whose section the plan
   * lost is drawn by the frame's own box for notes nobody can place.
   */
  function renderComments(container, line, label) {
    var mine = notes.filter(function (note) { return note.line === line; });
    if (mine.length === 0) return;
    // In the notes column a thread is drawn beside its block rather than under it, so it needs the
    // spacer that lines it up: the pad is measured once per frame by alignThreads, never on scroll.
    if (container === notesList) {
      var pad = el("div", "bf-notes__pad");
      pad.setAttribute("aria-hidden", "true");
      container.appendChild(pad);
    }
    var box = el("div", "bf-comments");
    // The block this thread hangs under, as a line: the view filter hides the two together.
    box.setAttribute("data-line", String(line));
    box.setAttribute("role", "list");
    box.setAttribute(
      "aria-label",
      mine.length + (mine.length === 1 ? " note" : " notes") + " on \u201c" + label + "\u201d"
    );
    renderCommentCards(box, mine);
    // The arm back to the column's edge: a thread is beside a block, and the leader says which one
    // without a reader counting rows.
    var first = box.querySelector ? box.querySelector(".bf-note") : null;
    if (first && first.insertBefore) {
      var tether = el("span", "bf-note__tether");
      tether.setAttribute("aria-hidden", "true");
      first.insertBefore(tether, first.firstChild);
    }
    container.appendChild(box);
  }

  /**
   * Line each thread up with its block, once per frame.
   *
   * The plan and the column scroll on their own boxes, so this is a snapshot rather than a rule: the
   * spacer before a thread is given the height that puts the thread's top where its block's top sits,
   * measured from the column's own box. A hidden column measures nothing — a drawer that is shut, a
   * phone before its sheet opens — and the next frame tries again rather than writing a wrong height.
   */
  function alignThreads() {
    if (!planEl || !notesList || !notesList.clientHeight) return;
    var columnTop = notesList.getBoundingClientRect().top - (notesList.scrollTop || 0);
    var boxes = notesList.querySelectorAll(".bf-comments[data-line]");
    for (var i = 0; i < boxes.length; i += 1) {
      var box = boxes[i];
      var pad = box.previousElementSibling;
      if (!pad || !pad.classList || !pad.classList.contains("bf-notes__pad")) continue;
      var block = planEl.querySelector('.bf-block[data-line="' + box.getAttribute("data-line") + '"]');
      if (!block) continue;
      var want = block.getBoundingClientRect().top - columnTop;
      var now = box.getBoundingClientRect().top - columnTop;
      var height = parseFloat(pad.style.height) || 0;
      pad.style.height = Math.max(0, Math.round(height + (want - now))) + "px";
    }
  }

  /**
   * Print is the whole plan: the column is hidden on paper, so each thread is drawn under its own
   * block for the print job and taken away when it ends.
   *
   * The copy is the drawn card, not a second renderer, and no listener travels with it: paper takes
   * no clicks. A note whose block the plan has lost has nowhere to go, and the column — hidden on
   * paper — was the only place it was drawn.
   */
  function printThreads() {
    if (!planEl || !notesList) return;
    var boxes = notesList.querySelectorAll(".bf-comments[data-line]");
    for (var i = 0; i < boxes.length; i += 1) {
      var box = boxes[i];
      var block = planEl.querySelector('.bf-block[data-line="' + box.getAttribute("data-line") + '"]');
      if (!block) continue;
      var copy = box.cloneNode(true);
      copy.setAttribute("data-printed", "1");
      block.insertAdjacentElement("afterend", copy);
    }
  }

  function unprintThreads() {
    if (!planEl) return;
    var copies = planEl.querySelectorAll('[data-printed="1"]');
    for (var i = 0; i < copies.length; i += 1) copies[i].remove();
  }

  // The notes the frame could not place: their section is not in this plan any more. Drawn as one
  // box at the end, with the record intact, because a reader loses the position and not the note.
  function renderUnplaced(container, list) {
    if (list.length === 0) return;
    var box = el("div", "bf-comments bf-comments--orphans");
    box.setAttribute("role", "list");
    box.setAttribute("aria-label", "Notes on a section this plan no longer has");
    var head = el("p");
    head.textContent = "Notes on a section this plan no longer has";
    box.appendChild(head);
    renderCommentCards(box, list);
    container.appendChild(box);
  }
`;
