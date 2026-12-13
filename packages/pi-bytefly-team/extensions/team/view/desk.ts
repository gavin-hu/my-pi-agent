/**
 * The Mails desk: the bus's tab as a place to read, not a queue to clear.
 *
 * Two panes, and the cards column beside them answers the third question:
 *
 * - **The cards column** (`desk-cards.ts`) is the index the tab is opened by: one row per card a message
 *   names, newest first, with the who filter at its head. It is not a list of sessions — the sessions are
 *   the filter over the mail, and `here` is the roster a reader reads — and it is the column the mails
 *   pane is narrowed by.
 * - **The list** is what arrived from, to, or about the selected session, newest first — one row per
 *   message: who sent it, who it reached, what it still owes, and the first line of what it says. With
 *   a session selected the end that is that session is not printed, because the filter already said it.
 * - **The message** is the selected one, whole, at a measure: a head of facts, a rule, the text, and
 *   the facts underneath that place it — the card it is about, the files it named, every recipient of a
 *   broadcast with its state, and the message it answers. Those live here rather than in a fourth
 *   column, because a track that is `display:none` at 1024 is a fact a reader cannot reach, and the two
 *   the rail held were printed nowhere else.
 *
 * Nothing here writes. The page reads the bus, and marking mail read is a write: the attention mark is
 * what a message still owes, which is a fact the ledger already decided.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

import { CARDS_CSS } from "./desk-cards.ts";
import { WHO_CSS } from "./desk-who.ts";

/** The desk's client, spliced into the page's one body beside the other fragments. */
export function deskJs(): string {
	return deskTemplate;
}

const deskTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var chipNode = board.chipNode;
  var paneHead = board.paneHead;
  var plural = board.plural;
  var unreadableText = board.unreadableText;
  // The aggregate row's id, published by the who pane: one literal in the bundle, and this is its reader.
  var ALL = board.EVERYONE_ID;

  /** What a message still owes, in the words the row prints. "read" is nothing, and draws no chip. */
  var DEBT_WORD = { answer: "owes an answer", start: "owes a start", nobody: "nobody to read" };

  /** The state a dot wears, worst first: the one a reader must act on moves to the front. */
  var STATE_RANK = { gone: 0, quiet: 1, absent: 2, unknown: 3, live: 4 };

  /** The word this page draws a state by — the one function every column reads, never a table here. */
  function wordFor(person) {
    return board.wordOf(person).word;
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

  /** The desk's three panes, once each: a frame paints them and moves nothing else. */
  function tracks() {
    if (board.deskPanes !== undefined) return board.deskPanes;
    var root = document.getElementById("board-desk");
    var list = document.getElementById("board-desk-list");
    var read = document.getElementById("board-desk-read");
    if (!root || !list || !read) return undefined;
    board.deskPanes = { root: root, list: list, read: read };
    return board.deskPanes;
  }

  /** Refill one pane, but only when what it draws has moved: a frame leaves a reader's scroll alone. */
  function fillTrack(slot, sig, build) {
    if (slot.getAttribute("data-sig") === sig) return;
    slot.setAttribute("data-sig", sig);
    slot.textContent = "";
    build(slot);
  }

  function whoSelected(rows) {
    for (var i = 0; i < rows.length; i++) if (rows[i].id === board.whoId) return rows[i];
    return rows[0];
  }

  // The card a message names, when the board still holds it: desk-cards.ts owns the key a message's
  // about is filed under, so this pane asks the same function the cards column groups by.
  function cardOf(view, message) {
    return board.deskCardOf(view, message);
  }

  /** The selected message, or undefined when the address names one this list no longer holds. */
  function selectedOf(items) {
    if (board.mailId === undefined) return undefined;
    for (var i = 0; i < items.length; i++) if (items[i].id === board.mailId) return items[i];
    return undefined;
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

  /** The first line of a message, which is what a row has room for: the whole of it is the reader's pane. */
  function firstLine(text) {
    return String(text).split("\n")[0];
  }

  /**
   * A card's own head over the mail about it: the ref, the title, the count, and a press that narrows to it.
   *
   * It wears the caption's box at the caption's height, because it is a head in the column the list's own
   * caption heads: a section drawing a second kind of head would make one scroll box read as two.
   */
  function sectionHead(view, group) {
    var head = el("button", N.mailGroup);
    head.type = "button";
    head.setAttribute("data-card", group.key);
    var dot = el("span", "bf-lane__dot", "\u25a0");
    dot.setAttribute("aria-hidden", "true");
    head.appendChild(dot);
    head.appendChild(el("span", N.mailGroupRef, group.key === "none" ? "no card" : "#" + group.key));
    head.appendChild(
      el("span", N.mailGroupTitle, group.card === undefined ? (group.key === "none" ? "mail that names no card" : "the card is gone") : group.card.title)
    );
    head.appendChild(el("span", "bf-section__count", String(group.messages.length)));
    head.setAttribute("aria-label", (group.key === "none" ? "no card" : "#" + group.key) + ", " + plural(group.messages.length, "message"));
    head.title = "Narrow the desk to this card";
    head.addEventListener("click", function () {
      board.showCard(group.key);
    });
    return head;
  }

  /**
   * One message in the list: who, what it owes, when, and the line of it a row can hold.
   *
   * The scope is the who row the list is filtered by. Its own end is not printed — a column of rows that
   * all end in the same name is a column of rows saying nothing — and a message a session sent to
   * itself keeps both, because dropping both would leave a row that belongs to nobody.
   *
   * One row is the list's tab stop, not all forty: the listbox is entered where the reader is reading,
   * and j and k walk the mark from there.
   */
  function mailRow(view, message, selected, scope, tabbable, single) {
    var row = el("li", "bf-row " + N.mail);
    row.setAttribute("data-mail", message.id);
    row.setAttribute("role", "option");
    row.setAttribute("tabindex", tabbable ? "0" : "-1");
    row.setAttribute("aria-selected", selected ? "true" : "false");
    var body = el("div", N.mailBody);
    var line = el("div", "bf-row__meta");
    // The kind is the row's first word, because an ask and an event are read differently and the list is
    // where a reader decides which to open. It is ink rather than a tag: a chip would be a second paper on
    // a row that wears none.
    line.appendChild(el("span", N.mailKind, message.kind));
    var fromIsWho = scope.id !== ALL && message.from.id === scope.id;
    var toIsWho = scope.id !== ALL && message.to.length === 1 && message.to[0].id === scope.id;
    var keepBoth = fromIsWho && toIsWho;
    var printFrom = keepBoth || !fromIsWho;
    var printTo = keepBoth || !toIsWho;
    if (printFrom) line.appendChild(who(view, message.from));
    // The arrow is only the join between two ends: an arrow with nothing after it says a fact was cut.
    if (printFrom && printTo) {
      var arrow = el("span", N.mailArrow, "\u2192");
      arrow.setAttribute("aria-hidden", "true");
      line.appendChild(arrow);
    }
    if (printTo) line.appendChild(recipients(view, message.to));
    if (message.owed !== "read") {
      line.appendChild(chipNode({ label: DEBT_WORD[message.owed] || message.owed, tone: "muted" }));
    }
    if (single) {
      // A card with one message is a row, and the ref is what says so: pressing it narrows the desk to the
      // card, which is the section this row would have been.
      var key = board.cardKey(message);
      if (key !== undefined) {
        var chip = el("button", N.mailCard, "#" + key);
        chip.type = "button";
        chip.title = "Narrow the desk to this card";
        chip.addEventListener("click", function (event) {
          event.stopPropagation();
          board.showCard(key);
        });
        line.appendChild(chip);
      }
    }
    line.appendChild(board.stamp(message.at, undefined, true));
    body.appendChild(line);
    body.appendChild(el("p", N.mailText, firstLine(message.text)));
    row.appendChild(body);
    row.title = board.addressed(view, message.from) + " \u2192 " + message.to.map(function (each) { return board.addressed(view, each); }).join(", ") + ": " + message.text;
    function open(event) {
      if (event !== undefined && event.type === "keydown") {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
      }
      board.showMail(message.id);
      // The narrow layout shows one pane, so opening a row hides the list the row was in: the keyboard
      // follows the message it opened rather than staying on a node with no box.
      followRead();
    }
    row.addEventListener("click", open);
    row.addEventListener("keydown", open);
    return row;
  }

  /** After a selection: move focus into the message when the list it came from is not on screen. */
  function followRead() {
    var list = document.getElementById("board-desk-list");
    var read = document.getElementById("board-desk-read");
    if (list === null || read === null) return;
    if (list.getClientRects().length === 0) read.focus();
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
   * The other messages this one is read with: the same card when it names one, else the reply it answers
   * or the reply that answers it. A thread is the unit a reader reads, and one message is a fragment of it.
   */
  function threadOf(view, message) {
    var key = board.cardKey(message);
    var items = board.itemsOf(view);
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var other = items[i];
      if (other.id === message.id) continue;
      if (key !== undefined && board.cardKey(other) === key) out.push(other);
      else if (other.replyTo === message.id || message.replyTo === other.id) out.push(other);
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
      var debt = el("p", N.mailDebt, DEBT_WORD[message.owed] || message.owed);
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

  /** What the message pane prints besides the text, as the signature that says those facts moved. */
  function readFacts(view, message) {
    var parts = [wordFor(message.from)];
    for (var i = 0; i < message.to.length; i++) parts.push(message.to[i].id + ":" + wordFor(message.to[i]));
    var rows = factsOf(view, message);
    for (var r = 0; r < rows.length; r++) {
      parts.push(rows[r].label + "=" + rows[r].text + (rows[r].rest === undefined ? "" : "|" + rows[r].rest));
    }
    return parts.join(";");
  }

  /**
   * One frame on the desk.
   *
   * The two panes have two signatures, because they move on different clocks: a message landing must not
   * rebuild the text somebody is reading, and selecting a row must not rebuild the list it sits in — except
   * for the facts that name the selected one, which the read pane's own signature carries. The cards
   * column keeps its own signature, in its own module.
   */
  board.renderDesk = function (view) {
    var shell = tracks();
    if (shell === undefined) return;
    var items = board.itemsOf(view);
    var page = view.mail === undefined ? { items: [], remaining: 0, unheld: 0 } : view.mail;
    var remaining = page.remaining === undefined ? 0 : page.remaining;
    var unheld = page.unheld === undefined ? 0 : page.unheld;
    var scopeId = board.whoId === undefined ? ALL : board.whoId;
    var scope = { id: scopeId, name: board.whoNameOf(view, scopeId) };
    var shown = board.messagesOf(view);
    // The drawn order is the cards' order, and each card's messages keep the desk's newest-first order:
    // the list is a set of sections, and a reader's j walks it in the order it reads.
    var groups = board.cardGroupsOf(view);
    if (board.cardId !== undefined) {
      var narrowed = [];
      for (var n = 0; n < groups.length; n++) if (groups[n].key === board.cardId) narrowed.push(groups[n]);
      groups = narrowed;
    }
    var drawn = [];
    for (var g = 0; g < groups.length; g++) for (var m = 0; m < groups[g].messages.length; m++) drawn.push(groups[g].messages[m]);
    var addressed = selectedOf(drawn);
    // The newest message is what a desk opens on, so the message pane is never an instruction to a reader
    // who has not clicked yet — and the closed fact is the one that stops it coming back: Esc said no.
    var showing = addressed === undefined && board.mailClosed !== true && drawn.length > 0 ? drawn[0] : addressed;
    board.deskMail = showing === undefined ? undefined : showing.id;
    board.deskShown = [];
    for (var s = 0; s < drawn.length; s++) board.deskShown.push(drawn[s].id);
    shell.root.setAttribute("data-reading", showing === undefined ? "false" : "true");

    var listSig = ["mail:" + shown.length + "/" + remaining + "/" + unheld + "/" + scope.id + "/" + (board.cardId || ALL)];
    listSig.push("sel:" + (showing === undefined ? "-" : showing.id));
    for (var i = 0; i < shown.length; i++) {
      var ends = [];
      for (var t = 0; t < shown[i].to.length; t++) ends.push(shown[i].to[t].id + ":" + (shown[i].to[t].state || ""));
      listSig.push(shown[i].id + ":" + shown[i].owed + ":" + shown[i].at + ":" + (shown[i].from.state || "") + ":" + ends.join(",") + ":" + (shown[i].about || ""));
    }
    for (var g = 0; g < groups.length; g++) {
      listSig.push("card:" + groups[g].key + ":" + (groups[g].card === undefined ? "" : groups[g].card.title));
    }
    fillTrack(shell.list, listSig.join("|"), function (slot) {
      var refused = page.refused === undefined ? [] : page.refused;
      // A file this build cannot parse is not a row and not a count: it is a note under the caption,
      // drawn first, so an inbox whose only file is that one does not read as quiet.
      if (refused.length > 0) slot.appendChild(el("p", N.teamEmpty, unreadableText(refused)));
      // A count under a filter is this filter's own; the total is the bus's, and a share of it would be
      // a number this pane cannot keep, so only the everyone row states one.
      // The caption names the column, and the count is the messages under the filter: a card's own count is
      // on its head, and the total is the bus's, so only everyone states one.
      slot.appendChild(paneHead("mails", shown.length, scope.id === ALL ? items.length + remaining : undefined, remaining > 0 ? "accent" : undefined));
      if (drawn.length > 0) {
        var tabbable = showing === undefined ? drawn[0].id : showing.id;
        for (var g = 0; g < groups.length; g++) {
          var group = groups[g];
          // A card with one message is a row wearing its ref; a card with more is a section, because the
          // grouping has to save a reader work rather than add a head.
          var sectioned = group.messages.length > 1 || board.cardId !== undefined;
          if (sectioned) slot.appendChild(sectionHead(view, group));
          var list = el("ul", N.deskListBody);
          list.setAttribute("role", "listbox");
          list.setAttribute(
            "aria-label",
            sectioned ? "Mail about #" + group.key : scope.id === ALL ? "Mail, newest first" : "Mail with " + scope.name + ", newest first"
          );
          for (var r = 0; r < group.messages.length; r++) {
            var message = group.messages[r];
            list.appendChild(mailRow(view, message, showing !== undefined && showing.id === message.id, scope, message.id === tabbable, !sectioned));
          }
          slot.appendChild(list);
        }
      } else {
        slot.appendChild(
          el(
            "p",
            N.teamEmpty,
            scope.id === ALL ? "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send" : "nothing to or from " + scope.name + " \u2014 pick another name, or everyone"
          )
        );
      }
      // What the cap left out, and the mail nobody holds: the two numbers that keep a deep inbox and a
      // pruned one from reading as a quiet desk. Both count the whole bus, so under a filter they say so.
      if (remaining > 0) {
        slot.appendChild(el("p", N.teamEmpty, plural(remaining, "older message") + (scope.id === ALL ? "" : " across the whole bus, not only " + scope.name)));
      }
      if (unheld > 0) {
        slot.appendChild(
          el("p", N.teamEmpty, plural(unheld, "message") + " in " + (unheld === 1 ? "an inbox" : "inboxes") + " nobody holds \u2014 /mails \u00b7 Unheld ends " + (unheld === 1 ? "it" : "them"))
        );
      }
    });

    fillTrack(shell.read, showing === undefined ? "-" : showing.id + ":" + readFacts(view, showing), function (slot) {
      if (showing === undefined) {
        slot.appendChild(el("p", N.teamEmpty, "pick a message \u2014 j and k walk the list, and the id in the address opens the one you are on"));
        return;
      }
      var parts = messagePane(view, showing);
      for (var p = 0; p < parts.length; p++) if (parts[p]) slot.appendChild(parts[p]);
    });

    // A row a reader cannot see is a row j did not walk to: one scroll per selection, never per frame —
    // a frame that scrolled on its own would take a reader's place every time a peer wrote.
    if (board.deskMail !== undefined && board.deskScrolled !== board.deskMail) {
      var row = shell.list.querySelector('[data-mail="' + board.deskMail + '"]');
      if (row !== null && row.scrollIntoView !== undefined) row.scrollIntoView({ block: "nearest" });
      board.deskScrolled = board.deskMail;
    }
  };

  /** The address is the desk's whole state: which session, which card, and which message, or none. */
  function writeAddress() {
    var url = new URL(window.location.href);
    if (board.whoId === undefined || board.whoId === ALL) url.searchParams.delete("who");
    else url.searchParams.set("who", board.whoId);
    if (board.cardId === undefined || board.cardId === ALL) url.searchParams.delete("card");
    else url.searchParams.set("card", board.cardId);
    if (board.mailId === undefined) url.searchParams.delete("id");
    else url.searchParams.set("id", board.mailId);
    window.history.replaceState(null, "", url.toString());
  }

  /**
   * Open one message, or put the desk back to the list.
   *
   * The address is the selection: a reader copies the row they mean, and a reload lands on it. The id is
   * rewritten rather than pushed, because walking a list with j is one place in one page, not a history.
   *
   * Closing is a fact of its own rather than the absence of one: with the address silent the desk opens
   * the newest message, so a close that only forgot the id would be undone by the next frame.
   */
  board.showMail = function (id) {
    board.mailId = id;
    board.mailClosed = id === undefined;
    writeAddress();
    if (board.view) board.renderDesk(board.view);
  };

  /**
   * Narrow the list to one session, or to everyone.
   *
   * The who is the address's other half, and the message it was showing is kept only while the new
   * filter still holds it: a link that says "gavin's mail, message m-1" is a link that must name
   * gavin's mail.
   */
  board.showWho = function (id) {
    board.whoId = id === undefined ? ALL : id;
    board.whoOpen = false;
    // A reader who has just chosen a partner wants that partner's mail open, not the pane they closed.
    board.mailClosed = false;
    var view = board.view;
    if (view !== undefined) board.keepCardIn(view);
    var shown = view === undefined ? [] : board.messagesOf(view);
    var keep = false;
    for (var i = 0; i < shown.length; i++) if (shown[i].id === board.mailId) keep = true;
    if (!keep) board.mailId = undefined;
    writeAddress();
    if (view !== undefined) {
      board.renderCards(view);
      board.renderDesk(view);
    }
  };

  /**
   * Narrow the mails column to one card, or back to every card.
   *
   * The card is the address's third selection, and a message it no longer holds is dropped the way a
   * filter change drops one: a link that says "#1607, message m-3" must name a message in #1607.
   */
  board.showCard = function (key) {
    board.cardId = key === undefined || key === ALL ? undefined : key;
    board.mailClosed = false;
    var view = board.view;
    var shown = view === undefined ? [] : board.messagesOf(view);
    var keep = false;
    for (var i = 0; i < shown.length; i++) if (shown[i].id === board.mailId) keep = true;
    if (!keep) board.mailId = undefined;
    writeAddress();
    if (view !== undefined) {
      board.renderCards(view);
      board.renderDesk(view);
    }
  };

  /** The message the desk is on, and the list it is in: the two facts the keys move between. */
  function stepMail(delta) {
    var items = board.deskShown === undefined ? [] : board.deskShown;
    if (items.length === 0) return true;
    var at = -1;
    for (var i = 0; i < items.length; i++) if (items[i] === board.deskMail) at = i;
    var next = at < 0 ? (delta > 0 ? 0 : items.length - 1) : (at + delta + items.length) % items.length;
    board.showMail(items[next]);
    return true;
  }

  /**
   * The desk's half of the keyboard: true when the key was the desk's.
   *
   * The page binds j and k for the cards, and the mails tab draws no cards — so on this tab the same keys
   * walk the messages, which is the list a reader is actually looking at.
   */
  board.deskWalk = function (delta) {
    if (board.viewName() !== "mails") return false;
    return stepMail(delta);
  };

  /**
   * Move between the desk's three columns: h left, l right.
   *
   * The focus is the position here: a column is entered at its own tab stop — the filter's button, the
   * message the list is on, or the message pane — so a keyboard reader crosses the desk without tabbing
   * through every row between two columns. A refusal leaves the key to the page.
   */
  board.deskLens = function (delta) {
    if (board.viewName() !== "mails") return false;
    var columns = ["board-desk-cards", "board-desk-list", "board-desk-read"];
    var active = document.activeElement;
    var at = 0;
    for (var i = 0; i < columns.length; i++) {
      var here = document.getElementById(columns[i]);
      if (here !== null && active !== null && here.contains(active)) at = i;
    }
    var next = at + delta;
    if (next < 0 || next >= columns.length) return false;
    var host = document.getElementById(columns[next]);
    if (host === null) return false;
    var target = host.querySelector('[tabindex="0"]');
    if (target === null) {
      var buttons = host.querySelectorAll("button");
      for (var b = 0; b < buttons.length; b++) {
        if (buttons[b].getClientRects().length > 0) {
          target = buttons[b];
          break;
        }
      }
    }
    (target === null ? host : target).focus();
    return true;
  };

  /**
   * Escape on the desk: back to the list, which is the one place the narrow layout can go.
   *
   * Focus goes back to the row the reader came from: at the width that shows one pane at a time the list
   * was display:none, so the node that had the keyboard lost it along with its box.
   */
  board.deskBack = function () {
    if (board.viewName() !== "mails" || board.deskMail === undefined) return false;
    var back = board.deskMail;
    board.showMail(undefined);
    var row = document.querySelector('[data-mail="' + back + '"]');
    if (row !== null && row.getClientRects().length > 0) row.focus();
    return true;
  };
})();`;

/**
 * The desk's rules, beside its client — and the who pane's, spliced in from where that pane is written.
 *
 * Two panes and one measure. The list is 22rem of rows, and the message states the measure a document
 * reads at (68ch) — so a long message never draws a line a reader has to track back across, and the pane
 * beside it never claims a width the text does not use. The who pane's own width is stated here because
 * the grid is: 18rem of filter, then the list, then the message.
 *
 * No `border-left` and no `border-top` anywhere: an edge in this page is a 2px rule *under* the thing it
 * heads, ink, paper, or space. The three heads are one box at one height — the two captions and the
 * message's own head — because three heads across the top of a tri-pane that disagreed by 8px would read
 * as a rendering fault.
 */
export const DESK_CSS = `${CARDS_CSS}${WHO_CSS}${String.raw`
/* THE DESK — the cards the bus's mail is about, the mail that names them, and the message it opened. */
.board-desk{display:grid;grid-template-columns:minmax(0,18rem) minmax(0,22rem) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:var(--space-4);min-height:0;height:100%;padding:0 0 var(--space-4)}
/* The panel is where the desk's height comes from. A pane scrolls only when the box that holds it has a
   definite one: with the panel at auto the desk is as tall as its content, every pane's overflow never
   fires, and the page scrolls under all three — the message riding away with the list it is beside. */
.board-desk__panel{flex:1 1 auto;min-height:0}
.board-desk__list,.board-desk__read{display:flex;flex-direction:column;gap:var(--space-1);min-width:0;min-height:0;overflow:auto;padding-top:var(--space-1)}
/* The message reads at a measure and the measure is the pane's, so the paper is the width of the text
   rather than the width of the window: nothing in this column is wider than 68 characters. */
.board-desk__read{max-width:68ch;padding-right:var(--space-2)}
.board-desk__list-body{display:flex;flex-direction:column;gap:var(--space-2);margin:0;padding:0;list-style:none}

/* THE LIST — a sender, what it owes, when, and the first line: the whole of it is the message pane's.
   The rows wear no paper until they are pointed at or opened — a column of tinted blocks is a board of
   cards, and this is a column of mail. */
.board-mail{flex-wrap:nowrap;align-items:baseline;min-height:var(--team-row-h);color:var(--muted);font:var(--fs-xs) var(--font-ui);cursor:pointer;--paper:transparent}
.board-mail:hover{--paper:var(--raised)}
.board-mail > .board-mail__body{flex:1 1 auto}
.board-mail > .bf-row__meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);min-width:0}
.board-mail__from{display:inline-flex;align-items:center;gap:var(--space-1);max-width:11ch;min-width:0;color:var(--text)}
.board-mail__arrow{color:var(--dim)}
.board-mail__to{display:inline-flex;align-items:center;gap:var(--space-1);min-width:0;color:var(--muted)}
/* A name is the box that gives way, so a row's cap lands an ellipsis on a box rather than cutting a
   flex container's text mid-word. */
.board-mail__name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The line under the sender: the subject, and only it — the whole message is the pane beside the list. */
.board-mail__text{margin:0;color:var(--text);font:var(--fs-xs)/var(--lh-normal) var(--font-ui);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden;overflow-wrap:anywhere}
/* The kind is the row's first word: an ask and an event sort differently, and the list is where a reader
   decides which to open. It is ink, not a tag — a chip here would be a second paper on a row that has none. */
.board-mail__kind{flex:0 0 auto;color:var(--muted)}
/* The card a single-message row is about: the ref, pressed to narrow the desk to that card. */
.board-mail__card{appearance:none;flex:0 0 auto;border:0;background:none;padding:0;color:var(--muted);font:var(--fs-xs) var(--font-mono);cursor:pointer}
.board-mail__card:hover{color:var(--accent)}
/* A card's head over its mail: the caption's box, because it heads rows in the column the caption heads.
   As a button it keeps the caption's 2px rule and adds no edge of its own. */
.board-mail__group{appearance:none;display:flex;align-items:center;gap:var(--space-2);width:100%;min-height:calc(var(--space-6) + var(--space-1) + 2px);margin:0;padding:0 var(--space-3) var(--space-1);border:0;border-bottom:2px solid var(--border);background:var(--canvas);color:var(--muted);font:var(--fw-semibold) var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer;position:sticky;top:0;z-index:1}
.board-mail__group:hover{color:var(--text)}
.board-mail__group-ref{flex:0 0 auto;color:var(--text);font-family:var(--font-mono)}
.board-mail__group-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The selected row is outlined and lifted on the kit's raised ground: the desk's two marks for "this one"
   are a frame and a step of paper, never a stroke on an edge. */
.board-mail[aria-selected="true"]{outline:2px solid var(--accent);outline-offset:-2px;--paper:var(--raised)}

/* THE MESSAGE — its head is the third column's caption: the same box, the same 2px rule under it, at the
   same height as the two words beside it. A caption over one message would count 1, so this head states
   the message's own identity where a caption would sit. */
.board-mail__head{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);min-height:calc(var(--space-6) + var(--space-1) + 2px);padding:0 var(--space-3) var(--space-1);border-bottom:2px solid var(--border);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-mail__head > .board-stamp{margin-left:auto}
/* The three heads share one line, so this one may not wrap: the two ends elide and keep their words on
   the hover. Below three panes the desk is two columns, the head has no line to stay on, and it wraps. */
@media (min-width:1200px){
  .board-mail__head{flex-wrap:nowrap}
  .board-mail__head > .board-mail__from,.board-mail__head > .board-mail__to{flex:0 1 auto;min-width:0;max-width:none}
}
/* The body is the one thing on this tab a reader reads rather than scans: the text's own size, the relaxed
   leading, and the measure the pane states — never wider than 68 characters. */
.board-mail__whole{margin:var(--space-1) 0 0;color:var(--text);font:var(--fs-sm)/var(--lh-relaxed) var(--font-ui);white-space:pre-wrap;overflow-wrap:anywhere}
/* The facts under the text: the rail's two, and the two that place the message. Always drawn, because a
   fact that needs a fourth column is a fact a narrow window cannot reach. */
.board-mail__facts{display:grid;grid-template-columns:minmax(0,4rem) minmax(0,1fr);gap:var(--space-1) var(--space-2);margin:var(--space-3) 0 0;font:var(--fs-xs) var(--font-ui)}
.board-mail__facts dt{margin:0;color:var(--dim)}
.board-mail__facts dd{margin:0;min-width:0;color:var(--text);overflow-wrap:anywhere}
/* The debt the row promised, stated where it is acted on: the list and the message must not disagree. */
.board-mail__debt{margin:var(--space-1) 0 0;color:var(--warn);font:var(--fs-xs) var(--font-ui)}
/* The subject is the text's first line: a message has no subject field, and the line that leads it is its name. */
.board-mail__subject{display:block;font-weight:var(--fw-semibold)}
/* The chain: the other messages of this card or reply, one line each, pressed to open. Space, never a rule. */
.board-mail__chain{display:flex;flex-direction:column;gap:2px;margin:var(--space-2) 0 0;padding:0;list-style:none}
.board-mail__fence{appearance:none;display:flex;align-items:baseline;gap:var(--space-2);width:100%;min-height:24px;border:0;background:none;padding:0;color:var(--muted);font:var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-mail__fence:hover{color:var(--text)}
.board-mail__fence-who{flex:0 0 auto;color:var(--muted)}
.board-mail__fence-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* A path is something a reader types: one to a line, in the mono face. */
.board-mail__paths{margin:0;padding:0;list-style:none;font-family:var(--font-mono);font-size:var(--fs-xs)}
/* The doors: the page reads, so the moves it cannot make are named in words a reader types. */
.board-mail__doors{margin:var(--space-3) 0 0;color:var(--dim);font:var(--fs-xs) var(--font-ui)}
/* The one control in the block: the board's own affordance — ink that turns accent on the hover — never an
   underline the rest of the page does not wear. */
.board-mail__fact-link{appearance:none;border:0;background:none;padding:0;color:var(--text);font:inherit;text-align:left;cursor:pointer}
.board-mail__fact-link:hover{color:var(--accent)}
/* Two panes cannot both be on a phone: the way back is the message's own first control, and it is drawn
   only at the width that shows one pane at a time. */
.board-mail__back{display:none;align-self:flex-start}
/* The message pane takes focus when the narrow layout hides the list it was opened from, so the keyboard
   lands where the eye already is. It is a pane, not a control: the ring a browser draws for it is a frame
   around the whole message that reads as a mark, and a pane states focus by what it shows. */
.board-desk__read:focus{outline:none}

/* Below three columns the cards are a strip over the mails, and the desk is the mails and the message. */
@media (max-width:1199px){
  .board-desk{grid-template-columns:minmax(0,22rem) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
  .board-desk__cards{grid-column:1/-1;flex-direction:row;flex-wrap:wrap;align-items:center;gap:var(--space-1);overflow:visible;padding-top:0}
  .board-desk__cards-head{flex:0 0 auto;min-height:0;padding:0;border-bottom:0}
  .board-desk__card-list{flex-direction:row;flex-wrap:wrap;gap:var(--space-1)}
  .board-desk__card-row{width:auto;min-height:24px;flex-direction:row;align-items:center;gap:var(--space-2);padding:0 var(--space-2)}
  .board-desk__card-facts{display:none}
  .board-desk__card-title{max-width:10rem}
  .board-desk__read{max-width:none}
}
/* At 2K the width goes to structure, never to line length: the text keeps its measure and the facts move
   to a rail beside it, so the column fills with two blocks rather than one strip and a margin. */
@media (min-width:1800px){
  .board-desk{grid-template-columns:minmax(0,24rem) minmax(0,26rem) minmax(0,1fr)}
  .board-desk__read{display:grid;max-width:none;align-content:start;grid-template-columns:minmax(0,68ch) minmax(0,22rem);grid-template-areas:"head head" "back back" "debt facts" "text facts" "chain doors";column-gap:var(--space-5)}
  .board-mail__head{grid-area:head}
  .board-mail__back{grid-area:back}
  .board-mail__debt{grid-area:debt}
  .board-mail__whole{grid-area:text}
  .board-mail__chain{grid-area:chain}
  .board-mail__facts{grid-area:facts;align-self:start}
  .board-mail__doors{grid-area:doors}
}
@media (max-width:720px){
  .board-desk{grid-template-columns:minmax(0,1fr)}
  .board-desk[data-reading="false"] .board-desk__read{display:none}
  .board-desk[data-reading="true"] .board-desk__list,.board-desk[data-reading="true"] .board-desk__cards{display:none}
  .board-mail__back{display:inline-flex}
}
`}`;
