/**
 * The Mails desk: the bus's tab as a place to read, not a queue to clear.
 *
 * Three tracks, and each answers a question the other two cannot:
 *
 * - **The list** is what arrived, newest first, one row per message: who sent it, whether it still wants
 *   something, and the first line of what it says. It is the only track that scrolls by the reader's patience
 *   rather than by the desk's cap, and its foot states what the cap left out.
 * - **The message** is the selected one, whole, at a measure: a head of facts, a rule, then the text. The
 *   selection is the address (`?view=mails&id=`), so a link, a reload and a peer's note all open the same
 *   message.
 * - **The rail** is what the other two cannot say: every recipient of a broadcast with its state, the card a
 *   message is about, the files it named, and a sender who is no longer here. A message with none of those
 *   has no rail at all — the desk is two tracks wide and the text takes the room.
 *
 * Nothing here writes. The page reads the bus, and marking mail read is a write: the attention mark is what
 * a message still owes, which is a fact the ledger already decided.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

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

  /** What a message still owes, in the words the row prints. "read" is nothing, and draws no chip. */
  var DEBT_WORD = { answer: "owes an answer", start: "owes a start", nobody: "nobody to read" };

  /** The state a dot wears, worst first: the one a reader must act on leads. */
  var STATE_RANK = { gone: 0, quiet: 1, absent: 2, unknown: 3, live: 4 };

  /** A state dot, with the word it stands for on the hover: a colour alone says nothing. */
  function dot(state) {
    var node = el("span", N.dot);
    node.setAttribute("data-state", state === undefined ? "unknown" : state);
    node.setAttribute("aria-hidden", "true");
    node.title = state === undefined ? "the bus says nothing" : state;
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

  /** The desk's three tracks, once each: a frame paints them and moves nothing else. */
  function tracks() {
    if (board.deskPanes !== undefined) return board.deskPanes;
    var root = document.getElementById("board-desk");
    var list = document.getElementById("board-desk-list");
    var read = document.getElementById("board-desk-read");
    var rail = document.getElementById("board-desk-rail");
    if (!root || !list || !read || !rail) return undefined;
    board.deskPanes = { root: root, list: list, read: read, rail: rail };
    return board.deskPanes;
  }

  /** Refill one track, but only when what it draws has moved: a frame leaves a reader's scroll alone. */
  function fillTrack(slot, sig, build) {
    if (slot.getAttribute("data-sig") === sig) return;
    slot.setAttribute("data-sig", sig);
    slot.textContent = "";
    build(slot);
  }

  /** The card a message names, when the board still holds it: "about" carries the ref a card was filed under. */
  function cardOf(view, message) {
    if (message.about === undefined) return undefined;
    var id = String(message.about).replace(/^#/, "");
    return board.findCard(view, id);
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
    node.appendChild(dot(person.state));
    node.appendChild(document.createTextNode(name === "" ? person.label : name));
    if (address !== name) node.title = "Addressed to " + address + ".";
    return node;
  }

  /** Every recipient of a broadcast, once: one name reads as one, and all (3) reads as three. */
  function recipients(view, to) {
    var node = el("span", N.mailTo);
    node.appendChild(dot(worstOf(to)));
    if (to.length === 1) {
      var name = board.nameOf(view, to[0]);
      node.appendChild(document.createTextNode(name === "" ? to[0].label : name));
      // The address a peer sends to is never dropped: it is the hover where the name is the heading.
      var address = board.addressed(view, to[0]);
      if (address !== name) node.title = "Addressed to " + address + ".";
      return node;
    }
    node.appendChild(document.createTextNode("all (" + to.length + ")"));
    var names = [];
    for (var i = 0; i < to.length; i++) names.push(board.addressed(view, to[i]));
    node.title = names.join(", ");
    return node;
  }

  /** Whether a message landed in this reader's own inbox: the one case a row prints no recipient for. */
  function mine(view, message) {
    var self = view.seat === undefined ? undefined : view.seat.self;
    if (self === undefined) return false;
    for (var i = 0; i < message.to.length; i++) if (message.to[i].id === self) return true;
    return false;
  }

  /** The first line of a message, which is what a row has room for: the whole of it is the reader's pane. */
  function firstLine(text) {
    var line = String(text).split("\n")[0];
    return line;
  }

  /** One message in the list: who, what it owes, when, and the line of it a row can hold. */
  function mailRow(view, message, selected) {
    var row = el("li", "bf-row " + N.mail);
    row.setAttribute("data-mail", message.id);
    row.setAttribute("role", "option");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-selected", selected ? "true" : "false");
    var body = el("div", N.mailBody);
    var line = el("div", "bf-row__meta");
    line.appendChild(who(view, message.from));
    // A desk draws the bus, not only this session's copy: a row addressed to somebody else says so, and a
    // broadcast says how many it reached. A message that is this reader's alone prints no recipient at all —
    // the one case where the word would say nothing the row does not already say.
    if (!mine(view, message)) {
      var arrow = el("span", N.mailArrow, "\u2192");
      arrow.setAttribute("aria-hidden", "true");
      line.appendChild(arrow);
      line.appendChild(recipients(view, message.to));
    }
    if (message.owed !== "read") {
      line.appendChild(chipNode({ label: DEBT_WORD[message.owed] || message.owed, tone: "muted" }));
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
    }
    row.addEventListener("click", open);
    row.addEventListener("keydown", open);
    return row;
  }

  /**
   * The message's own placement, under the text: the card it is about and the one it answers.
   *
   * Here rather than in the rail because it is the message's fact, not the bus's: it survives every width,
   * and the rail is for what the *list* cannot say — who else received it, where its files are, whether the
   * sender is still here.
   */
  function references(view, message) {
    var said = [];
    var card = cardOf(view, message);
    if (card !== undefined) {
      var lane = board.laneOf(view, card.lane);
      var facts = ["#" + card.id + " " + card.title];
      facts.push(lane === undefined ? card.lane : lane.label.toLowerCase());
      if (card.owner !== undefined) facts.push(board.nameOf(view, card.owner));
      said.push(facts.join(" \u00b7 "));
    } else if (message.about !== undefined) {
      said.push("about " + message.about);
    }
    if (message.replyTo !== undefined) said.push("re: " + message.replyTo);
    if (said.length === 0) return undefined;
    return el("p", N.mailFacts, said.join(" \u00b7 "));
  }

  /** The selected message, whole: what it is, who it is between, and the text at the desk's measure. */
  function messagePane(view, message) {
    var head = el("div", N.mailHead);
    head.appendChild(el("span", "bf-tag", message.kind));
    head.appendChild(who(view, message.from));
    var arrow = el("span", N.mailArrow, "\u2192");
    arrow.setAttribute("aria-hidden", "true");
    head.appendChild(arrow);
    head.appendChild(recipients(view, message.to));
    head.appendChild(board.stamp(message.at, undefined, false));
    var said = references(view, message);
    // The way back is the narrow layout's whole navigation: two tracks cannot both be on a phone, so the
    // message says what a reader presses to return to the list they came from.
    var back = el("button", "bf-btn " + N.mailBack, "\u2190 mail");
    back.type = "button";
    back.addEventListener("click", function () {
      board.showMail(undefined);
    });
    return [back, head, el("p", N.mailWhole, message.text), said];
  }

  /**
   * The rail: the facts neither the list nor the message can print.
   *
   * A broadcast's recipients, and the files a message named — nothing else. The sender's state is the dot
   * beside their name in the head, the card is the line under the text, and a rail that repeated either
   * would be a third copy of a fact the reader has already read.
   */
  function railOf(view, message) {
    var rows = [];
    if (message.to.length > 1) {
      var names = [];
      for (var i = 0; i < message.to.length; i++) {
        names.push(board.nameOf(view, message.to[i]) + " (" + (message.to[i].state === undefined ? "no bus" : message.to[i].state) + ")");
      }
      rows.push(["to", names.join(", ")]);
    }
    var paths = message.paths === undefined ? [] : message.paths;
    if (paths.length > 0) rows.push(["paths", paths.join(" \u00b7 ")]);
    return rows;
  }

  /**
   * One frame on the desk.
   *
   * The three tracks have three signatures, because they move on different clocks: a message landing must not
   * rebuild the text somebody is reading, and selecting a row must not rebuild the list it sits in.
   */
  board.renderDesk = function (view) {
    var shell = tracks();
    if (shell === undefined) return;
    var page = view.mail === undefined ? { items: [], remaining: 0, unheld: 0 } : view.mail;
    var items = page.items;
    var remaining = page.remaining === undefined ? 0 : page.remaining;
    var unheld = page.unheld === undefined ? 0 : page.unheld;
    var selected = selectedOf(items);
    // Which track the desk is showing is a fact of the desk, not of the row: the narrow layout reads it.
    shell.root.setAttribute("data-reading", selected === undefined ? "false" : "true");
    shell.root.setAttribute("data-rail", selected !== undefined && railOf(view, selected).length > 0 ? "true" : "false");

    var listSig = ["mail:" + items.length + "/" + remaining + "/" + unheld];
    listSig.push("sel:" + (selected === undefined ? "-" : selected.id));
    for (var i = 0; i < items.length; i++) {
      listSig.push(items[i].id + ":" + items[i].owed + ":" + items[i].at + ":" + (items[i].from.state || ""));
    }
    fillTrack(shell.list, listSig.join("|"), function (slot) {
      var refused = page.refused === undefined ? [] : page.refused;
      // A file this build cannot parse is not a row and not a count: it is a note under the caption,
      // drawn first, so an inbox whose only file is that one does not read as quiet.
      if (refused.length > 0) slot.appendChild(el("p", N.teamEmpty, unreadableText(refused)));
      // The head is drawn at zero too: an empty desk says 0 under a caption, the way an empty lane keeps
      // its own — a pane that dropped its head would read as a pane that failed to draw.
      slot.appendChild(paneHead("Mail", items.length, items.length + remaining, remaining > 0 ? "accent" : undefined));
      if (items.length === 0) {
        slot.appendChild(el("p", N.teamEmpty, "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send"));
        return;
      }
      var list = el("ul", N.deskListBody);
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", "Mail, newest first");
      for (var r = 0; r < items.length; r++) {
        list.appendChild(mailRow(view, items[r], selected !== undefined && selected.id === items[r].id));
      }
      slot.appendChild(list);
      // What the cap left out, and the mail nobody holds: the two numbers that keep a deep inbox and a
      // pruned one from reading as a quiet desk.
      if (remaining > 0) {
        slot.appendChild(el("p", N.teamEmpty, plural(remaining, "older message")));
      }
      if (unheld > 0) {
        slot.appendChild(
          el("p", N.teamEmpty, plural(unheld, "message") + " in " + (unheld === 1 ? "an inbox" : "inboxes") + " nobody holds \u2014 /mails \u00b7 Unheld ends " + (unheld === 1 ? "it" : "them"))
        );
      }
    });

    fillTrack(shell.read, selected === undefined ? "-" : selected.id, function (slot) {
      if (selected === undefined) {
        slot.appendChild(el("p", N.teamEmpty, "pick a message \u2014 j and k walk the list, and the id in the address opens the one you are on"));
        return;
      }
      var parts = messagePane(view, selected);
      for (var p = 0; p < parts.length; p++) if (parts[p]) slot.appendChild(parts[p]);
    });

    var rail = selected === undefined ? [] : railOf(view, selected);
    fillTrack(shell.rail, rail.length === 0 ? "-" : selected.id + ":" + rail.length, function (slot) {
      if (rail.length === 0) return;
      // The head is a word and its rule, with no count: a rail has one message's worth of facts, and a
      // number would count the rows a reader can already see.
      var head = el("h3", "bf-section__cap");
      board.headDot(head);
      head.appendChild(document.createTextNode("About"));
      slot.appendChild(head);
      var list = el("dl", N.mailRailFacts);
      for (var r = 0; r < rail.length; r++) {
        list.appendChild(el("dt", "", rail[r][0]));
        list.appendChild(el("dd", "", rail[r][1]));
      }
      slot.appendChild(list);
    });
    // Hidden rather than empty: a rail with no rows is a column of air, and the text takes its width.
    shell.rail.hidden = rail.length === 0;
  };

  /**
   * Open one message, or put the desk back to the list.
   *
   * The address is the selection: a reader copies the row they mean, and a reload lands on it. The id is
   * rewritten rather than pushed, because walking a list with j is one place in one page, not a history.
   */
  board.showMail = function (id) {
    board.mailId = id;
    var url = new URL(window.location.href);
    if (id === undefined) url.searchParams.delete("id");
    else url.searchParams.set("id", id);
    window.history.replaceState(null, "", url.toString());
    if (board.view) board.renderDesk(board.view);
  };

  /** The message the desk is on, and the list it is in: the two facts the keys move between. */
  function stepMail(delta) {
    var view = board.view;
    var items = view === undefined || view.mail === undefined ? [] : view.mail.items;
    if (items.length === 0) return true;
    var at = -1;
    for (var i = 0; i < items.length; i++) if (items[i].id === board.mailId) at = i;
    var next = at < 0 ? (delta > 0 ? 0 : items.length - 1) : (at + delta + items.length) % items.length;
    board.showMail(items[next].id);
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

  /** Escape on the desk: back to the list, which is the one place the narrow layout can go. */
  board.deskBack = function () {
    if (board.viewName() !== "mails" || board.mailId === undefined) return false;
    board.showMail(undefined);
    return true;
  };
})();`;

/**
 * The desk's rules, beside its client.
 *
 * Three tracks and one measure. The message pane states the measure a document reads at (68ch) and the list
 * states its own width (22rem), so a long message never draws a line a reader has to track back across; the
 * rail is 20rem of the facts the other two cannot say, and it is there only when it has one.
 *
 * No `border-left` and no `border-top` anywhere: an edge in this page is a 2px rule *under* the thing it
 * heads, ink, paper, or space. The read head's rule is the one frame the message wears, and the rail's own
 * head carries the same rule at the same weight.
 */
export const DESK_CSS = String.raw`
/* THE DESK — a list, the message it opened, and the rail that earns its width. */
.board-desk{display:grid;grid-template-columns:minmax(0,22rem) minmax(0,1fr);gap:var(--space-4);align-items:start;height:100%;min-height:0;padding:0 0 var(--space-4)}
.board-desk[data-rail="true"]{grid-template-columns:minmax(0,22rem) minmax(0,1fr) minmax(0,20rem)}
.board-desk__list,.board-desk__read,.board-desk__rail{display:flex;flex-direction:column;gap:var(--space-1);min-width:0;min-height:0;max-height:100%;overflow:auto;padding-top:var(--space-1)}
/* The message reads at a measure and the measure is the pane's, so the paper is the width of the text
   rather than the width of the window: nothing in this column is wider than 68 characters. */
.board-desk__read{max-width:68ch;padding-right:var(--space-2)}
.board-desk__rail{gap:var(--space-2)}
.board-desk__list-body{display:flex;flex-direction:column;gap:var(--space-2);margin:0;padding:0;list-style:none}

/* A row is a sender, what it owes, when, and the first line: the whole of it is the message pane's. The
   list wears no paper — a column of tinted blocks is a board of cards, and this is a column of mail — and
   the space between two rows is what separates them. */
.board-mail{flex-wrap:nowrap;align-items:baseline;min-height:var(--team-row-h);color:var(--muted);font:var(--fs-xs) var(--font-ui);cursor:pointer;--paper:transparent}
.board-mail > .bf-row__meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);min-width:0}
.board-mail__from{display:inline-flex;align-items:center;gap:var(--space-1);max-width:11ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
.board-mail__arrow{color:var(--dim)}
.board-mail__to{display:inline-flex;align-items:center;gap:var(--space-1);min-width:0;color:var(--muted)}
/* The line under the sender: clipped, because a row is a reason to open the message and not the message. */
.board-mail__text{margin:0;color:var(--muted);font:var(--fs-xs)/var(--lh-normal) var(--font-ui);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
/* The selected row is outlined and lifted on the kit's raised ground: the desk's two marks for "this one"
   are a frame and a step of paper, never a stroke on an edge. */
.board-mail[aria-selected="true"]{outline:2px solid var(--accent);outline-offset:-2px;--paper:var(--raised)}

/* THE MESSAGE — head, rule, text, and the references that place it. */
.board-mail__head{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2);padding-bottom:var(--space-2);border-bottom:2px solid var(--border);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-mail__head > .board-stamp{margin-left:auto}
/* The body is the one thing on this tab a reader reads rather than scans: the text's own size, the relaxed
   leading, and the measure the pane states — never wider than 68 characters. */
.board-mail__whole{margin:var(--space-1) 0 0;color:var(--text);font:var(--fs-sm)/var(--lh-relaxed) var(--font-ui);white-space:pre-wrap;overflow-wrap:anywhere}
.board-mail__facts{margin:0;color:var(--dim);font:var(--fs-xs) var(--font-ui);overflow-wrap:anywhere}
/* Two tracks cannot both be on a phone: the way back is the message's own first control, and it is drawn
   only at the width that shows one track at a time. */
.board-mail__back{display:none;align-self:flex-start}

/* THE RAIL — labels over values, the same rule under its head that the message wears. */
.board-desk__rail > .bf-section__cap{padding-bottom:var(--space-1);border-bottom:2px solid var(--border)}
.board-mail__rail-facts{display:grid;grid-template-columns:minmax(0,4rem) minmax(0,1fr);gap:var(--space-1) var(--space-2);margin:0;font:var(--fs-xs) var(--font-ui)}
.board-mail__rail-facts dt{margin:0;color:var(--dim);text-transform:lowercase}
.board-mail__rail-facts dd{margin:0;min-width:0;color:var(--text);overflow-wrap:anywhere}

/* The rail is the first thing to go, and the list is the second: a narrow desk is the message, whole. */
@media (max-width:1024px){.board-desk[data-rail="true"]{grid-template-columns:minmax(0,22rem) minmax(0,1fr)}.board-desk__rail{display:none}}
@media (max-width:720px){
  .board-desk{grid-template-columns:minmax(0,1fr)}
  .board-desk[data-reading="false"] .board-desk__read{display:none}
  .board-desk[data-reading="true"] .board-desk__list{display:none}
  .board-desk__read{max-width:none}
  .board-mail__back{display:inline-flex}
}
`;
