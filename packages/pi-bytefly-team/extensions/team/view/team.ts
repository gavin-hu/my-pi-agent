/**
 * The round's own shell: the band's host, the roster sheet's, and the mail's — three hosts, no grid.
 *
 * Until #1689 these were three columns of one grid inside one tab, and the tab filtered them: the members,
 * the asks and the activity were one picture a reader paged through. Two tabs ended that. The asks are the
 * band at the top of the works, the members are a sheet behind the chrome's presence line, and the mail is
 * the mails tab's whole body — so each host is its own element, filled the same way, and nothing is moved.
 *
 * **A frame must not take the reader's place.** Every host is a fixed element whose contents are rebuilt
 * only when the facts it prints have moved — a signature per column, one per pane in the mail column — so
 * a peer's heartbeat, a fold the reader opened, the scroll offset, and whatever has focus survive a
 * repaint. That is why each host is emptied of its own children once and never again, and why the folds
 * live in `board.collapsed` rather than in the DOM.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

export function teamJs(): string {
	return teamTemplate;
}

const teamTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var plural = board.plural;

  /**
   * The hosts, built once each: the band's column, the sheet's, and the mail's two panes.
   *
   * A host is where a column lives, not a view that shows it: the band is at the top of the works, the
   * fleet's column is inside the roster sheet, and the mail's column is the mails tab's body — three
   * places in the document, filled from one frame. A pane is a slot of its own because it moves on its
   * own clock — a message landing must not rebuild the history behind it — and the caption above them
   * is repainted only when its two counts move.
   */
  function slots() {
    if (board.teamPanels !== undefined) return board.teamPanels;
    var band = document.getElementById("board-band");
    var fleet = document.getElementById("board-fleet");
    var root = document.getElementById("board-team");
    if (!band || !fleet || !root) return undefined;
    var column = function (host, name) {
      host.textContent = "";
      host.removeAttribute("data-skeleton");
      var section = el("section", "bf-section " + N.teamColumn);
      section.setAttribute("data-column", name);
      host.appendChild(section);
      return section;
    };
    var agents = column(fleet, "agents");
    var active = column(band, "active");
    var activity = column(root, "activity");
    var caption = el("div", "");
    var waiting = el("section", "bf-section " + N.paneBody);
    waiting.setAttribute("data-pane", "waiting");
    waiting.setAttribute("aria-label", "Waiting");
    var recent = el("section", "bf-section " + N.paneBody);
    recent.setAttribute("data-pane", "recent");
    recent.setAttribute("aria-label", "Recent");
    activity.appendChild(caption);
    activity.appendChild(waiting);
    activity.appendChild(recent);
    board.teamPanels = {
      root: root,
      band: band,
      fleet: fleet,
      agents: agents,
      active: active,
      activity: activity,
      caption: caption,
      waiting: waiting,
      recent: recent,
    };
    return board.teamPanels;
  }

  /**
   * Refill one slot, but only when what it draws has moved.
   *
   * The signature is the facts the slot prints — ids, revisions, states, counts — so a frame
   * that changed nothing here leaves the rows, the scroll offset, and whatever the reader has
   * focused alone. The data-sig hook is the Board tab's lanes' own, not a second one.
   */
  function fill(slot, spec) {
    if (slot.getAttribute("data-sig") === spec.sig) return;
    slot.setAttribute("data-sig", spec.sig);
    slot.textContent = "";
    spec.build(slot);
  }

  /** The activity column's caption: the two counts, and nothing to click. */
  function fillCaption(slot, waiting, recent) {
    var sig = "ACTIVITY|" + waiting + "|" + recent;
    if (slot.getAttribute("data-sig") === sig) return;
    slot.setAttribute("data-sig", sig);
    slot.textContent = "";
    slot.appendChild(board.captionOf("Activity", waiting + recent, "row"));
  }

  /**
   * What the tab says when there is nothing at all to read.
   *
   * One sentence for the whole tab, with the columns folded away: three empty captions over
   * three empty panes is a page that looks broken rather than a board that is new.
   */
  function emptySentence() {
    return "no mail yet: nothing is waiting, and nothing has been said \u2014 a peer writes here with team send";
  }

  board.renderTeam = function (view) {
    var shell = slots();
    if (shell === undefined) return;
    // The toolbar's filter is one control for the works, and it narrows cards: the band's asks and the
    // mail queue stand still, because a filter over cards is not a filter over the bus.
    var query = board.query || "";
    var filtering = query !== "";
    var decisions = board.decisionsOf(view);
    var fleet = board.fleetColumn(view, decisions);
    var active = board.activeColumn(view, decisions, query, filtering);
    var feed = board.feedPanes(view);

    // Barren is nothing to read on this tab at all, and it is the mail's question only: the band says
    // "nothing to sign" for itself, and the sheet's column says who is missing. A board with no cards and
    // no debts but three pruned copies must not say there is no mail — the drawn rows are the answer.
    var barren = view.total === 0 && feed.waiting.total === 0 && feed.waiting.unheld === 0 && feed.recent.total === 0;
    var statement = shell.root.querySelector(":scope > .board-team__empty");
    if (barren) {
      shell.activity.hidden = true;
      if (statement === null) shell.root.appendChild(el("p", N.teamEmpty, emptySentence()));
      return;
    }
    shell.activity.hidden = false;
    if (statement !== null) statement.parentNode.removeChild(statement);

    fill(shell.agents, fleet);
    fill(shell.active, active);
    fillCaption(shell.caption, feed.waiting.total, feed.recent.total);
    fill(shell.waiting, feed.waiting);
    fill(shell.recent, feed.recent);
  };
})();`;
