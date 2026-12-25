/**
 * The card dialog: one card, whole, as a read view.
 *
 * Filling it, opening it, and forgetting which card is open is the whole of it. `render.ts`
 * paints the board and hands each frame to {@link syncDialog}, which keeps an open record
 * current and closes it when its card has left the board. The page cannot change a card, so
 * this module has no request, no confirmation, no banner and no footer actions — the dialogs
 * it used to fill are gone from the document, and the only way a card changes is a tool.
 *
 * A note is the one field that is not a `textContent` write: its prose is Markdown, read by
 * the kit's one walk (`lib/surface/page/markdown-view.ts`), which draws the note's lines as
 * paragraphs and a fence in it as a fence, and whose inline half appends text nodes and the four
 * atoms and never parses markup. That renderer is spliced into this fragment
 * rather than the bundle's top level — it is only ever read here, and inside this closure it
 * resolves `el` to `board.el` instead of making the page's builder a `window` global.
 * Everything else here is set as text, like the rest of the page.
 *
 * The body is the order a reader acts on a card, not the order the schema stores it in: what
 * it promises, where to start, what it is tied to, what has happened, and what was said. The
 * head carries the facts the card face leads with — the id, the title, who holds it, how
 * urgent it is, and the lane it is in with the age that says how long.
 *
 * The one thing it must not do is leave a stale panel behind: a dialog the kit closed —
 * `Esc`, a backdrop click, its own close button — forgets `openId`, so the next frame
 * stops filling something nobody can see.
 */

/**
 * The dialog source: the rules that arrive as bodies are filled into the template once, inside the
 * dialog's own closure. `renderInline` and `shape` come from the page module's kit imports;
 * `renderProse`, `notePolicy`, `shortenAgainst` and `ranClause` are spliced here because they are only
 * read by this drawing.
 */

