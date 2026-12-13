/**
 * The who filter's data: the scope over the bus's sessions, and the rows it offers.
 *
 * It is not mail, and it is not the roster #1689 removed. The rows are drawn only while the filter's
 * list is open, at the head of the cards column (`desk-cards.ts`), and each carries the two debts that
 * make the list beside it legible — the mail this desk holds that names that session, and the asks it has
 * let sit past the bound — and the first is a *promise about the mails pane*: the rows it will draw under
 * this row, computed by the one function that also builds them, never a count from somewhere else. Who is
 * here stays the chrome's `here` sheet, so this column wears no monogram, no machine and no card list: the
 * filter earns its row or it does not earn it at all.
 *
 * Its own module because the sessions are the filter the mails pane is narrowed by rather than a
 * population of their own: the cards column asks it for rows and for the scope, and the two halves
 * publish what they need on `board` the way every fragment of this bundle does.
 */

/** The who pane's client, spliced into the page's bundle beside the desk's. */
export function whoJs(): string {
	return whoTemplate;
}

const whoTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var plural = board.plural;

  /** The aggregate row's id: the desk draws everything it holds, and that is not a session. */
  var EVERYONE = "all";
  board.EVERYONE_ID = EVERYONE;

  /**
   * The word this page draws a state by.
   *
   * Through the one function every column reads rather than a table of its own: a recipient and a
   * roster row are the same session, and one surface spelling a state its own way is how a page came
   * to say working 4m beside free (#1357). A recipient carries no turn, so the word is the state's.
   */
  function stateWord(state) {
    return board.wordOf(state === undefined ? undefined : { state: state }).word;
  }

  /** A state dot, with the word it stands for on the hover: a colour alone says nothing. */
  function dot(state) {
    var node = el("span", N.dot);
    node.setAttribute("data-state", state === undefined ? "unknown" : state);
    node.setAttribute("aria-hidden", "true");
    node.title = stateWord(state);
    return node;
  }
  board.deskDot = dot;

  /** Every message the desk holds, capped by the ledger rather than by this pane. */
  function itemsOf(view) {
    return view === undefined || view.mail === undefined ? [] : view.mail.items;
  }
  board.itemsOf = itemsOf;

  /**
   * The rows the list holds for one session, in the order it draws them.
   *
   * One function, used for the rows and for the count printed beside them, because a number that is a
   * promise about the next pane has to be computed by the pane that keeps it.
   */
  function filteredBy(items, id) {
    if (id === EVERYONE) return items;
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var message = items[i];
      if (message.from.id === id) {
        out.push(message);
        continue;
      }
      for (var t = 0; t < message.to.length; t++) {
        if (message.to[t].id === id) {
          out.push(message);
          break;
        }
      }
    }
    return out;
  }
  board.filteredBy = filteredBy;

  /** A teammate row's name is its name; an end of a message carries its label. One word for both. */
  function browserName(person) {
    return person.name === undefined ? person.label : person.name;
  }

  /**
   * Every row the who pane draws, with the count each one promises.
   *
   * The everyone row leads, then the roster in its own order — a repaint never reorders it — then any id
   * the mail names that the roster does not, in the order the mail first names it. The list is newest
   * first, so that order is the recency order a reader would have chosen for a session the bus dropped.
   */
  function whoOf(view) {
    var items = itemsOf(view);
    var rows = [{ id: EVERYONE, name: "everyone", count: items.length }];
    var known = {};
    known[EVERYONE] = true;
    function push(person) {
      if (person === undefined || known[person.id]) return;
      known[person.id] = true;
      rows.push({
        id: person.id,
        name: browserName(person),
        state: person.state,
        mail: person.mail,
        overdue: person.overdue,
        count: filteredBy(items, person.id).length,
      });
    }
    var roster = view.teammates === undefined ? [] : view.teammates;
    for (var i = 0; i < roster.length; i++) push(roster[i]);
    for (var m = 0; m < items.length; m++) {
      push(items[m].from);
      for (var t = 0; t < items[m].to.length; t++) push(items[m].to[t]);
    }
    return rows;
  }
  board.whoOf = whoOf;

  /**
   * One row of the who pane: a button, a state, a name, and the two numbers.
   *
   * The count is the rows the list will draw under this row. The owed mark is the roster's own count of
   * asks that have sat past the bound, in the warn ink the roster draws it in, and it is absent rather
   * than zero when a record says nothing — a session with no overdue asks is not a claim the bus makes.
   */
  function whoRow(view, row, selected) {
    var item = el("li", "");
    var button = el("button", N.deskWhoRow);
    button.type = "button";
    // The same hook a strip's item wears: it names the place it selects, and the button beside it says
    // whether that place is the one in force.
    button.setAttribute("data-value", row.id);
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    if (row.id === EVERYONE) {
      // The aggregate is not a session and has no state: the ring's width is reserved so every name
      // starts at one x, and nothing is drawn in it.
      var gap = el("span", N.dot);
      gap.setAttribute("data-state", "none");
      gap.setAttribute("aria-hidden", "true");
      button.appendChild(gap);
    } else {
      button.appendChild(dot(row.state));
    }
    button.appendChild(el("span", N.deskWhoName, row.id === EVERYONE ? "everyone" : board.nameOf(view, { id: row.id, label: row.name })));
    if (row.overdue !== undefined && row.overdue.count > 0) {
      var mark = el("span", N.deskWhoMark, row.overdue.count + " owed");
      mark.title = plural(row.overdue.count, "ask") + " past the bound" + (row.overdue.age === undefined ? "" : " \u00b7 oldest " + row.overdue.age);
      button.appendChild(mark);
    }
    button.appendChild(el("span", N.deskWhoCount, String(row.count)));
    // The inbox depth the roster knows lives on the hover: it counts files this desk does not hold, and
    // the number the row prints is the one the pane beside it keeps.
    button.title =
      row.id === EVERYONE
        ? "Every message this page draws: " + plural(row.count, "send")
        : "Mail to or from " + row.name + (row.mail === undefined ? "" : " \u00b7 " + plural(row.mail, "unread file") + " in its inbox");
    button.addEventListener("click", function () {
      board.showWho(row.id);
    });
    item.appendChild(button);
    return item;
  }
  board.deskWhoRow = whoRow;
})();`;

/**
 * The who pane's rules, beside its client.
 *
 * A filter is a column of names, not a board of cards: the row wears no paper until it is pointed at or
 * pressed, the space between two names is what separates them, and the number the row promises is the
 * last thing on the line. Below the width that draws three panes the column becomes a strip of the same
 * buttons — a filter that wraps, rather than a dialog a reader has to open to narrow a list.
 */
export const WHO_CSS = String.raw`
/* THE WHO — a filter, and the debts that make the mail beside it legible. Not the roster: no monogram,
   no machine, no card list; who is here is the chrome's own here sheet. */
