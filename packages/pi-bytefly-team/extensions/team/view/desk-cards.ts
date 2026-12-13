/**
 * The cards column: the index the desk is opened by — one row per card a message names.
 *
 * A card is the round's unit, and `about` is the only thing a message says about which one it
 * belongs to. Grouping by it is what turns the bus's mail into something a reader scans by subject
 * rather than by sender: the who filter at the column's head narrows by session, the rows below it
 * answer "which card", and the mails column answers "what was said".
 *
 * Two rules the column keeps:
 *
 * - **A row's number is the messages the mails column will draw.** The groups are built from the
 *   same `filteredBy` the list is, under the same session filter, so a count cannot promise rows
 *   the pane beside it does not hold.
 * - **A card the board no longer has is still a group.** Mail outlives the card it names; the row
 *   keeps `#id`, and its second line says the record is gone rather than drawing a blank.
 *
 * The who filter is a disclosure, not a column: sessions are the filter over the mail, and they
 * earn a row each only while the list is open. `here` stays the roster a reader reads.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

/** The cards column's client, spliced into the page's bundle beside the desk's. */
export function cardsJs(): string {
	return cardsTemplate;
}

const cardsTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var plural = board.plural;
  var SCOPE_ALL = board.EVERYONE_ID;
  var NO_CARD = "none";

  // The card a message names: #1607 and 1607 are one card, and no about is the uncarded group.
  function cardKey(message) {
    if (message.about === undefined) return undefined;
    var key = String(message.about).replace(/^#/, "").trim();
    return key === "" ? undefined : key;
  }
  board.cardKey = cardKey;

  /** The card a message names, when the board still holds it. */
  board.deskCardOf = function (view, message) {
    var key = cardKey(message);
    return key === undefined ? undefined : board.findCard(view, key);
  };

  /** The name the filter's label prints for a scope: a session's word, or the aggregate's. */
  board.whoNameOf = function (view, id) {
    return id === SCOPE_ALL ? "everyone" : board.nameOf(view, { id: id, label: id });
  };

  /**
   * The groups the column draws, under the session filter: one per card, newest first, and the
   * uncarded group last — it is a bucket rather than a subject, so it cannot outrank one.
   */
  function cardGroupsOf(view) {
    var items = board.filteredBy(board.itemsOf(view), board.whoId === undefined ? SCOPE_ALL : board.whoId);
    var groups = [];
    var byKey = {};
    for (var i = 0; i < items.length; i++) {
      var message = items[i];
      var card = cardKey(message);
      var key = card === undefined ? NO_CARD : card;
      var group = byKey[key];
      if (group === undefined) {
        group = {
          key: key,
          card: key === NO_CARD ? undefined : board.findCard(view, key),
          messages: [],
          newest: message.at,
          owed: 0,
        };
        byKey[key] = group;
        groups.push(group);
      }
      group.messages.push(message);
      if (message.at > group.newest) group.newest = message.at;
      if (message.owed !== "read") group.owed = group.owed + 1;
    }
    groups.sort(function (a, b) {
      if (a.key === NO_CARD) return 1;
      if (b.key === NO_CARD) return -1;
      return b.newest - a.newest;
    });
    return groups;
  }
  board.cardGroupsOf = cardGroupsOf;

  /**
   * The messages the mails column draws: the session filter, then the card filter.
   *
   * One function for the list and for the count a card row prints, so the two cannot disagree.
   */
  board.messagesOf = function (view) {
    var items = board.filteredBy(board.itemsOf(view), board.whoId === undefined ? SCOPE_ALL : board.whoId);
    if (board.cardId === undefined || board.cardId === SCOPE_ALL) return items;
    var out = [];
    for (var i = 0; i < items.length; i++) if (cardKey(items[i]) === board.cardId) out.push(items[i]);
    return out;  };

  /**
   * Drop the card filter when the session filter no longer holds that card's mail.
   *
   * The two filters narrow one list, so a session change can empty the card a reader was on: a card
   * row kept there would promise messages the mails column cannot draw.
   */
  board.keepCardIn = function (view) {
    if (board.cardId === undefined || board.cardId === SCOPE_ALL) return;
    var groups = cardGroupsOf(view);
    for (var i = 0; i < groups.length; i++) if (groups[i].key === board.cardId) return;
    board.cardId = undefined;
  };

  /** The card's lane and owner, as the row's second line; what it is when the board holds no record. */
  function cardFacts(view, group) {
    if (group.card === undefined) return group.key === NO_CARD ? "mail that names no card" : "the board no longer holds it";
    var parts = [];
    var lane = board.laneOf(view, group.card.lane);
    parts.push(lane === undefined ? group.card.lane : lane.label.toLowerCase());
    if (group.card.owner !== undefined) parts.push(board.nameOf(view, group.card.owner));
    return parts.join(" \u00b7 ");
  }

  /** The column's first row: every card, the aggregate a pressed row returns to. */
  function aggregateRow(view, groups, selected) {
    var item = el("li", "");
    var button = el("button", N.deskCardRow);
    button.type = "button";
    button.setAttribute("data-card", "all");
    button.setAttribute("data-value", "all");
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    var top = el("span", N.deskCardTop);
    top.appendChild(el("span", N.deskCardRef, "all"));
    top.appendChild(el("span", N.deskCardTitle, "every card"));
    var messages = 0;
    var owed = 0;
    for (var i = 0; i < groups.length; i++) {
      messages += groups[i].messages.length;
      owed += groups[i].owed;
    }
    if (owed > 0) top.appendChild(el("span", N.deskCardMark, owed + " owed"));
    top.appendChild(el("span", N.deskCardCount, String(messages)));
    button.appendChild(top);
    button.appendChild(el("span", N.deskCardFacts, plural(groups.length, "card")));
    button.title = "Every card the desk holds mail for";
    button.addEventListener("click", function () {
      board.showCard(undefined);
    });
    item.appendChild(button);
    return item;
  }

  /** One card row: the ref, the title, the debt and the count; then the lane and the owner. */
  function cardRow(view, group, selected) {
    var item = el("li", "");
    var button = el("button", N.deskCardRow);
    button.type = "button";
    button.setAttribute("data-card", group.key);
    button.setAttribute("data-value", group.key);
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    var top = el("span", N.deskCardTop);
    top.appendChild(el("span", N.deskCardRef, group.key === NO_CARD ? "no card" : "#" + group.key));
    top.appendChild(
      el(
        "span",
        N.deskCardTitle,
        group.card === undefined
          ? group.key === NO_CARD
            ? board.firstLine(group.messages[0].text)
            : "#" + group.key
          : group.card.title
      )
    );
    if (group.owed > 0) {
      var mark = el("span", N.deskCardMark, group.owed + " owed");
      mark.title = plural(group.owed, "message") + " still owes an answer or a start";
      top.appendChild(mark);
    }
    top.appendChild(el("span", N.deskCardCount, String(group.messages.length)));
    button.appendChild(top);
    var facts = cardFacts(view, group);
    button.appendChild(el("span", N.deskCardFacts, facts));
    button.title =
      (group.key === NO_CARD
        ? plural(group.messages.length, "message") + " that names no card"
        : "#" + group.key + (group.card === undefined ? " \u2014 the board no longer holds this card" : " " + group.card.title) +
          " \u2014 " + plural(group.messages.length, "message")) +
      " \u00b7 " +
      facts;
    button.addEventListener("click", function () {
      board.showCard(group.key);
    });
    item.appendChild(button);
    return item;
  }

  /** The session filter's head: the scope in force, and the list it opens. */
  function whoFilter(view, scope) {
    var head = el("div", N.deskCardsHead);
    var button = el("button", "bf-field bf-field--button " + N.deskWhoToggle, board.whoNameOf(view, scope));
    button.type = "button";
    button.setAttribute("data-value", scope);
    button.setAttribute("aria-expanded", board.whoOpen === true ? "true" : "false");
    button.setAttribute("aria-haspopup", "listbox");
    button.title = "Narrow the mail to one session \u2014 the number beside a name is the mail it draws";
    button.addEventListener("click", function () {
      board.toggleWho();
    });
    head.appendChild(button);
    return head;
  }

  /** The sessions the filter offers, drawn by the who pane's own rows so one name reads one way. */
  function whoMenu(view, scope) {
    var list = el("ul", N.deskWhoList);
    var rows = board.whoOf(view);
    for (var r = 0; r < rows.length; r++) list.appendChild(board.deskWhoRow(view, rows[r], rows[r].id === scope));
    return list;
  }

  /** Open or close the filter's list: a disclosure, not a dialog, so nothing else on the page moves. */
  board.toggleWho = function () {
    board.whoOpen = board.whoOpen !== true;
    if (board.view !== undefined) board.renderCards(board.view);
  };

  /**
   * The column's signature: the facts its rows print and nothing that moves on its own.
   *
   * A card's title and lane move when the card does; an age is drawn by the ticker and is not one.
   */
  function signature(view, groups, scope) {
    var parts = ["cards:" + scope + ":" + (board.cardId || SCOPE_ALL) + ":" + (board.whoOpen === true ? 1 : 0)];
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      parts.push(
        [
          group.key,
          group.messages.length,
          group.owed,
          group.newest,
          group.card === undefined ? "" : group.card.rev,
          group.card === undefined ? "" : group.card.title,
          group.card === undefined ? "" : group.card.lane,
          group.card === undefined || group.card.owner === undefined ? "" : group.card.owner.id || group.card.owner.label,
        ].join(":")
      );
    }
    return parts.join("|");
  }

  /** One frame on the column: the filter, its list while open, then the cards. */
  board.renderCards = function (view) {
    var root = document.getElementById("board-desk-cards");
    if (root === undefined) return;
    var scope = board.whoId === undefined ? SCOPE_ALL : board.whoId;
    var groups = cardGroupsOf(view);
    var sig = signature(view, groups, scope);
    if (root.getAttribute("data-sig") === sig) return;
    root.setAttribute("data-sig", sig);
    root.textContent = "";
    root.appendChild(whoFilter(view, scope));
    if (board.whoOpen === true) root.appendChild(whoMenu(view, scope));
    if (groups.length === 0) {
      root.appendChild(
        el(
          "p",
          N.teamEmpty,
          view.mail === undefined || board.itemsOf(view).length === 0
            ? "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send"
            : "nothing " + (scope === SCOPE_ALL ? "here" : "to or from " + board.whoNameOf(view, scope)) + " names a card yet"
        )
      );
      return;
    }
    var list = el("ul", N.deskCardList);
    list.appendChild(aggregateRow(view, groups, board.cardId === undefined));
    for (var i = 0; i < groups.length; i++) list.appendChild(cardRow(view, groups[i], board.cardId === groups[i].key));
    root.appendChild(list);
    var messages = 0;
    for (var m = 0; m < groups.length; m++) messages += groups[m].messages.length;
    root.appendChild(el("p", N.teamEmpty, plural(groups.length, "card") + " \u00b7 " + plural(messages, "message")));
  };
})();`;

/**
 * The cards column's rules, beside its client.
 *
 * The head is the caption's own box: the who filter is the column's title, at the height every
 * desk head shares, and the 2px rule under it is the column's one edge. A card row wears no paper
 * until it is pointed at or pressed — the desk's rule for mail rows applies here too, because this
 * is an index and not a board of cards — and the filter in force is the same 2px outline a pressed
 * lane wears.
 */
export const CARDS_CSS = String.raw`
/* THE CARDS — the index the desk is opened by: one row per card a message names. */
.board-desk__cards{display:flex;flex-direction:column;gap:var(--space-1);min-width:0;min-height:0;overflow:auto;padding-top:var(--space-1)}
/* The filter's head is a caption's box, at a caption's height: the desk's three heads share one line. */
.board-desk__cards-head{display:flex;align-items:center;gap:var(--space-2);min-height:calc(var(--space-6) + var(--space-1) + 2px);padding:0 var(--space-3) var(--space-1);border-bottom:2px solid var(--border)}
.board-desk__who-toggle{flex:1 1 auto;min-width:0;justify-content:space-between;text-align:left;color:var(--muted)}
.board-desk__who-toggle:hover{color:var(--text)}
.board-desk__who-toggle::after{content:"\25be";margin-left:var(--space-2);font:var(--fs-sm) var(--font-ui);color:var(--muted)}
/* The filter open: the who pane's own rows, above the cards they narrow. */
.board-desk__cards > .board-desk__who-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
/* The card list: one row per card, no paper until pointed at or pressed. */
.board-desk__card-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.board-desk__card-row{appearance:none;display:flex;flex-direction:column;gap:2px;width:100%;min-width:0;min-height:var(--team-row-h);padding:var(--space-2);border:0;border-radius:var(--radius-md);background:transparent;color:var(--muted);font:var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-desk__card-row:hover{background:var(--raised)}
.board-desk__card-row[aria-pressed="true"]{outline:2px solid var(--accent);outline-offset:-2px;background:var(--raised)}
/* The row's first line is its envelope: the ref, the title, the debt, and the promise about the pane beside it. */
.board-desk__card-top{display:flex;align-items:baseline;gap:var(--space-2);min-width:0}
.board-desk__card-ref{flex:0 0 auto;color:var(--text);font-family:var(--font-mono)}
.board-desk__card-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
.board-desk__card-mark{flex:0 0 auto;color:var(--warn);font-variant-numeric:tabular-nums;white-space:nowrap}
.board-desk__card-count{flex:0 0 auto;color:var(--muted);font-variant-numeric:tabular-nums}
/* The second line is the card's place: the lane and the owner, the two facts the id cannot carry. */
.board-desk__card-facts{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
`;