import { SHORTEN_PATH_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MARKDOWN_VIEW_JS, NOTE_POLICY_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { RAN_CLAUSE_JS } from "../round/round-text.ts";

function fill(source: string, token: string, value: string): string {
	return source.replace(token, () => value);
}

export function dialogJs(): string {
	return [
		["__SHORTEN_PATH__", SHORTEN_PATH_JS],
		["__RAN_CLAUSE__", RAN_CLAUSE_JS],
		["__INLINE_MARKDOWN__", ""],
		["__MARKDOWN_SHAPE__", ""],
		["__MARKDOWN_VIEW__", MARKDOWN_VIEW_JS],
		["__NOTE_POLICY__", NOTE_POLICY_JS],
	].reduce((source, [token, value]) => fill(source, token ?? "", value ?? ""), dialogTemplate);
}

const dialogTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var chipNode = board.chipNode;
  var kindLabel = board.kindLabel;
  var ago = board.ago;

  /**
   * A home prefix as a tilde, spliced in from lib/format.ts so this page and the transcript say
   * a path one way.
   *
   * The home is the frame's, not this bundle's: a browser has no home directory, and a second
   * shortener here is exactly the copy this bundle is not allowed to hold.
   */
__SHORTEN_PATH__

  /** The sections a rung can belong to, in the order the body draws them. */
  var SECTIONS = ["contract", "start", "links", "record"];

  /** The promise's rows, which the section's own rule hides with the heading. */
  var CONTRACT_ROWS = ["goal", "acceptance", "scope-out", "verify", "authority", "deps", "tests", "paths"];

  /**
   * What the sign's run was, as the clause under the rung: the command, the tree, the exit, and the
   * commit. Spliced from lib/record/workflow/round-text.ts, so the transcript's card and this dialog print one
   * sentence about one record: a commit says when the run was taken, the tree says where.
   */
__RAN_CLAUSE__

  /**
   * Whether a section below the reason line already prints what a reason of this kind says.
   *
   * The dialog says one thing once: a last note is the first sentence of the notes, and a
   * signed contract is the signature under its three lines. What is left is what nothing
   * below prints — an unsigned contract has no signature line, and a finished card's close
   * has no row of its own. The contract kind is drawn for the same reason: its sentences name
   * a field the block omits or a plan row that is empty, which is exactly what the sections
   * draw nothing of.
   */
  function drawnBelow(card, kind) {
    if (kind === "note") return true;
    if (kind === "approval") return card.contract !== undefined && card.contract.approved !== undefined;
    return false;
  }

__INLINE_MARKDOWN__

__MARKDOWN_SHAPE__

__MARKDOWN_VIEW__

__NOTE_POLICY__

  /** Fill the dialog's contents from a card, without opening or closing it. */
  function fillDialog(card, view) {
    document.getElementById("card-dialog-title").textContent = card.title;
    document.getElementById("card-dialog-id").textContent = "#" + card.id;

    // The head repeats what the card face leads with, in the shapes the face leads with: the
    // kind label, a neutral pill for who holds it, and the face's own priority word. Opening a
    // record used to lose all of it, so a reader had to remember the face they came from.
    var kind = document.getElementById("card-dialog-kind");
    kind.textContent = "";
    var label = kindLabel(card);
    kind.hidden = label === undefined;
    if (label !== undefined) kind.appendChild(label);
    var owner = document.getElementById("card-dialog-owner");
    owner.textContent = "";
    if (card.owner === undefined) {
      owner.appendChild(document.createTextNode("unassigned"));
    } else {
      // The team's word, with the address on the hover: a dialog is where a reader looks before
      // sending something to the session, so both words are one gesture apart. Both come from the
      // row (#1085), so the address is the one the bus holds now rather than the one the card kept.
      var heldBy = board.nameOf(board.view, card.owner);
      var address = board.addressOf(board.view, card.owner);
      var holder = chipNode({ label: heldBy, tone: "muted" });
      if (heldBy !== address) holder.title = "Addressed as " + address + " on the bus.";
      owner.appendChild(holder);
    }
    var priority = document.getElementById("card-dialog-priority");
    priority.hidden = card.priority === "normal";
    priority.textContent = card.priority === "normal" ? "" : card.priority;
    priority.className = N.rowPriority + (card.priority === "normal" ? "" : " " + board.priorityClass[card.priority]);

    // The lane is a status of its own, not a word inside a sentence: the same dot and
    // label a lane head wears, so the dialog and the board speak the same vocabulary. Its
    // age rides beside it, because how long the card has held the lane is the one thing the
    // lane's own name cannot say and the updated stamp cannot either: a note moves that
    // stamp without moving the card. A card written before the log existed says no age
    // rather than a guess.
    var state = document.getElementById("card-dialog-state");
    var lane = board.laneOf(view, card.lane);
    state.setAttribute("data-lane", card.lane);
    document.getElementById("card-dialog-state-label").textContent = lane === undefined ? card.lane : lane.label;
    var since = document.getElementById("card-dialog-since");
    since.textContent = "";
    if (card.since !== undefined) {
      since.appendChild(document.createTextNode(" \u00b7 "));
      since.appendChild(board.stamp(card.since, "in this lane {age}"));
    }
    since.hidden = card.since === undefined;

    // The sentence the card face prints under its meta, from the same body: the one fact that
    // decides what happens next. It is the whole of the answer for a blocked card (what a
    // person parked it on) and an offered one (how long it has gone unanswered), so no rung
    // restates it. The face's holds-up half is left to the "waited on by" rung below — the face
    // put it on that line only because it has no ladder to put it on.
    var why = document.getElementById("card-dialog-reason");
    var reason = board.reasonFor(card, ago);
    // A reason is drawn only where it is the one place its fact appears, so a card whose
    // signature below already says it does not read it twice.
    var showReason = reason !== undefined && !drawnBelow(card, reason.kind);
    why.hidden = !showReason;
    // The sentence is a node for the same reason the face's is: one that carries an age is a
    // stamp, and the page's one ticker keeps the dialog's line and the board's moving together.
    why.textContent = "";
    var shown = showReason ? board.reasonNode(reason) : undefined;
    if (shown !== undefined) why.appendChild(shown);
    why.title = showReason ? reason.text : "";
    if (showReason) why.setAttribute("data-tone", board.reasonTone(reason.kind));
    else why.removeAttribute("data-tone");

    // One fact per row of the ladder, so a reader can pick out a value instead of
    // hunting for it in a sentence. A row with nothing to say takes its label with it:
    // an empty cell under a heading reads as a missing value, not as an absence.
    var pair = function (name, shown) {
      var dt = document.getElementById("card-dialog-" + name + "-label");
      var dd = document.getElementById("card-dialog-" + name);
      if (dt) dt.hidden = !shown;
      if (dd) dd.hidden = !shown;
      return dd;
    };
    /** One rung whose value carries an age: a leading word, the stamped age, a trailing one. */
    var stampedRow = function (lead, at, wording, tail) {
      var row = document.createDocumentFragment();
      if (lead !== "") row.appendChild(document.createTextNode(lead));
      row.appendChild(board.stamp(at, wording));
      if (tail !== "") row.appendChild(document.createTextNode(tail));
      return row;
    };

    // A row is a string or a fragment: an age inside one is a stamp, so the ticker moves it,
    // and the words around it are text nodes the row keeps as they read.
    var setRow = function (name, shown, value, full) {
      var dd = pair(name, shown);
      dd.textContent = "";
      if (shown) {
        if (typeof value === "string") dd.textContent = value;
        else dd.appendChild(value);
      }
      if (full === undefined) dd.removeAttribute("title");
      else dd.setAttribute("title", full);
    };

    // The contract is the promise, so it is a block of its own at body size and wrapping,
    // not three rungs clipped to one line: the dialog's panel is wide enough to draw a line
    // that went on, and a promise is what a reader agreed to and what a reviewer checks
    // word by word, so nothing about it may be cut. The block belongs to the
    // "contract" section, so a card with none leaves every row hidden and the section's own
    // rule takes the heading with it.
    var contract = card.contract;
    // A line this contract still owes is not drawn — the label with it, the rule pair() already
    // applies — because the reason line above the block names the line: an empty cell under it
    // would be the same fact said twice, once with nothing in it.
    // The row's name is the document's id; the record's is the contract field, and the two agree
    // except on the third line, which the ladder spells "scope-out".
    var CONTRACT_INPUT = { goal: "goal", acceptance: "acceptance", "scope-out": "scopeOut", verify: "verify", authority: "authority", deps: "deps", tests: "tests", paths: "paths" };
    for (var f = 0; f < CONTRACT_ROWS.length; f++) {
      var row = CONTRACT_ROWS[f];
      var line = contract === undefined ? "" : contract[CONTRACT_INPUT[row]] || "";
      var rowId = row === "paths" ? "contract-paths" : row;
      setRow(rowId, line !== "", line, line === "" ? undefined : line);
    }
    // The approval closes the promise the way a signature closes a document, in the tone the
    // board gives an approval. No line when nobody has signed: the block is unsigned, and the
    // reason line above is what says the card is waiting for a person to read it. A sign the card
    // has outgrown keeps its name and says so instead: a re-planned contract carries the old record
    // forward (mergedContract), and a row that dropped the clause would read as a signature the gate
    // refuses — the contradiction #1532 was filed for. The rule is the render IIFE's, published as
    // board.speaks because a fragment cannot see that splice.
    var sign = document.getElementById("card-dialog-sign");
    var approved = contract === undefined ? undefined : contract.approved;
    var current = approved === undefined ? undefined : board.speaks(card, "approve");
    sign.hidden = approved === undefined;
    sign.textContent = "";
    if (approved !== undefined) {
      sign.appendChild(document.createTextNode("approved by " + approved.by + " \u00b7 "));
      sign.appendChild(board.stamp(approved.at, "approved {age}"));
      if (current === undefined) sign.appendChild(document.createTextNode(" \u00b7 the wording changed"));
    }
    if (approved === undefined) sign.removeAttribute("data-tone");
    else sign.setAttribute("data-tone", board.reasonTone("approval"));

    // A plan is identified by its name, and the store's key and the plans prefix are machine noise on a
    // row that has to elide: the transcript prints the path whole because a terminal line can hold it,
    // and this one cannot. So the name is the value and the shortened path is the hover title, which
    // keeps the whole of it one gesture away and leaves the row readable.
    var planPath = card.planPath === undefined ? "" : shortenAgainst(card.planPath, view.home);
    var planName = card.planPath === undefined ? "" : (card.planPath.split(/[\\/]/).pop() || "");
    setRow("plan", Boolean(card.planPath), planName, card.planPath === undefined ? undefined : planPath);

    // The dialog and the card face say one thing, from one field: the ids it was linked
    // to are the storage, and a reader is owed the lanes that make them a decision.
    setRow("depends", card.waits !== undefined, card.waits || "", card.waits);
    // The other side of the same link: what leaving this card undone is holding up, which
    // is the one thing a card's own row cannot say.
    setRow("dependents", card.dependents !== undefined, card.dependents || "", card.dependents);

    // When it was last touched and who touched it are one moment, so they are one rung: two
    // rows spent a line saying half of the same fact each.
    setRow("updated", true, stampedRow("", card.updatedAt, "updated {age}", " by " + card.by));
    var reviewed = card.review;
    setRow(
      "reviewed",
      reviewed !== undefined,
      reviewed === undefined
        ? ""
        : stampedRow("", reviewed.at, "reviewed {age}", " by " + reviewed.by + ranClause(reviewed.verified))
    );

    // The merge the review became, as a rung of its own: the transcript prints landed: beside the
    // signature, and the row that used to carry it could not be read past the sign's tree. The word
    // and the seven-character slice are the transcript's, so one fact has one spelling on both
    // surfaces. Absent for a card closed by instruction, which has no merge to name.
    var landed = card.landed;
    setRow("landed", landed !== undefined, landed === undefined ? "" : landed.sha.slice(0, 7));

    pair("paths", card.paths.length > 0);
    var pathList = document.getElementById("card-dialog-path-list");
    pathList.textContent = "";
    // The same collision the face wears, on the row a reader opens to read every hint at once. Tone and
    // hover only: this row is copied as a, b, c, and hidden text would ride along into the copy.
    var peers = board.hintPeers(board.view)[card.id];
    for (var i = 0; i < card.paths.length; i++) {
      var item = el("li", "");
      var against = peers === undefined ? undefined : peers[card.paths[i]];
      var note = against === undefined ? "" : board.hintNote(board.view, against);
      var hint = note === "" ? chipNode({ label: card.paths[i] }) : chipNode({ label: card.paths[i], tone: "warn" });
      hint.className += " " + N.dialogPath;
      hint.title = note === "" ? card.paths[i] : card.paths[i] + " \u2014 " + note;
      item.appendChild(hint);
      // The separator is a text node, not generated content: a copy of this row is the fact the row
      // exists for, and a CSS comma is not copied. With it the row reads a, b, c — how the
      // transcript's paths: line spells the same list.
      if (i < card.paths.length - 1) item.appendChild(document.createTextNode(", "));
      pathList.appendChild(item);
    }

    var notes = document.getElementById("card-dialog-notes");
    notes.textContent = "";
    // Newest first: a note is why a card is opened, and the one just filed is the one a reader
    // is looking for. The dropped notes are the oldest, so the count that says they are gone
    // still ends the list — at the end they would have been.
    for (var j = card.notes.length - 1; j >= 0; j--) {
      var note = card.notes[j];
      // The prose is the record and reads at body size; who wrote it and when is its
      // footnote, so it follows the sentence instead of standing over it.
      var row = el("li", N.dialogNote);
      // A note is Markdown, read by the kit's one walk: its lines are paragraphs, a fence in it is
      // drawn as one, and the inline atoms inside are the shared renderer's, so a backtick, a bold
      // word or an ordinary URL reads as what it says, a target the policy refuses stays text, and
      // nothing a person typed can become markup. A note refuses a heading ladder and has no plan
      // row, so it passes the note policy rather than the document default.
      var text = el("div", N.dialogNoteText);
      renderProse(text, note.text, notePolicy);
      row.appendChild(text);
      var foot = el("p", N.dialogNoteFoot);
      foot.appendChild(el("span", N.dialogNoteBy, note.by));
      // The note's stamp is an age, so it is a stamp: a record left open on a quiet board counts
      // up with everything else rather than freezing where its last frame caught it.
      var at = el("span", N.dialogNoteAt, "");
      at.appendChild(board.stamp(note.at, "written {age}"));
      foot.appendChild(at);
      row.appendChild(foot);
      notes.appendChild(row);
    }
    // The count says how much is there, and a card with none says so in one line instead of
    // drawing an empty list under it: an empty box reads as a fact that failed to load.
    var count = document.getElementById("card-dialog-note-count");
    if (count) count.textContent = card.notes.length === 0 ? "" : " \u00b7 " + card.notes.length;
    var none = document.getElementById("card-dialog-no-notes");
    if (none) none.hidden = card.notes.length !== 0;
    var earlier = document.getElementById("card-dialog-earlier");
    earlier.hidden = card.notesDropped === 0;
    earlier.textContent = card.notesDropped === 0 ? "" : card.notesDropped + " earlier notes dropped";

    // A section whose every rung is empty is hidden whole, heading and all: a heading over
    // nothing reads as a missing fact rather than an absent one, and a backlog card would
    // open on four empty tables.
    for (var s = 0; s < SECTIONS.length; s++) {
      var section = document.getElementById("card-dialog-" + SECTIONS[s] + "-section");
      if (!section) continue;
      var rows = section.querySelectorAll("dd");
      var any = false;
      for (var r = 0; r < rows.length; r++) if (!rows[r].hidden) any = true;
      section.hidden = !any;
    }

    // A modal whose title changes is not announced, so walking with j/k says where it
    // landed: the position is counted over the cards as they are drawn, not as stored, so
    // a filter or a folded lane cannot make the number disagree with the screen.
    var where = document.getElementById("card-dialog-where");
    if (where) {
      var drawn = board.drawnCards();
      var at = 0;
      for (var k = 0; k < drawn.length; k++) {
        if (drawn[k].getAttribute("data-card") === String(card.id)) at = k + 1;
      }
      // Opened from the Team tab there is no drawn board to count along, so the line
      // names the card instead of claiming a position it cannot know.
      where.textContent = drawn.length === 0 ? card.title : "card " + at + " of " + drawn.length + ": " + card.title;
    }
  }

  /**
   * What the open record is drawn from: the card's revision, where it sits among the drawn cards,
   * and the two words the frame holds for whoever holds it.
   *
   * A frame fills the panel only when one of these moved. Everything else the panel prints is
   * either the card's own record — which the revision covers, because a write moves it — or a
   * stamp the ticker rewrites in place. The drawn ids are here because the record names its
   * position ("card 3 of 9"), and a card arriving in front of it moves that number without moving
   * this card; the two holder words are the frame's, not the card's, the same as on the face.
   */
  function panelSig(view, card) {
    var drawn = board.drawnCards();
    var ids = [];
    for (var i = 0; i < drawn.length; i++) ids.push(drawn[i].getAttribute("data-card"));
    var holder =
      card.owner === undefined
        ? ""
        : board.nameOf(view, card.owner) + "\u0000" + board.addressOf(view, card.owner);
    return card.id + "|" + card.rev + "|" + ids.join(",") + "|" + holder;
  }

  /**
   * Keep an open record current: fill it from the frame, or close it when its card left.
   *
   * The frame owns this rather than the open handler: a peer's note moves the card's
   * revision, and a panel left showing the record it was opened with is a page that lies
   * for as long as the tab stays open. What it must not do is rewrite the panel while a reader
   * has a selection in it: a provenance sentence, a contract line or a note is text a reader
   * copies, and a fill every frame destroyed that selection every five seconds and re-announced
   * the panel's live region with it.
   */
  board.syncDialog = function (view) {
    if (board.openId === undefined) return;
    var card = board.findCard(view, board.openId);
    if (card === undefined) {
      board.closeCard();
      return;
    }
    var sig = panelSig(view, card);
    if (board.openSig === sig) return;
    board.openSig = sig;
    fillDialog(card, view);
  };

  /** Fill and open the card dialog. */
  board.openCard = function (id) {
    var view = board.view;
    if (!view) return;
    var card = board.findCard(view, id);
    if (!card || !window.bfCard) return;
    board.openId = id;
    // A card a reader opened is one they have read, and it is where they are: the board
    // paints both marks from these two fields, so closing the record leaves the place.
    board.visited[id] = true;
    board.current = id;
    fillDialog(card, view);
    board.openSig = panelSig(view, card);
    board.markCards();
    window.bfCard.open();
  };

  board.closeCard = function () {
    if (window.bfCard) window.bfCard.close();
  };

  board.dialogOpen = function () {
    return window.bfCard ? window.bfCard.isOpen() : false;
  };

  var cardDialog = document.getElementById("board-card-dialog");
  if (cardDialog) {
    new MutationObserver(function () {
      if (!cardDialog.hidden) return;
      board.openId = undefined;
      board.openSig = undefined;
    }).observe(cardDialog, { attributes: true, attributeFilter: ["hidden"] });
  }
})();`;
