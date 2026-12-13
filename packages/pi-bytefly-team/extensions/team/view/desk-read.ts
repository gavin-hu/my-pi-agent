/**
 * The thread pane: the desk's right column, one message a row.
 *
 * The column is the thread the list is on, whole: a head that names the column and the card it is
 * about, then every message in the order they arrived — byline, what it still owes, the text, and,
 * under the text, the message's own register: the files it named, who else it reached, and the command
 * that answers it. The commands a reader can type close the thread.
 *
 * Three rules this module keeps:
 *
 * - **A message's facts are its own.** Two messages of one thread name different files and answer
 *   different asks, so nothing of that register is hoisted into a column of the thread's: it sits under
 *   the message it belongs to, one fact a line, and a path is never counted into a `+N` — the room is
 *   there, and a hidden fact is a fact the pane did not print.
 * - **The pane names the column, not the card.** The card's title is on the list's row, once; a head
 *   that repeated it would say the same sentence twice on one screen. The head carries the ref, which
 *   is three characters and ties the two columns together.
 * - **The width is given to the text.** The message takes the pane, and the pane is always the wider
 *   column, so nothing here caps a line — the person ruled that, and it is stated where it is decided.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

/** The thread pane's client, spliced into the page's bundle beside the desk's. */
export function readJs(): string {
	return readTemplate;
}

const readTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;

  /** The state a dot wears, worst first: the one a reader must act on moves to the front. */
  var STATE_RANK = { gone: 0, quiet: 1, absent: 2, unknown: 3, live: 4 };

  /** The word this page draws a state by — the one function every column reads, never a table here. */
  function wordFor(person) {
    return board.wordOf(person).word;
  }

  /** A state dot, with the word it stands for on the hover: a colour alone says nothing. */
  function dot(state) {
    var node = el("span", N.dot);
    node.setAttribute("data-state", state === undefined ? "unknown" : state);
    node.setAttribute("aria-hidden", "true");
    node.title = wordFor(state === undefined ? undefined : { state: state });
    return node;
  }

  /** The worst state among a message's recipients, which is the one worth a dot. */
  function worstOf(people) {
    var worst = undefined;
    for (var i = 0; i < people.length; i++) {
      var state = people[i].state === undefined ? "unknown" : people[i].state;
      if (worst === undefined || STATE_RANK[state] < STATE_RANK[worst]) worst = state;
    }
    return worst;
  }

  /** The first line of a message, which is what a row has room for: the whole of it is the reader's pane. */
  function firstLine(text) {
    return String(text).split("\n")[0];
  }
  board.firstLine = firstLine;

  /**
   * One end of a message: a dot, a name, and — on the hover — the address a peer would send to.
   *
   * The sender keeps the dot; a recipient is a name, because the state a reader must act on is the
   * sender's, and two dots a message over a thread of six is a wall of squares.
   */
  function endName(view, person, withDot) {
    var node = el("span", withDot ? N.mailFrom : N.mailTo);
    if (withDot) node.appendChild(dot(person.state));
    var name = board.nameOf(view, person);
    node.appendChild(el("span", N.mailName, name === "" ? person.label : name));
    var address = board.addressed(view, person);
    if (address !== name) node.title = "Addressed to " + address + ".";
    return node;
  }

  /** Every recipient of a broadcast, once: one name reads as one, and all (3) reads as three. */
  function recipients(view, to) {
    if (to.length === 1) return endName(view, to[0], false);
    var node = el("span", N.mailTo);
    node.appendChild(el("span", N.mailName, "all (" + to.length + ")"));
    var names = [];
    for (var i = 0; i < to.length; i++) names.push(board.addressed(view, to[i]));
    node.title = names.join(", ");
    return node;
  }

  /** The files a message named, one path a line in the mono face: a path is something a reader types. */
  function pathList(paths) {
    var list = el("ul", N.saidPaths);
    for (var i = 0; i < paths.length; i++) list.appendChild(el("li", "", paths[i]));
    return list;
  }

  /** One row of the register: its label, and the value the message gave it. */
  function fact(label, value) {
    var row = document.createElement("div");
    row.appendChild(el("dt", "", label));
    var cell = document.createElement("dd");
    cell.appendChild(value);
    row.appendChild(cell);
    return row;
  }

  /**
   * What a message owes and what places it, under its text.
   *
   * Three facts, and each is drawn only when it says something the byline cannot: the files it named,
   * the people a broadcast reached with the state each is in, and the command that answers it. A single
   * live recipient is already the byline's recipient slot, so repeating it here would be the same word twice.
   */
  function factsOf(view, message) {
    var rows = [];
    var named = message.paths === undefined ? [] : message.paths;
    if (named.length > 0) rows.push(fact("files", pathList(named)));
    var spread = message.to.length > 1;
    var gone = false;
    for (var t = 0; t < message.to.length; t++) if (message.to[t].state !== undefined && message.to[t].state !== "live") gone = true;
    if (spread || gone) {
      var said = [];
      for (var i = 0; i < message.to.length; i++) said.push(board.nameOf(view, message.to[i]) + " (" + wordFor(message.to[i]) + ")");
      rows.push(fact("reaches", document.createTextNode(said.join(", "))));
    }
    rows.push(fact("reply", el("code", "", 'team send \u2026 replyTo "' + message.id + '"')));
    var list = document.createElement("dl");
    list.className = N.saidFacts;
    for (var r = 0; r < rows.length; r++) list.appendChild(rows[r]);
    return list;
  }

  /** One message: who said it, what it owes, what it said, and what places it. */
  function said(view, message, on) {
    var article = el("article", N.said);
    if (on) article.setAttribute("data-on", "true");
    var who = el("div", N.saidWho);
    who.appendChild(el("span", N.mailKind, message.kind));
    who.appendChild(endName(view, message.from, true));
    var arrow = el("span", N.mailArrow, "\u2192");
    arrow.setAttribute("aria-hidden", "true");
    who.appendChild(arrow);
    who.appendChild(recipients(view, message.to));
    who.appendChild(board.stamp(message.at, undefined, true));
    article.appendChild(who);
    if (message.owed !== "read") article.appendChild(el("p", N.mailDebt, board.debtWord(message.owed)));
    var lines = String(message.text).split("\n");
    var whole = el("p", N.mailWhole);
    whole.appendChild(el("span", N.mailSubject, lines.shift() || ""));
    if (lines.length > 0) whole.appendChild(document.createTextNode("\n" + lines.join("\n")));
    article.appendChild(whole);
    article.appendChild(factsOf(view, message));
    return article;
  }

  /** The commands a reader types for this thread: the page reads, and these are the moves it cannot make. */
  function doors(thread) {
    var list = el("ul", N.saidDoors);
    list.title = "This page reads: these are the commands a reader types";
    list.appendChild(el("li", "", "team read marks this told"));
    if (thread.card !== undefined) list.appendChild(el("li", "", "card show #" + thread.key));
    return list;
  }

  /**
   * The pane's head: the column's name, the card's ref, and how many messages the thread holds.
   *
   * It is a caption like the two beside it — a dot, a word, a trailing fact and the 2px rule under it in
   * the card's lane role — because three heads that disagreed by a few pixels read as a rendering fault.
   * Its trailing fact is the count, so the ref sits beside the word and the count lands on the rule's end.
   */
  function head(thread) {
    var node = el("div", N.deskHead);
    node.setAttribute("data-lane", thread.card === undefined ? "muted" : thread.card.lane);
    var mark = el("span", "bf-lane__dot", "\u25a0");
    mark.setAttribute("aria-hidden", "true");
    node.appendChild(mark);
    node.appendChild(document.createTextNode("thread"));
    var ref = el("span", N.deskHeadRef, thread.key === "none" ? "no card" : "#" + thread.key);
    node.appendChild(ref);
    node.appendChild(el("span", "bf-section__count", board.plural(thread.messages.length, "message")));
    return node;
  }

  /**
   * What the pane prints besides the text, as the signature that says those facts moved.
   *
   * Every fact the pane draws, not only the ones carried from the frame's own fields: a settling reply
   * leaves a debt line without touching who sent it, and a pane keyed on the ends alone keeps saying
   * "owes an answer" over an answer the record already has (#1713). The names are in it because a rename
   * is a fact the pane prints too.
   */
  board.readFacts = function (view, thread) {
    if (thread === undefined) return "-";
    var parts = ["thread=" + thread.key];
    for (var m = 0; m < thread.messages.length; m++) {
      var message = thread.messages[m];
      parts.push("m=" + message.id + ":" + message.at + ":" + message.owed + ":" + board.nameOf(view, message.from));
      for (var t = 0; t < message.to.length; t++) parts.push("to=" + message.to[t].id + ":" + board.nameOf(view, message.to[t]) + ":" + wordFor(message.to[t]));
      var named = message.paths === undefined ? [] : message.paths;
      if (named.length > 0) parts.push("paths=" + named.join(","));
    }
    if (thread.card !== undefined) parts.push("card=" + thread.card.id + ":" + thread.card.title + ":" + thread.card.lane);
    return parts.join(";");
  };

  /** The thread, drawn into the pane: one call, so the desk never reaches inside this column. */
  board.fillRead = function (slot, view, thread) {
    slot.appendChild(head(thread));
    var on = thread.messages.length > 0 && thread.messages[0].id === board.mailId ? 0 : -1;
    if (on < 0) {
      for (var i = 0; i < thread.messages.length; i++) if (thread.messages[i].id === board.mailId) on = i;
    }
    for (var m = 0; m < thread.messages.length; m++) slot.appendChild(said(view, thread.messages[m], m === on));
    slot.appendChild(doors(thread));
  };
})();`;
