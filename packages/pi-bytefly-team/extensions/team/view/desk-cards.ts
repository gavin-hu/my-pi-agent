/**
 * The cards column: the index the desk is opened by — one row per card a message names.
 *
 * A card is the round's unit, and `about` is the only thing a message says about which one it
 * belongs to. Grouping by it is what turns the bus's mail into something a reader scans by subject
 * rather than by sender: the rows answer "which card", and the mails column answers "what was said".
 *
 * Three rules the column keeps:
 *
 * - **One filter, and it is the chrome's.** Rows are the desk's cards matching `board.query` through
 *   `matchRank` — the same body the Works board and the palette read — so the desk narrows from the one
 *   control the page already has. A query can drop a card and can never add one: mail is what earns a row.
 * - **A row's number is the messages the mails column will draw.** The groups are built once, and both
 *   the list and every count read them, so a count cannot promise rows the pane beside it does not hold.
 * - **A card the board no longer has is still a group.** Mail outlives the card it names; the row
 *   keeps `#id`, and its second line says the record is gone rather than drawing a blank.
 *
 * The head is the kit's caption, like every other head on the page: `here` is where a reader asks who is
 * on the bus, so this column is a list of cards and nothing else (#1716).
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
  var paneHead = board.paneHead;
  var plural = board.plural;
  // The aggregate row's key: the desk's whole set, and the one value a press returns to. One literal in
  // the bundle, published for the desk's own reader.
  var ALL = "all";
  board.ALL_KEY = ALL;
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

  /**
   * Whether the filter names one group.
   *
   * A card is matched by the one body every surface reads. A card the board no longer holds has no
   * title, owner or note to match, so the id its row prints is what a needle may name; and the
   * uncarded bucket names no card at all, so a query hides it.
   */
  function matches(card, key, needle) {
    if (needle === "") return true;
    if (card !== undefined) return board.rank(card, needle) !== undefined;
    if (key === NO_CARD) return false;
    return needle.replace(/^#/, "").replace(/^0+(?=\d)/, "") === key;
  }

  /**
   * The groups the desk draws under one needle: one per card, newest first, and the uncarded group
   * last — it is a bucket rather than a subject, so it cannot outrank one.
   *
   * The needle is a parameter rather than board.query, so the column can count the set it narrowed
   * from as well as the set it draws, without a second rule for what a group is.
   */
  function groupsOf(view, needle) {
    var items = board.itemsOf(view);
    var query = needle.trim().toLowerCase();
    var groups = [];
    var byKey = {};
    for (var i = 0; i < items.length; i++) {
      var message = items[i];
      var named = cardKey(message);
      var key = named === undefined ? NO_CARD : named;
      var group = byKey[key];
      if (group === undefined) {
        var card = named === undefined ? undefined : board.findCard(view, named);
        if (!matches(card, key, query)) continue;
        group = { key: key, card: card, messages: [], newest: message.at, owed: 0 };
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

  /** The groups the column draws: the desk's cards, narrowed by the chrome's one filter. */
  function cardGroupsOf(view) {
    return groupsOf(view, board.query === undefined ? "" : board.query);
  }
  board.cardGroupsOf = cardGroupsOf;

  /**
   * The messages the mails column draws: the groups the cards column shows, then one card if pressed.
   *
   * One function for the list and for the count a card row prints, so the two cannot disagree: a
   * section is drawn exactly when its card is a row.
   */
  board.messagesOf = function (view) {
    var groups = cardGroupsOf(view);
    var out = [];
    for (var g = 0; g < groups.length; g++) {
      if (board.cardId !== undefined && board.cardId !== ALL && groups[g].key !== board.cardId) continue;
      for (var m = 0; m < groups[g].messages.length; m++) out.push(groups[g].messages[m]);
    }
    return out;
  };

  /**
   * Drop the card filter when the filter no longer shows that card.
   *
   * The query and the card narrow one list, so a query that hides the card a reader was on leaves a
   * selection the mails column cannot draw: the press goes with it, and so does its address.
   */
  board.keepCardIn = function (view) {
    if (board.cardId === undefined || board.cardId === ALL) return;
    var groups = cardGroupsOf(view);
    for (var i = 0; i < groups.length; i++) if (groups[i].key === board.cardId) return;
    board.cardId = undefined;
    if (board.writeAddress !== undefined) board.writeAddress();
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
    button.setAttribute("data-card", ALL);
    button.setAttribute("data-value", ALL);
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

  /**
   * The column's signature: the facts its rows print and nothing that moves on its own.
   *
   * A card's title and lane move when the card does; an age is drawn by the ticker and is not one. The
   * query is in it because a query can empty the list, and two empty lists say different things.
   */
  function signature(view, groups, query) {
    var parts = ["cards:" + (query || "") + ":" + (board.cardId || ALL)];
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
        ].join(":"),
      );
    }
    return parts.join("|");
  }

  /** One frame on the column: the caption, then the cards the filter allows. */
  board.renderCards = function (view) {
    var root = document.getElementById("board-desk-cards");
    if (root === null) return;
    // The card a reader pressed is one of these rows, so it leaves with the query that hid it.
    board.keepCardIn(view);
    var query = board.query === undefined ? "" : board.query;
    var groups = cardGroupsOf(view);
    // What the filter narrowed from: the same groups under no needle, so the pill's two numbers count one
    // fact — the cards the desk holds — rather than two rules of what a card is.
    var total = query === "" ? groups.length : groupsOf(view, "").length;
    // One width for the ref column: the aggregate's word, a card's id and the uncarded bucket are three
    // lengths, and a ref that sized itself to its own words gave one list three title columns. The widest
    // ref this render draws sets it, so a longer one widens the column instead of eliding (#1714).
    var refWidth = ALL.length;
    for (var w = 0; w < groups.length; w += 1) {
      var ref = groups[w].key === NO_CARD ? "no card" : "#" + groups[w].key;
      if (ref.length > refWidth) refWidth = ref.length;
    }
    root.style.setProperty("--desk-card-ref", refWidth + "ch");
    var sig = signature(view, groups, query);
    if (root.getAttribute("data-sig") === sig) return;
    root.setAttribute("data-sig", sig);
    root.textContent = "";
    root.appendChild(paneHead("cards", groups.length, total));
    if (groups.length === 0) {
      root.appendChild(
        el(
          "p",
          N.teamEmpty,
          board.itemsOf(view).length === 0 || query === ""
            ? "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send"
            : "nothing matches \u201c" + query + "\u201d \u2014 the filter names a card by its title, a note, an owner, or #id"
        )
      );
      return;
    }
    var list = el("ul", N.deskCardList);
    list.appendChild(aggregateRow(view, groups, board.cardId === undefined));
    for (var i = 0; i < groups.length; i++) list.appendChild(cardRow(view, groups[i], board.cardId === groups[i].key));
    root.appendChild(list);
  };
})();`;

/**
 * The cards column's rules, beside its client.
 *
 * The head is the kit's caption — `paneHead` draws it, so the three heads on the desk are one box at one
 * height and this stylesheet states none of them. A card row wears no paper until it is pointed at or
 * pressed — the desk's rule for mail rows applies here too, because this is an index and not a board of
 * cards — and the pressed row is the same 2px outline a pressed lane wears.
 */
export const CARDS_CSS = String.raw`
/* THE CARDS — the index the desk is opened by: one row per card a message names. */
.board-desk__cards{display:flex;flex-direction:column;gap:var(--space-1);min-width:0;min-height:0;overflow:auto;padding-top:var(--space-1)}
/* The card list: one row per card, no paper until pointed at or pressed. */
.board-desk__card-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.board-desk__card-row{appearance:none;display:flex;flex-direction:column;gap:2px;width:100%;min-width:0;min-height:var(--team-row-h);padding:var(--space-2);border:0;border-radius:var(--radius-md);background:transparent;color:var(--muted);font:var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-desk__card-row:hover{background:var(--raised)}
.board-desk__card-row[aria-pressed="true"]{outline:2px solid var(--accent);outline-offset:-2px;background:var(--raised)}
/* The row's first line is its envelope: the ref, the title, the debt, and the promise about the pane beside it. */
.board-desk__card-top{display:flex;align-items:baseline;gap:var(--space-2);min-width:0}
.board-desk__card-ref{flex:0 0 var(--desk-card-ref,5ch);color:var(--text);font-family:var(--font-mono)}
.board-desk__card-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
.board-desk__card-mark{flex:0 0 auto;color:var(--warn);font-variant-numeric:tabular-nums;white-space:nowrap}
.board-desk__card-count{flex:0 0 auto;color:var(--muted);font-variant-numeric:tabular-nums}
/* The second line is the card's place: the lane and the owner, the two facts the id cannot carry. */
.board-desk__card-facts{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
`;
