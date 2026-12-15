/**
 * The thread list: the desk's left column, one row a card.
 *
 * The desk is two columns, so this module draws the one a reader scans: every card the bus holds mail
 * for, drawn as the board draws that card — its number and kind, its title, the sentence it owes, and
 * its lane, holder, count and age — because a thread is named by the card it is about and the two tabs
 * must not teach a reader two shapes for one thing. The uncarded mail is a thread of its own, with no
 * record behind it.
 *
 * Three rules the column keeps:
 *
 * - **One filter, and it is the chrome's.** Rows are the desk's threads matching `board.query` through
 *   `matchRank` — the same body the Works board and the palette read — so the desk narrows from the one
 *   control the page already has. A query can drop a card and can never add one: mail is what earns a row.
 * - **A row's count is the messages the pane will print.** The threads are built once here and the pane
 *   reads the same list, so a count cannot promise messages the column beside it does not hold.
 * - **Two sections, one order.** What still owes somebody comes first — an ask or a start is why the tab
 *   is opened — and the round's other traffic sits under it. Both are newest first.
 *
 * The head is the page's caption, like every other head on the page: a dot, a word, a count in its own
 * unit, and the 2px rule under it in the section's role.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

/** The list's client, spliced into the page's bundle beside the desk's. */
export function cardsJs(): string {
	return cardsTemplate;
}

const cardsTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var plural = board.plural;
  // The uncarded thread's key: a bucket rather than a subject, so it can never outrank a card.
  var NONE = "none";

  /** What a message still owes, in the words a row prints. "read" is nothing, and draws no mark. */
  var DEBT_WORD = { answer: "owes an answer", start: "owes a start", nobody: "nobody to read" };
  board.debtWord = function (owed) {
    return DEBT_WORD[owed] || owed;
  };

  // The card a message names: #1607 and 1607 are one card, and no about is the uncarded thread.
  function cardKey(message) {
    if (message.about === undefined) return undefined;
    var key = String(message.about).replace(/^#/, "").trim();
    return key === "" ? undefined : key;
  }

  /**
   * Whether the filter names one thread.
   *
   * A card is matched by the one body every surface reads. A card the board no longer holds has no
   * title, owner or note to match, so the id its row prints is what a needle may name; and the
   * uncarded bucket names no card at all, so a query hides it.
   */
  function matches(card, key, needle) {
    if (needle === "") return true;
    if (card !== undefined) return board.rank(card, needle) !== undefined;
    if (key === NONE) return false;
    return needle.replace(/^#/, "").replace(/^0+(?=\d)/, "") === key;
  }

  /** The message a thread's line speaks about: the newest one still owing somebody, else the newest. */
  function spoke(messages) {
    for (var i = 0; i < messages.length; i++) if (messages[i].owed !== "read") return messages[i];
    return messages[0];
  }

  /**
   * The threads the desk holds under one needle: one per card, newest first, and the uncarded bucket
   * last — it is a bucket rather than a subject, so it cannot outrank one.
   *
   * The needle is a parameter rather than board.query, so the column can count the set it narrowed
   * from as well as the set it draws, without a second rule for what a thread is.
   */
  function threadsOf(view, needle) {
    var items = board.itemsOf(view);
    var query = needle.trim().toLowerCase();
    var threads = [];
    var byKey = {};
    for (var i = 0; i < items.length; i++) {
      var message = items[i];
      var named = cardKey(message);
      var key = named === undefined ? NONE : named;
      var thread = byKey[key];
      if (thread === undefined) {
        var card = named === undefined ? undefined : board.findCard(view, named);
        if (!matches(card, key, query)) continue;
        thread = { key: key, card: card, messages: [], newest: message.at, owed: 0 };
        byKey[key] = thread;
        threads.push(thread);
      }
      thread.messages.push(message);
      if (message.at > thread.newest) thread.newest = message.at;
      if (message.owed !== "read") thread.owed = thread.owed + 1;
    }
    threads.sort(function (a, b) {
      if (a.key === NONE) return 1;
      if (b.key === NONE) return -1;
      return b.newest - a.newest;
    });
    return threads;
  }

  /**
   * The desk's two sections: the threads that still owe somebody, and the rest of the bus.
   *
   * A section with nothing in it is not drawn at all: an empty "waiting on you" over a full bus of read
   * mail is a heading that answers a question nobody asked.
   */
  board.sectionsOf = function (view) {
    var query = board.query === undefined ? "" : board.query;
    var threads = threadsOf(view, query);
    var waiting = [];
    var rest = [];
    for (var i = 0; i < threads.length; i++) (threads[i].owed > 0 ? waiting : rest).push(threads[i]);
    var out = [];
    if (waiting.length > 0) out.push({ key: "waiting", word: "waiting on you", tone: "warn", threads: waiting });
    if (rest.length > 0) out.push({ key: "rest", word: "the rest of the bus", tone: "", threads: rest });
    return out;
  };

  /** The selected thread, or undefined when the address names one the desk no longer draws. */
  board.threadOf = function (view, key) {
    if (key === undefined) return undefined;
    var threads = threadsOf(view, "");
    for (var i = 0; i < threads.length; i++) if (threads[i].key === key) return threads[i];
    return undefined;
  };

  /** The thread the pane should read: the address's, else the newest the desk draws. */
  board.shownThread = function (view) {
    var found = board.threadOf(view, board.threadId);
    if (found !== undefined) return found;
    var sections = board.sectionsOf(view);
    for (var i = 0; i < sections.length; i++) if (sections[i].threads.length > 0) return sections[i].threads[0];
    return undefined;
  };

  /**
   * One thread, as the card it is about.
   *
   * The four blocks are the board's: the number and the kind, the title at a card's size, the sentence
   * the card owes — this desk's own reason line — and the meta line, where the lane is a word and not
   * only a paper tone. The title's whole text is on the row's hover: a clamped title has nowhere else
   * to be read on this tab, and the thread pane names the column rather than repeating the card.
   */
  function threadRow(view, thread, selected, tabbable) {
    var row = el("li", "bf-row " + N.thread);
    row.setAttribute("role", "option");
    row.setAttribute("data-thread", thread.key);
    row.setAttribute("data-lane", thread.card === undefined ? "muted" : thread.card.lane);
    row.setAttribute("aria-selected", selected ? "true" : "false");
    row.setAttribute("tabindex", tabbable ? "0" : "-1");
    var ref = el("span", "bf-row__id", thread.key === NONE ? "no card" : "#" + thread.key);
    var top = el("span", N.threadTop);
    top.appendChild(ref);
    if (thread.card !== undefined) {
      var kind = board.kindLabel(thread.card);
      if (kind !== undefined) top.appendChild(kind);
    }
    row.appendChild(top);
    var title =
      thread.card !== undefined
        ? thread.card.title
        : String(thread.messages[0].text).split("\n")[0];
    var head = el("span", N.threadTitle, title);
    head.title = title;
    row.appendChild(head);
    var last = spoke(thread.messages);
    var reason = el("span", N.threadReason);
    if (thread.owed > 0) reason.appendChild(el("b", N.threadOwed, thread.owed + " owed"));
    reason.appendChild(
      document.createTextNode(
        (thread.owed > 0 ? " \u00b7 " : "") +
          board.nameOf(view, last.from) +
          ": " +
          board.firstLine(last.text)
      )
    );
    reason.title = board.firstLine(last.text);
    row.appendChild(reason);
    var meta = el("span", N.threadMeta);
    if (thread.card !== undefined) {
      var lane = board.laneOf(view, thread.card.lane);
      var word = el("span", "board-lane-word", lane === undefined ? thread.card.lane : lane.label.toLowerCase());
      word.setAttribute("data-lane", thread.card.lane);
      meta.appendChild(word);
      if (thread.card.owner !== undefined) {
        meta.appendChild(el("span", "", "\u00b7"));
        meta.appendChild(el("span", "board-row__owner", board.nameOf(view, thread.card.owner)));
      }
    } else if (thread.key !== NONE) {
      // Mail outlives the card it names, and the row keeps the number: the record it points at is gone,
      // and a row that said nothing about that would send a reader to a card the board does not hold.
      meta.appendChild(el("span", N.threadRecord, "no record"));
    }
    if (thread.card !== undefined || thread.key !== NONE) meta.appendChild(el("span", "", "\u00b7"));
    meta.appendChild(el("span", N.threadMail, plural(thread.messages.length, "message")));
    meta.appendChild(board.stamp(thread.newest, undefined, true));
    row.appendChild(meta);
    row.title = title;
    row.addEventListener("click", function () {
      board.showThread(thread.key);
    });
    row.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      board.showThread(thread.key);
    });
    return row;
  }

  /**
   * The column's signature: the facts its rows print and nothing that moves on its own.
   *
   * A card's title and lane move when the card does; an age is drawn by the ticker and is not one. The
   * query is in it because a query can empty the list, and two empty lists say different things. The
   * notices are in it too: the refused files, the cap and the mail nobody holds are drawn under the
   * rows, so a frame where only one of those moved is still a frame.
   */
  function signature(sections, query, page) {
    var parts = ["threads:" + (query || "") + ":" + (board.deskThread || "")];
    var refused = page.refused === undefined ? [] : page.refused;
    parts.push(
      "notices:" +
        (page.remaining === undefined ? 0 : page.remaining) +
        ":" +
        (page.unheld === undefined ? 0 : page.unheld) +
        ":" +
        refused.join(","),
    );
    for (var s = 0; s < sections.length; s++) {
      parts.push("s:" + sections[s].key + ":" + sections[s].threads.length);
      for (var t = 0; t < sections[s].threads.length; t++) {
        var thread = sections[s].threads[t];
        parts.push(
          [
            thread.key,
            thread.messages.length,
            thread.owed,
            thread.newest,
            thread.card === undefined ? "" : thread.card.rev,
            thread.card === undefined ? "" : thread.card.title,
            thread.card === undefined ? "" : thread.card.lane,
            thread.card === undefined || thread.card.owner === undefined ? "" : thread.card.owner.id || thread.card.owner.label,
          ].join(":"),
        );
      }
    }
    return parts.join("|");
  }

  /** One frame on the column: the sections the filter allows, or the sentence that says why none. */
  board.renderIndex = function (view) {
    var root = document.getElementById("board-desk-list");
    if (root === null) return;
    var query = board.query === undefined ? "" : board.query;
    var sections = board.sectionsOf(view);
    var page = view.mail === undefined ? {} : view.mail;
    var refused = page.refused === undefined ? [] : page.refused;
    var remaining = page.remaining === undefined ? 0 : page.remaining;
    var unheld = page.unheld === undefined ? 0 : page.unheld;
    var sig = signature(sections, query, page);
    if (root.getAttribute("data-sig") === sig) return;
    root.setAttribute("data-sig", sig);
    root.textContent = "";
    // A file this build cannot parse is not a row and not a count: it is a note under the caption,
    // drawn first, so an inbox whose only file is that one does not read as a quiet desk.
    if (refused.length > 0) root.appendChild(el("p", N.teamEmpty, board.unreadableText(refused)));
    if (sections.length === 0) {
      // Only unheld mail is not a quiet desk: the notice under the rows names it, and the empty
      // sentence would contradict it. A filter that hid a held thread still names itself.
      if (unheld === 0 || board.itemsOf(view).length > 0) {
        root.appendChild(
          el(
            "p",
            N.teamEmpty,
            board.itemsOf(view).length === 0 || query === ""
              ? "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send"
              : "nothing matches \u201c" + query + "\u201d \u2014 the filter names a card by its title, a note, an owner, or #id",
          ),
        );
      }
    } else {
      var shown = board.deskThread;
      for (var s = 0; s < sections.length; s++) {
        var section = el("section", "bf-section");
        if (sections[s].tone !== "") section.setAttribute("data-tone", sections[s].tone);
        var count = plural(sections[s].threads.length, "thread");
        var head = board.paneHead(sections[s].word, count);
        // The count is a phrase in its own unit, so the caption's own name is said once, here.
        head.setAttribute("aria-label", sections[s].word + ", " + count);
        section.appendChild(head);
        var list = el("ul", N.deskThreads);
        list.setAttribute("role", "listbox");
        list.setAttribute("aria-label", sections[s].word);
        for (var t = 0; t < sections[s].threads.length; t++) {
          var thread = sections[s].threads[t];
          list.appendChild(threadRow(view, thread, shown === thread.key, shown === thread.key || (shown === undefined && s === 0 && t === 0)));
        }
        section.appendChild(list);
        root.appendChild(section);
      }
    }
    // What the cap left out, and the mail nobody holds: the two numbers that keep a deep inbox and a
    // pruned one from reading as a quiet desk. Both count the whole bus, so under a filter they say so.
    if (remaining > 0) {
      root.appendChild(el("p", N.teamEmpty, plural(remaining, "older message") + (query === "" ? "" : " across the whole bus, whatever the filter")));
    }
    if (unheld > 0) {
      root.appendChild(
        el(
          "p",
          N.teamEmpty,
          plural(unheld, "message") + " in " + (unheld === 1 ? "an inbox" : "inboxes") + " nobody holds \u2014 /mails \u00b7 Unheld ends " + (unheld === 1 ? "it" : "them"),
        ),
      );
    }
  };
})();`;

/**
 * The list's rules, beside its client.
 *
 * The column is the width the desk gave it (`--desk-list`), and its rows are the board's cards: the lane's
 * paper, the card's radius and padding, and the four blocks a lane card draws. Nothing here states a head:
 * the section's caption is the page's, in `styles.ts`, so the desk's heads and a lane's head are one box.
 */
export const CARDS_CSS = String.raw`
/* THE LIST — the threads, one row a card. The width is the desk's token: 22rem, or 44rem when the list
   answers a wide window with a second column of cards, never a third. */