.board-desk__who{display:flex;flex-direction:column;gap:var(--space-1);min-width:0;min-height:0;overflow:auto;padding-top:var(--space-1)}
/* Rows sit close: a column of tinted blocks is a board of cards, and this is a filter's list. */
.board-desk__who-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.board-desk__who-row{appearance:none;display:flex;align-items:center;gap:var(--space-2);width:100%;min-width:0;min-height:var(--team-row-h);padding:0 var(--space-2);border:0;border-radius:var(--radius-md);background:transparent;color:var(--muted);font:var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-desk__who-row:hover{background:var(--raised)}
/* The filter in force wears the desk's own mark, the one a mail row wears: a frame and a step of paper,
   never a stroke on an edge. */
.board-desk__who-row[aria-pressed="true"]{outline:2px solid var(--accent);outline-offset:-2px;background:var(--raised)}
/* The aggregate is not a session and wears no state: the ring's width is reserved so every name starts at
   one x, and nothing is drawn in it. */
.board-dot[data-state="none"]{background:transparent;box-shadow:none}
.board-desk__who-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
.board-desk__who-mark{flex:0 0 auto;color:var(--warn);font-variant-numeric:tabular-nums;white-space:nowrap}
.board-desk__who-count{flex:0 0 auto;color:var(--muted);font-variant-numeric:tabular-nums}

/* Below three panes the who column is a strip over the list: the very rows that were clicked at full
   width are the ones pressed here, and its caption goes — the count is on every button, and a caption
   over a strip of buttons is a second count. */
@media (max-width:1199px){
  .board-desk__who{grid-column:1/-1;flex-direction:row;flex-wrap:wrap;gap:var(--space-1);max-height:none;overflow:visible;padding-top:0}
  .board-desk__who > .bf-section__cap{display:none}
  .board-desk__who-list{flex-direction:row;flex-wrap:wrap;gap:var(--space-1)}
  .board-desk__who-row{width:auto;padding:0 var(--space-2)}
  .board-desk__who > .board-team__empty{flex:1 1 100%;margin:0}
}
`;
