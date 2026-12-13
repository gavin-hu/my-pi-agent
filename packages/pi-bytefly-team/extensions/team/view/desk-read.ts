/**
 * The messages column: the one message a reader is on, whole, and the facts that place it.
 *
 * The column is the third of the desk's three: `desk-cards.ts` is the index the tab opens on, `desk.ts`
 * is the mail that names them, and this is the reading surface. It is its own module because it is the
 * one pane a reader reads rather than scans: the text at a measure, the subject weighted over it, the
 * card's or the reply's other messages as one-line fences, the facts underneath, and the doors the page
 * cannot press — all of it drawn from the same snapshot and none of it a second state.
 *
 * The list draws a row's two ends with `board.mailWho`/`board.mailRecipients` and its subject with
 * `board.firstLine`, so a name and a subject read the same in both columns; the card a message names is
 * `board.deskCardOf`, the key the cards column groups by. Same rule as the rest of the client: every
 * value arrives as `textContent`.
 */

/** The messages column's client, spliced into the page's bundle beside the desk's. */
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

  /**
   * A state dot, with the word it stands for on the hover: a colour alone says nothing.
   *
   * Here because this is the pane that draws one: the desk has no session list any more, so the only
   * dots on it are a message's two ends (#1716).
   */
  function dot(state) {
    var node = el("span", N.dot);
    node.setAttribute("data-state", state === undefined ? "unknown" : state);
    node.setAttribute("aria-hidden", "true");
    node.title = wordFor(state === undefined ? undefined : { state: state });
    return node;
  }
  board.deskDot = dot;

  /** The worst state among a message's recipients, which is the one worth a dot. */
  function worstOf(people) {
    var worst = undefined;
    for (var i = 0; i < people.length; i++) {
      var state = people[i].state === undefined ? "unknown" : people[i].state;
      if (worst === undefined || STATE_RANK[state] < STATE_RANK[worst]) worst = state;
    }
    return worst;
  }

  /** One name, with every other word for it on the hover: the desk is the surface that has the room. */
  function who(view, person) {
    var name = board.nameOf(view, person);
    var address = board.addressed(view, person);
    var node = el("span", N.mailFrom);
    node.appendChild(board.deskDot(person.state));
    node.appendChild(el("span", N.mailName, name === "" ? person.label : name));
    if (address !== name) node.title = "Addressed to " + address + ".";
    return node;
  }
  board.mailWho = who;

  /** Every recipient of a broadcast, once: one name reads as one, and all (3) reads as three. */
  function recipients(view, to) {
    var node = el("span", N.mailTo);
    node.appendChild(board.deskDot(worstOf(to)));
    if (to.length === 1) {
      var name = board.nameOf(view, to[0]);
      node.appendChild(el("span", N.mailName, name === "" ? to[0].label : name));
      // The address a peer sends to is never dropped: it is the hover where the name is the heading.
      var address = board.addressed(view, to[0]);
      if (address !== name) node.title = "Addressed to " + address + ".";
      return node;
    }
    node.appendChild(el("span", N.mailName, "all (" + to.length + ")"));
    var names = [];
    for (var i = 0; i < to.length; i++) names.push(board.addressed(view, to[i]));
    node.title = names.join(", ");
    return node;
  }
  board.mailRecipients = recipients;

  /** The first line of a message, which is what a row has room for: the whole of it is the reader's pane. */
  function firstLine(text) {
    return String(text).split("\n")[0];
  }
  board.firstLine = firstLine;

  /** The card a message names, when the board still holds it: the key the cards column groups by. */
  function cardOf(view, message) {
    return board.deskCardOf(view, message);
  }

  /**
   * The facts a message wears under its text.
   *
   * The rail's two — a broadcast's recipients and the files a message named — and the two that place it:
   * the card it is about and the message it answers. One list, because a fact a reader has to reach a
   * fourth column for is a fact the desk did not print.
   */
  function factsOf(view, message) {
    var rows = [];
    var card = cardOf(view, message);
    if (card !== undefined) {
      var lane = board.laneOf(view, card.lane);
      var said = [lane === undefined ? card.lane : lane.label.toLowerCase()];
      if (card.owner !== undefined) said.push(board.nameOf(view, card.owner));
      rows.push({ label: "about", text: "#" + card.id + " " + card.title, rest: said.join(" \u00b7 "), card: card });
    } else if (message.about !== undefined) {
      rows.push({ label: "about", text: String(message.about) });
    }
    var paths = message.paths === undefined ? [] : message.paths;
    if (paths.length > 0) rows.push({ label: "paths", text: paths.join(" \u00b7 "), paths: paths });
    if (message.to.length > 1) {
      var names = [];
      for (var i = 0; i < message.to.length; i++) {
        names.push(board.nameOf(view, message.to[i]) + " (" + wordFor(message.to[i]) + ")");
      }
      rows.push({ label: "to", text: names.join(", ") });
    }
    if (message.replyTo !== undefined) rows.push({ label: "re", text: String(message.replyTo) });
    return rows;
  }

  /** The card a message is about, as the one control in the block: the record is a press away. */
  function aboutLink(card, text) {
    var link = el("button", N.mailFactLink, text);
    link.type = "button";
    link.setAttribute("data-card", card.id);
    // A press opens the record, so the block's one control reports the sheet it opens.
    link.setAttribute("aria-haspopup", "dialog");
    link.title = "Open the card this message is about";
    link.addEventListener("click", function () {
      board.openCard(card.id);
    });
    return link;
  }

  /** The facts as the labels and values a reader scans: a label, then what it says. */
  function factsBlock(view, message) {
    var rows = factsOf(view, message);
    if (rows.length === 0) return undefined;
    var list = el("dl", N.mailFacts);
    for (var i = 0; i < rows.length; i++) {
      list.appendChild(el("dt", "", rows[i].label));
      var value = el("dd", "");
      if (rows[i].card !== undefined) {
        value.appendChild(aboutLink(rows[i].card, rows[i].text));
        if (rows[i].rest !== "") value.appendChild(document.createTextNode(" " + rows[i].rest));
      } else if (rows[i].paths !== undefined) {
        // A path is something a reader types, so it is one to a line and in the mono face, the shape the
        // card dialog already gives its own list.
        var paths = el("ul", N.mailPaths);
        for (var p = 0; p < rows[i].paths.length; p++) paths.appendChild(el("li", "", rows[i].paths[p]));
        value.appendChild(paths);
      } else {
        value.appendChild(document.createTextNode(rows[i].text));
      }
      list.appendChild(value);
    }
    return list;
  }

  /**
   * Whether a reply answers an ask, in the record's own words.
   *
   * A replyTo names the ask's id, or the key its asker minted — the rule inboxAsk states on the bus's
   * side, and the one the ledger's answered reads. The chain and the debt line must agree about what an
   * answer is: an ask settled by its key with no fence beside it reads as a question the pane lost.
   */
  function answers(reply, asked) {
    if (reply.replyTo === undefined) return false;
    return reply.replyTo === asked.id || (asked.key !== undefined && reply.replyTo === asked.key);
  }

  /**
   * The other messages this one is read with: the same card when it names one, else the reply it answers
   * or the reply that answers it. A thread is the unit a reader reads, and one message is a fragment of it.
   *
   * The visible set, never the whole bus: a fence that named a message the list is not drawing would
   * select a row selectedOf cannot find, and the address would name a message the column does not hold
   * (#1713).
   */
  function threadOf(view, message) {
    var key = board.cardKey(message);
    var items = board.messagesOf(view);
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var other = items[i];
      if (other.id === message.id) continue;
      if (key !== undefined && board.cardKey(other) === key) out.push(other);
      else if (answers(other, message) || answers(message, other)) out.push(other);
    }
    return out;
  }

  /** One earlier message of this card or chain, as a line a press opens: the whole of it is one press away. */
  function fence(view, message) {
    var button = el("button", N.mailFence);
    button.type = "button";
    button.setAttribute("data-mail", message.id);
    button.appendChild(el("span", N.mailFenceWho, board.nameOf(view, message.from)));
    button.appendChild(el("span", N.mailFenceText, firstLine(message.text)));
    button.appendChild(board.stamp(message.at, undefined, true));
    button.title = message.text;
    button.addEventListener("click", function () {
      board.showMail(message.id);
    });
    return button;
  }

  /** The doors a reader types, named under the text: the page reads, and these are the moves it cannot make. */
  function doorsLine(view, message) {
    var key = board.cardKey(message);
    var said = ['team send \u2026 replyTo "' + message.id + '"'];
    if (key !== undefined) said.unshift("card show #" + key);
    var line = el("p", N.mailDoors, "team read marks this told \u00b7 " + said.join(" \u00b7 "));
    line.title = "This page reads: these are the commands a reader types";
    return line;
  }

  /** The selected message, whole: what it is, what it owes, the text at the desk's measure, its chain, its facts. */
  function messagePane(view, message) {
    var head = el("div", N.mailHead);
    head.appendChild(el("span", "bf-tag", message.kind));
    head.appendChild(who(view, message.from));
    var arrow = el("span", N.mailArrow, "\u2192");
    arrow.setAttribute("aria-hidden", "true");
    head.appendChild(arrow);
    head.appendChild(recipients(view, message.to));
    head.appendChild(board.stamp(message.at, undefined, false));
    // The way back is the narrow layout's whole navigation: one pane at a time cannot keep the list, so
    // the message says what a reader presses to return to the list they came from.
    var back = el("button", "bf-btn " + N.mailBack, "\u2190 mail");
    back.type = "button";
    back.addEventListener("click", function () {
      board.showMail(undefined);
    });
    var parts = [back, head];
    // What the message still owes: the row promised it, and the pane is where it is acted on — the one
    // fact the list printed and the message did not.
    if (message.owed !== "read") {
      var debt = el("p", N.mailDebt, board.debtWord(message.owed));
      if (message.to.length === 1) debt.appendChild(document.createTextNode(" \u00b7 " + board.nameOf(view, message.to[0])));
      parts.push(debt);
    }
    // The subject is the first line and the body is the rest: a message has no subject field, and the line
    // that leads it is the one every surface reads as its name.
    var lines = String(message.text).split("\n");
    var subject = lines.shift() || "";
    var whole = el("p", N.mailWhole);
    whole.appendChild(el("span", N.mailSubject, subject));
    if (lines.length > 0) whole.appendChild(document.createTextNode("\n" + lines.join("\n")));
    parts.push(whole);
    var others = threadOf(view, message);
    if (others.length > 0) {
      var chain = el("ul", N.mailChain);
      for (var i = 0; i < others.length; i++) {
        var item = el("li", "");
        item.appendChild(fence(view, others[i]));
        chain.appendChild(item);
      }
      parts.push(chain);
    }
    parts.push(factsBlock(view, message));
    parts.push(doorsLine(view, message));
    return parts;
  }

  /**
   * What the message pane prints besides the text, as the signature that says those facts moved.
   *
   * Every fact the pane draws, not only the ones it carries from the frame's own fields: a settling reply
   * leaves the debt line and adds a fence without touching who sent it, who it reached, or the fact rows,
   * and a pane keyed on those alone keeps saying "owes an answer" over an answer the record already has
   * (#1713). The names are in it because a rename is a fact the pane prints too.
   */
  function readFacts(view, message) {
    var parts = ["from=" + board.nameOf(view, message.from) + ":" + wordFor(message.from)];
    for (var i = 0; i < message.to.length; i++) {
      parts.push("to=" + message.to[i].id + ":" + board.nameOf(view, message.to[i]) + ":" + wordFor(message.to[i]));
    }
    // The debt line is a record fact: an answer that settles the ask has to leave it.
    parts.push("owed=" + message.owed);
    var rows = factsOf(view, message);
    for (var r = 0; r < rows.length; r++) {
      parts.push(rows[r].label + "=" + rows[r].text + (rows[r].rest === undefined ? "" : "|" + rows[r].rest));
    }
    // The fences, in the order the pane draws them: the ids and the arrival they print, and the name beside
    // each — the thread is read from the visible set, so a landing message is what moves this.
    var others = threadOf(view, message);
    for (var o = 0; o < others.length; o++) {
      parts.push("fence=" + others[o].id + ":" + others[o].at + ":" + board.nameOf(view, others[o].from));
    }
    return parts.join(";");
  }
  board.readFacts = readFacts;

  /** The message, drawn into the pane: one call, so the desk never reaches inside this column. */
  board.fillRead = function (slot, view, message) {
    var parts = messagePane(view, message);
    for (var p = 0; p < parts.length; p++) if (parts[p]) slot.appendChild(parts[p]);
  };
})();`;