.board-desk__list{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:auto;padding:var(--space-1) var(--space-1) 0}
.board-desk__list > .bf-section + .bf-section{margin-top:var(--space-2)}
.board-desk__threads{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--space-2);margin:var(--space-2) 0 0;padding:0;list-style:none;align-items:start}
/* A thread is a card: it wears the lane's paper rather than drawing an edge — the paper comes from the
   kit's --note-paper table, one row per lane, so this sheet states no lane twice. */
.board-desk__thread{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--space-1);min-width:0;padding:var(--space-2) var(--space-3);border:0;border-radius:var(--radius-md);background:var(--note-paper,var(--raised));color:var(--muted);font:var(--fs-xs) var(--font-ui);cursor:pointer}
/* The reader's place is a frame one pixel off the paper, so two card tones never touch as one mark. */
.board-desk__thread[aria-selected="true"]{outline:2px solid var(--accent);outline-offset:1px}
.board-desk__thread:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
/* The identity line: the number is never dropped; the kind and the order give way in a narrow column. */
.board-desk__thread-top{display:flex;align-items:baseline;gap:var(--space-2);min-width:0;white-space:nowrap;overflow:hidden}
.board-desk__thread-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-width:0;color:var(--text);font-size:var(--fs-base);font-weight:var(--fw-medium);line-height:var(--lh-snug);overflow-wrap:anywhere}
/* What the card owes, in the words the rows and the pane use: the count in the card's ink, the sentence
   it opens in the muted one, so a card that owes nothing never reads as a warning. */
.board-desk__thread-reason{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden;min-width:0;color:var(--muted);font:var(--fs-xs)/var(--lh-normal) var(--font-ui);overflow-wrap:anywhere}
.board-desk__thread-owed{color:var(--text);font-weight:var(--fw-normal)}
/* The footer: the lane in its own colour, whose it is, how much mail it holds, and when it last moved. */
.board-desk__thread-meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);min-width:0;overflow:hidden;white-space:nowrap;color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-desk__thread-meta > .board-row__owner{color:var(--text)}
.board-desk__thread-meta > .board-stamp{margin-left:auto}
.board-desk__thread-mail{font-variant-numeric:tabular-nums}
/* Mail outlives the card it names: the row keeps the number and says the record is gone, so a reader
   is not sent to a card the board no longer holds. */
.board-desk__thread-record{color:var(--muted)}
/* Below 1620 the list is one column of cards; at 1620 the desk gives it 44rem and the cards share it. */
@media (min-width:1620px){
  .board-desk__threads{grid-template-columns:repeat(2,minmax(0,1fr))}
}
`;
