/**
 * The Mails desk: the bus's tab as a place to read, not a queue to clear.
 *
 * Two panes, and the cards column beside them answers the third question:
 *
 * - **The cards column** (`desk-cards.ts`) is the index the tab is opened by: one row per card a message
 *   names, newest first, under the `cards` caption. It is not a list of sessions — `here` is the roster a
 *   reader reads — and it is the column the mails pane is narrowed by, from the one filter the chrome
 *   states.
 * - **The list** is what arrived from, to, or about the selected card, newest first — one row per
 *   message: who sent it, who it reached, what it still owes, and the first line of what it says.
 * - **The message** is the selected one, whole, at a measure — its own module (`desk-read.ts`): a head of
 *   facts, the debt, the text with its subject weighted, the card's or the reply's other messages as
 *   fences, and the facts underneath that place it — the card it is about, the files it named, every
 *   recipient of a broadcast with its state, and the message it answers. Those live in the pane rather
 *   than in a fourth column, because a track that is `display:none` at 1024 is a fact a reader cannot
 *   reach.
 *
 * Nothing here writes. The page reads the bus, and marking mail read is a write: the attention mark is
 * what a message still owes, which is a fact the ledger already decided.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

import { CARDS_CSS } from "./desk-cards.ts";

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
  // The aggregate row's key, published by the cards column: one literal in the bundle, and this is its reader.
  var AGGREGATE = board.ALL_KEY;

  /** Every message the desk holds, capped by the ledger rather than by this pane. */
  function itemsOf(view) {
    return view === undefined || view.mail === undefined ? [] : view.mail.items;
  }
  board.itemsOf = itemsOf;

  /** What a message still owes, in the words the row prints. "read" is nothing, and draws no chip. */
  var DEBT_WORD = { answer: "owes an answer", start: "owes a start", nobody: "nobody to read" };

  /** The word a debt is printed as, from the one table: the list and the message must not disagree. */
  board.debtWord = function (owed) {
    return DEBT_WORD[owed] || owed;
  };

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

  /**
   * Where the selected row sits in the list's box, or undefined when there is nothing to keep.
   *
   * The list's scroll is the reader's place, and unlike the message pane's it cannot be carried as a number:
   * a message arriving above the row moves every pixel below it by a row's height, so a frame that restored
   * the number would hand the reader a different row. The place is the row and the offset the eye left it at.
   */
  function listPlace(list, id) {
    var box = list.getBoundingClientRect();
    if (id === undefined || box.height === 0) return undefined;
    var row = list.querySelector('[data-mail="' + id + '"]');
    if (row === null) return undefined;
    return { id: id, offset: row.getBoundingClientRect().top - box.top };
  }

  /** Put that row back where the eye left it, after a rebuild that emptied the box and took its scroll. */
  function keepListPlace(list, place) {
    var box = list.getBoundingClientRect();
    var row = list.querySelector('[data-mail="' + place.id + '"]');
    if (row === null || box.height === 0) return;
    list.scrollTop = list.scrollTop + (row.getBoundingClientRect().top - box.top) - place.offset;
  }

  /** The selected message, or undefined when the address names one this list no longer holds. */
  function selectedOf(items) {
    if (board.mailId === undefined) return undefined;
    for (var i = 0; i < items.length; i++) if (items[i].id === board.mailId) return items[i];
    return undefined;
  }

  /**
   * A card's own head over the mail about it: the ref, the title, the count, and a press that narrows to it.
   *
   * It is a sub-head, not a caption: the column has one caption above it — its word and the share, sticky,
   * with the 2px rule — and a group inside it ranks below that rather than beside it. So it keeps ink and
   * gives up the caption's box, its rule and its stickiness (#1714).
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
      el("span", N.mailGroupTitle, group.card === undefined ? (group.key === "none" ? "" : "the card is gone") : group.card.title)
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
   * Both ends are printed, always: the desk draws the bus, so no filter can say the other half for it.
   *
   * One row is the list's tab stop, not all forty: the listbox is entered where the reader is reading,
   * and j and k walk the mark from there.
   */
  function mailRow(view, message, selected, tabbable, single) {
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
    line.appendChild(board.mailWho(view, message.from));
    var arrow = el("span", N.mailArrow, "\u2192");
    arrow.setAttribute("aria-hidden", "true");
    line.appendChild(arrow);
    line.appendChild(board.mailRecipients(view, message.to));
    if (message.owed !== "read") {
      line.appendChild(chipNode({ label: board.debtWord(message.owed), tone: "muted" }));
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
    body.appendChild(el("p", N.mailText, board.firstLine(message.text)));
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
   * The other messages this one is read with: the same card when it names one, else the reply it answers
   * or the reply that answers it. A thread is the unit a reader reads, and one message is a fragment of it.
   */
  // (the messages column's own module, view/desk-read.ts, draws all of this from the same snapshot)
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
    // The one filter: the chrome's, published as board.query and applied by the cards column.
    var query = board.query === undefined ? "" : board.query;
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

    var listSig = ["mail:" + shown.length + "/" + remaining + "/" + unheld + "/" + query + "/" + (board.cardId || AGGREGATE)];
    listSig.push("sel:" + (showing === undefined ? "-" : showing.id));
    for (var i = 0; i < shown.length; i++) {
      var ends = [];
      for (var t = 0; t < shown[i].to.length; t++) ends.push(shown[i].to[t].id + ":" + (shown[i].to[t].state || ""));
      listSig.push(shown[i].id + ":" + shown[i].owed + ":" + shown[i].at + ":" + (shown[i].from.state || "") + ":" + ends.join(",") + ":" + (shown[i].about || ""));
    }
    for (var g = 0; g < groups.length; g++) {
      listSig.push("card:" + groups[g].key + ":" + (groups[g].card === undefined ? "" : groups[g].card.title));
    }
    // The selected message is the reader's place in either track. A list rebuilt around the same selection
    // keeps the row it was on, read from the list as it stands — so a scroll of the reader's own is the
    // place too, and the row rather than the pixel, because a message arriving above it moves every pixel
    // below. A selection that moved is the other case: that frame scrolls below.
    var readId = showing === undefined ? undefined : showing.id;
    var anchor = board.deskRead === readId ? listPlace(shell.list, readId) : undefined;
    fillTrack(shell.list, listSig.join("|"), function (slot) {
      var refused = page.refused === undefined ? [] : page.refused;
      // A file this build cannot parse is not a row and not a count: it is a note under the caption,
      // drawn first, so an inbox whose only file is that one does not read as quiet.
      if (refused.length > 0) slot.appendChild(el("p", N.teamEmpty, unreadableText(refused)));
      // The caption names the column and counts the messages under it: the bus's total beside this
      // pane's rows, so a deep inbox reads as 40/52 rather than as a quiet desk, and a query's share
      // reads as the share it is.
      slot.appendChild(paneHead("mails", shown.length, items.length + remaining, remaining > 0 ? "accent" : undefined));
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
            sectioned ? "Mail about #" + group.key : "Mail, newest first"
          );
          for (var r = 0; r < group.messages.length; r++) {
            var message = group.messages[r];
            list.appendChild(mailRow(view, message, showing !== undefined && showing.id === message.id, message.id === tabbable, !sectioned));
          }
          slot.appendChild(list);
        }
      } else {
        slot.appendChild(
          el(
            "p",
            N.teamEmpty,
            items.length === 0 || query === ""
              ? "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send"
              : "nothing matches \u201c" + query + "\u201d \u2014 the filter narrows the cards, and the mail sections follow them"
          )
        );
      }
      // What the cap left out, and the mail nobody holds: the two numbers that keep a deep inbox and a
      // pruned one from reading as a quiet desk. Both count the whole bus, so under a filter they say so.
      if (remaining > 0) {
        slot.appendChild(el("p", N.teamEmpty, plural(remaining, "older message") + (query === "" ? "" : " across the whole bus, whatever the filter")));
      }
      if (unheld > 0) {
        slot.appendChild(
          el("p", N.teamEmpty, plural(unheld, "message") + " in " + (unheld === 1 ? "an inbox" : "inboxes") + " nobody holds \u2014 /mails \u00b7 Unheld ends " + (unheld === 1 ? "it" : "them"))
        );
      }
    });
    if (anchor !== undefined) keepListPlace(shell.list, anchor);

    // The pane's scroll is the reader's place: a frame that redraws the message they are on — a settling
    // reply, a second message about the card, a rename — must not send them back to its first line. A
    // different message starts at the top, which is where a reader who moved expects to land.
    var holding = board.deskRead === readId;
    var keptScroll = holding ? shell.read.scrollTop : 0;
    board.deskRead = readId;
    fillTrack(shell.read, showing === undefined ? "-" : showing.id + ":" + board.readFacts(view, showing), function (slot) {
      if (showing === undefined) {
        slot.appendChild(el("p", N.teamEmpty, "pick a message \u2014 j and k walk the list, and the id in the address opens the one you are on"));
        return;
      }
      board.fillRead(slot, view, showing);
    });
    if (holding) shell.read.scrollTop = keptScroll;

    // A row a reader cannot see is a row j did not walk to: one scroll per selection, never per frame —
    // a frame that scrolled on its own would take a reader's place every time a peer wrote.
    if (board.deskMail !== undefined && board.deskScrolled !== board.deskMail) {
      var row = shell.list.querySelector('[data-mail="' + board.deskMail + '"]');
      if (row !== null && row.scrollIntoView !== undefined) row.scrollIntoView({ block: "nearest" });
      board.deskScrolled = board.deskMail;
    }
  };

  /**
   * The address is the desk's whole state: which card, and which message, or none.
   *
   * The address's "who" is gone with the session scope (#1716), and a link carrying it is not read — the
   * next write deletes it, so an old address settles into the one this page has.
   */
  function writeAddress() {
    var url = new URL(window.location.href);
    url.searchParams.delete("who");
    if (board.cardId === undefined || board.cardId === AGGREGATE) url.searchParams.delete("card");
    else url.searchParams.set("card", board.cardId);
    if (board.mailId === undefined) url.searchParams.delete("id");
    else url.searchParams.set("id", board.mailId);
    window.history.replaceState(null, "", url.toString());
  }
  board.writeAddress = writeAddress;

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
   * Narrow the mails column to one card, or back to every card.
   *
   * The card is the address's second selection, and a message it no longer holds is dropped the way a
   * filter change drops one: a link that says "#1607, message m-3" must name a message in #1607.
   */
  board.showCard = function (key) {
    board.cardId = key === undefined || key === AGGREGATE ? undefined : key;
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

})();`;

/**
 * The desk's rules, beside its client.
 *
 * Two panes and one measure. The list is `--desk-mails` of rows and the cards `--desk-cards`, both capped
 * because their rows are one line each; every pixel the window grows goes to the message's cell, which
 * fills it and spends the surplus as structure rather than as line length.
 *
 * The measure is `--desk-measure`, on the *text* and not on the pane: 68 characters of the body's own
 * face. It is stated in rem because `ch` resolves against the element that uses it, and the five reading
 * blocks do not share a face — a `ch` on each would give each its own right edge. Putting it on the pane
 * instead (what this file did before) capped the column rather than the line: a grid item narrower than
 * its cell sits at the cell's start, so the surplus landed as dead space and the head's rule stopped in
 * mid-air at ≈1182px — 265px empty at 1440 and 840px at 2560.
 *
 * The cell is one grid with two area maps: the reading block (debt, text, chain) at the measure, and the
 * register (facts, doors) which moves beside it from 1400px and stays there while the text scrolls.
 *
 * No `border-left` and no `border-top` anywhere: an edge in this page is a 2px rule *under* the thing it
 * heads, ink, paper, or space. The three heads are one box at one height — the two captions and the
 * message's own head — because three heads across the top of a tri-pane that disagreed by 8px would read
 * as a rendering fault.
 */
export const DESK_CSS = `${CARDS_CSS}${String.raw`
/* THE DESK — the cards the bus's mail is about, the mail that names them, and the message it opened. The
   four numbers live here and nowhere else: the two index columns, the measure, and the least a register
   is worth beside the text. The fifth is the cards' ref column, stated per render by the index from the
   widest ref it draws, so every title in that list starts on one x; the value here is the frame before
   the first one. */
.board-desk{--desk-cards:18rem;--desk-mails:22rem;--desk-measure:27.5rem;--desk-rail:16rem;--desk-card-ref:5ch;display:grid;grid-template-columns:minmax(0,var(--desk-cards)) minmax(0,var(--desk-mails)) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:var(--space-4);min-height:0;height:100%;padding:0 0 var(--space-4)}
/* The panel is where the desk's height comes from. A pane scrolls only when the box that holds it has a
   definite one: with the panel at auto the desk is as tall as its content, every pane's overflow never
   fires, and the page scrolls under all three — the message riding away with the list it is beside. */
.board-desk__panel{flex:1 1 auto;min-height:0}
.board-desk__list{display:flex;flex-direction:column;gap:var(--space-1);min-width:0;min-height:0;overflow:auto;padding-top:var(--space-1)}
/* The cell: a grid at every width, so the column fills and the measure is the reading block's own. Its
   scroll is the reader's place, so the register can hold still inside it. */
.board-desk__read{display:grid;align-content:start;row-gap:0;grid-template-columns:minmax(0,1fr);grid-template-areas:"head" "back" "debt" "text" "chain" "facts" "doors";min-width:0;min-height:0;overflow:auto;padding-top:var(--space-1);padding-right:var(--space-2)}
/* A message with no reading is a hint in the pane it names, not a line at its corner. */
.board-desk[data-reading="false"] .board-desk__read{align-content:center}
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
/* A card's head over its mail is a SUB-head: the column has one caption — its word, the share, the 2px rule
   under it — and a group inside it ranks below that rather than beside it. So it wears no box of the
   caption's: no min-height at the caption's height, no rule of its own, no canvas ground and no stickiness,
   because a second head pinned at top:0 travelled over the caption it should sit under. What it keeps is ink
   — the dot, the ref in mono, the title and the count — and space above it, so a group opens rather than
   repeats the head above it. An edge here is a rule under a caption or an item, and this is neither (#1714). */
.board-mail__group{appearance:none;display:flex;align-items:center;gap:var(--space-2);width:100%;margin:var(--space-2) 0 0;padding:0 var(--space-3);border:0;background:none;color:var(--muted);font:var(--fw-semibold) var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-mail__group:hover{color:var(--text)}
.board-mail__group-ref{flex:0 0 auto;color:var(--text);font-family:var(--font-mono)}
.board-mail__group-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The selected row is outlined and lifted on the kit's raised ground: the desk's two marks for "this one"
   are a frame and a step of paper, never a stroke on an edge. */
.board-mail[aria-selected="true"]{outline:2px solid var(--accent);outline-offset:-2px;--paper:var(--raised)}

/* THE MESSAGE — its head is the third column's caption: the same box, the same 2px rule under it, at the
   same height as the two words beside it. A caption over one message would count 1, so this head states
   the message's own identity where a caption would sit. */
.board-mail__head{grid-area:head;display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);min-height:calc(var(--space-6) + var(--space-1) + 2px);padding:0 var(--space-3) var(--space-1);border-bottom:2px solid var(--border);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
/* The stamp is the column's right-hand landmark: the head spans the cell, so the rule and the time reach
   the edge together and a column with a gutter still reads as a column. */
.board-mail__head > .board-stamp{margin-left:auto}
/* The three heads share one line, so this one may not wrap: the two ends elide and keep their words on
   the hover. Below three panes the desk is two columns, the head has no line to stay on, and it wraps. */
@media (min-width:1200px){
  .board-mail__head{flex-wrap:nowrap}
  .board-mail__head > .board-mail__from,.board-mail__head > .board-mail__to{flex:0 1 auto;min-width:0;max-width:none}
  /* The card's chip is the head's one press: it gives way before the ends do, and keeps the whole of its
     words on the hover. */
  .board-mail__head > .board-mail__fact-link{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
}
/* The reading block carries the measure — never wider than 68 characters of its own face — and the cell
   carries the width. The register does not: it is a column beside the text at 1400 and the message's
   footer below it, so it takes the cell's width and a long path or title has the room to be read. Four
   margins rank the blocks; the grid's rows carry no gap of their own. */
.board-mail__debt,.board-mail__whole,.board-mail__chain,.board-mail__doors{max-width:var(--desk-measure)}
/* The body is the one thing on this tab a reader reads rather than scans: the text's own size, the relaxed
   leading, and a rule under it — the one boundary in the cell, between what a reader reads and what
   places it. */
.board-mail__whole{grid-area:text;margin:var(--space-3) 0 0;padding-bottom:var(--space-2);border-bottom:2px solid var(--border);color:var(--text);font:var(--fs-sm)/var(--lh-relaxed) var(--font-ui);white-space:pre-wrap;overflow-wrap:anywhere}
/* The register: the card it is about, the files it named, a broadcast's states. Always drawn, because a
   fact a narrow window cannot reach is a fact the desk did not print. The lines pack from the text's edge
   and take the width they need, so a wide rail is one margin after the facts rather than a gap between
   two stretched columns — and under the text the same rule wraps them. */
.board-mail__facts{grid-area:facts;display:grid;grid-template-columns:repeat(auto-fit,minmax(16rem,max-content));justify-content:start;align-content:start;gap:var(--space-2) var(--space-5);margin:var(--space-4) 0 0;padding:0;list-style:none;color:var(--text);font:var(--fs-xs) var(--font-ui)}
/* The debt the row promised, stated where it is acted on: the list and the message must not disagree. */
.board-mail__debt{grid-area:debt;margin:var(--space-1) 0 0;color:var(--warn);font:var(--fs-xs) var(--font-ui)}
/* The subject is the text's first line: a message has no subject field, and the line that leads it is its name. */
.board-mail__subject{display:block;font-weight:var(--fw-semibold)}
/* The reference block — the thread and the register — is one wrapper, so it can be one column where the
   window pays for one. Below the rail band it is display:contents: its two children keep their own places
   in the cell's map and the block reads as two rows of the message. */
.board-mail__rail{display:contents}
/* The chain: the other messages of this card or reply, one line each, pressed to open. Space, never a rule. */
.board-mail__chain{grid-area:chain;display:flex;flex-direction:column;gap:2px;margin:var(--space-2) 0 0;padding:0;list-style:none}
.board-mail__fence{appearance:none;display:flex;align-items:baseline;gap:var(--space-2);width:100%;min-height:24px;border:0;background:none;padding:0;color:var(--muted);font:var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-mail__fence:hover{color:var(--text)}
.board-mail__fence-who{flex:0 0 auto;color:var(--muted)}
.board-mail__fence-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* A path is something a reader types: one to a line, in the mono face. */
.board-mail__paths{margin:0;padding:0;list-style:none;font-family:var(--font-mono);font-size:var(--fs-xs)}
/* The doors: the page reads, so the moves it cannot make are named in words a reader types. They are the
   register's footnote, in the ink the page's other footnotes wear — not the ornament's. */
.board-mail__doors{grid-area:doors;margin:var(--space-3) 0 0;color:var(--muted);font:var(--fs-xs) var(--font-ui)}
/* The one control in the block: the board's own affordance — ink that turns accent on the hover — never an
   underline the rest of the page does not wear. */
.board-mail__fact-link{appearance:none;border:0;background:none;padding:0;color:var(--text);font:inherit;text-align:left;cursor:pointer}
.board-mail__fact-link:hover{color:var(--accent)}
/* Two panes cannot both be on a phone: the way back is the message's own first control, and it is drawn
   only at the width that shows one pane at a time. */
.board-mail__back{grid-area:back;display:none;align-self:flex-start}
/* The message pane takes focus when the narrow layout hides the list it was opened from, so the keyboard
   lands where the eye already is. It is a pane, not a control: the ring a browser draws for it is a frame
   around the whole message that reads as a mark, and a pane states focus by what it shows. */
.board-desk__read:focus{outline:none}

/* Below three columns the cards are a strip over the mails, and the desk is the mails and the message. */
@media (max-width:1199px){
  .board-desk{grid-template-columns:minmax(0,var(--desk-mails)) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
  .board-desk__cards{grid-column:1/-1;flex-direction:row;flex-wrap:wrap;align-items:center;gap:var(--space-1);overflow:visible;padding-top:0}
  /* The caption is a word in the strip, not a lid over a column: it keeps its own box and gives up stickiness,
     which has nothing to stick to in a row that wraps. */
  .board-team .board-desk__cards > .bf-section__cap{flex:0 0 auto;min-height:0;padding:0;border-bottom:0;position:static}
  .board-desk__card-list{flex-direction:row;flex-wrap:wrap;gap:var(--space-1)}
  .board-desk__card-row{width:auto;min-height:24px;flex-direction:row;align-items:center;gap:var(--space-2);padding:0 var(--space-2)}
  .board-desk__card-facts{display:none}
  .board-desk__card-title{max-width:10rem}
}
/* The width goes to structure, never to line length: from 1400px the register moves beside the text and
   takes everything the measure leaves, so the cell fills at every width above it. A register is the least
   a second column is worth, and the facts are the one block in the cell that holds still while the text
   scrolls under it. The desk itself keeps the window's whole width: the two index columns stay capped
   because their rows are one line each, and the message column takes the rest. */
@media (min-width:1400px){
  .board-desk__read{grid-template-columns:minmax(0,var(--desk-measure)) minmax(var(--desk-rail),1fr);grid-template-areas:"head head" "back back" "debt facts" "text facts" "chain facts" "doors facts";column-gap:var(--space-5)}
  /* The rail holds the thread above the register and stays put while the text scrolls under it: the two
     blocks whose content grows with the record are the ones that take the width, so a threaded message
     fills its column instead of leaving the right of the cell empty. */
  .board-mail__rail{grid-area:facts;display:flex;flex-direction:column;align-items:start;gap:var(--space-5);align-self:start;position:sticky;top:0;min-width:0}
  .board-mail__rail > .board-mail__chain,.board-mail__rail > .board-mail__facts{margin-top:0}
}

@media (max-width:720px){
  .board-desk{grid-template-columns:minmax(0,1fr)}
  .board-desk[data-reading="false"] .board-desk__read{display:none}
  .board-desk[data-reading="true"] .board-desk__list,.board-desk[data-reading="true"] .board-desk__cards{display:none}
  /* One pane at a time is the page, not a column of a desk: the measure centres instead of starting at
     the edge, which is what a document does when it has the whole width to itself. */
  .board-desk__read > *{margin-inline:auto}
  .board-mail__back{display:inline-flex}
}
`}`;
