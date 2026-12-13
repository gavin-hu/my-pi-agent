/**
 * The two hosts a frame fills on the works: the band at the top, and the roster sheet's column.
 *
 * Until #1689 these were three columns of one grid inside one tab — the members, the asks and the mail —
 * and the tab filtered them. Two tabs ended that: the asks are the band, the members are a sheet behind the
 * chrome's presence line, and the mail is the desk, which draws itself (`desk.ts`). So this module owns the
 * two hosts and the frame hands the desk its own turn.
 *
 * **A frame must not take the reader's place.** Every host is a fixed element whose contents are rebuilt
 * only when the facts it prints have moved — a signature per column — so a peer's heartbeat, a fold the
 * reader opened, the scroll offset, and whatever has focus survive a repaint. That is why each host is
 * emptied of its own children once and never again, and why the folds live in `board.collapsed` rather than
 * in the DOM.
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

  /**
   * The hosts, built once each: the band's column, and the fleet's inside the roster sheet.
   *
   * A host is where a column lives, not a view that shows it: the band is at the top of the works and the
   * fleet's column is inside the sheet behind the presence line — two places in the document, filled from
   * one frame.
   */
  function slots() {
    if (board.teamPanels !== undefined) return board.teamPanels;
    var band = document.getElementById("board-band");
    var fleet = document.getElementById("board-fleet");
    if (!band || !fleet) return undefined;
    var column = function (host, name) {
      host.textContent = "";
      host.removeAttribute("data-skeleton");
      var section = el("section", "bf-section " + N.teamColumn);
      section.setAttribute("data-column", name);
      host.appendChild(section);
      return section;
    };
    board.teamPanels = {
      band: band,
      fleet: fleet,
      agents: column(fleet, "agents"),
      active: column(band, "active"),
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

  board.renderTeam = function (view) {
    var shell = slots();
    if (shell === undefined) return;
    // The toolbar's filter is one control for the whole page, and it narrows cards: the band's asks stand
    // still, because a filter over cards is not a filter over the round — and the desk's card column
    // narrows from it too, so the two surfaces cannot come to find two different sets (#1716).
    var query = board.query || "";
    var filtering = query !== "";
    var decisions = board.decisionsOf(view);
    fill(shell.agents, board.fleetColumn(view, decisions));
    fill(shell.active, board.activeColumn(view, decisions, query, filtering));
    // The desk is its own surface with its own columns: the cards index is handed the snapshot first,
    // then the mails and messages panes paint what moved — which is why a mail landing cannot repaint the
    // band behind it, and a card the reader pressed does not rebuild the text beside it.
    board.renderCards(view);
    board.renderDesk(view);
  };
})();`;
