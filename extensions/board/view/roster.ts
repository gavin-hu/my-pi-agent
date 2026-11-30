/**
 * Who is on the team, joined with what they hold — the Agents column's data.
 *
 * The snapshot carries two records that only make sense together: the bus's sessions
 * (`view.teammates`) and the rollup's owners (`view.round.owners`). Joining them is the
 * one rule the column needs, and it is here rather than in the painter so a test can ask
 * it directly: the lead pinned first in every state, then the living, the dead, the aged
 * and the unrecorded, each by label.
 *
 * Two decisions worth naming:
 *
 * - **The lead is pinned above the sort**, including when it is `quiet`, `gone`, or has
 *   no record at all. A lead with no bus record still holds the gates, so a column that
 *   let a working peer outrank it would point the reader away from the one row that
 *   answers.
 * - **A label is a name a session asked for.** A plain object inherits `constructor` and
 *   `__proto__`, so an owner labelled one reads as a hit that was never written; every map
 *   here is null-prototype.
 *
 * A label the bus has no record of, holding nothing, is history: it folds into one row that
 * states what it finished, because the set only grows with every label that ever claimed a
 * card. The rules (`isHistoryOwner` and `labelKey`) are the terminal's, spliced in: the fragment
 * has no import graph, so every body it calls has to be handed over, and the maps it keys by
 * label use this module's key rather than a fourth spelling.
 */

export function rosterJs(rules: {
	historyOwner: string;
	sameLabel: string;
	labelKey: string;
	unreadable: string;
}): string {
	return rosterTemplate
		.replace("__UNREADABLE__", rules.unreadable)
		.replace("__SAME_LABEL__", rules.sameLabel)
		.replace("__LABEL_KEY__", rules.labelKey)
		.replace("__HISTORY_OWNER__", rules.historyOwner);
}

const rosterTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /**
   * The sentence for mail this build cannot read, spliced here because this fragment carries a
   * refused file onto a teammate's row; the Waiting pane prints it from the same board object,
   * and that fragment runs after this one.
   */
  var unreadableText = __UNREADABLE__;
  board.unreadableText = unreadableText;

__SAME_LABEL__

__LABEL_KEY__

__HISTORY_OWNER__

  /** The map the roster's label keys come from: one body, in the fragment that draws first. */
  var labelMap = board.labelMap;

  /** The order the column reads: the lead, then alive, dead, aged, and unrecorded. */
  function rankOf(agent) {
    if (agent.lead) return -1;
    if (agent.state === "live") return 0;
    // A crash outranks a stale heartbeat: one is news, the other may be a long turn.
    if (agent.state === "gone") return 1;
    if (agent.state === "quiet") return 2;
    return 3;
  }

  /**
   * Every agent the board knows about: the bus's sessions, plus the owners a card names.
   *
   * The bus's row keeps its own spelling of the label, and the card's joins onto it. A card's
   * owner label is the name its write knew, so a session that renamed after claiming one would
   * draw twice under two names; the snapshot resolves that by the owner's id before it sends the
   * cards (lib/workflow/round-text.ts), so the one name left is the one the session answers to.
   */
  board.rosterOf = function (view) {
    var round = view.round;
    // Absent, not empty: null means no bus here, so every state reads "no record" rather than
    // claiming a session is gone.
    var roster = view.teammates === undefined ? null : view.teammates;
    var owners = labelMap();
    for (var i = 0; i < round.owners.length; i++) {
      var group = round.owners[i];
      // The id when the card recorded one (#925): a name is a word two sessions may hold, so the key
      // that pairs a card with its row is the identity, and the label is only the fallback.
      owners[group.id || labelKey(group.label)] = { id: group.id, label: group.label, live: group.cards, done: group.done };
    }
    var rows = [];
    var seen = labelMap();
    if (roster !== null) {
      for (var j = 0; j < roster.length; j++) {
        var mate = roster[j];
        seen[mate.id || labelKey(mate.label)] = true;
        rows.push({
          id: mate.id,
          label: mate.label,
          // The team's word for the session, which is what the card prints: the address beside it is
          // the key a card owner joins on and a tooltip, so both travel.
          name: mate.name,
          state: mate.state,
          working: mate.working === true,
          lead: mate.lead === true,
          you: mate.you === true,
          mail: mate.mail,
          // Carried rather than derived: the row restates every field it draws, so a fact the
          // snapshot adds reaches the card only by a line here.
          refused: mate.refused,
          listening: mate.listening,
          machine: mate.machine,
          seen: mate.seen,
          cards: owners[mate.id || labelKey(mate.label)] || { live: [], done: [] }
        });
      }
    }
    // An owner the bus has no record of is still somebody: the queue may be reporting its
    // work as free, and a label that ever claimed a card stays an owner for good.
    for (var key in owners) {
      if (seen[key]) continue;
      rows.push({
        id: owners[key].id,
        label: owners[key].label,
        // No record, so no slot was read for it: the address the card recorded is the only name
        // there is, and it is the name this row has always printed.
        name: owners[key].label,
        state: roster === null ? "unknown" : "absent",
        working: false,
        lead: false,
        you: false,
        mail: 0,
        listening: undefined,
        seen: undefined,
        cards: owners[key]
      });
    }
    rows.sort(function (a, b) { return rankOf(a) - rankOf(b) || a.label.localeCompare(b.label); });

    var agents = [];
    var history = [];
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      // A machine with no bus folds nobody: nobody can be called absent there.
      var historyOwner = isHistoryOwner(row.id, row.label, row.cards.live.length, roster === null ? undefined : roster);
      if (historyOwner) history.push(row);
      else agents.push(row);
    }
    // Unfolded, history reads by what it finished and then by name, so the list says who did
    // the work rather than who sorts first.
    history.sort(function (a, b) {
      return b.cards.done.length - a.cards.done.length || a.label.localeCompare(b.label);
    });
    // The machines are the bus's own rows, drawn as they came: this column asks nothing further of
    // one, because a machine has no lane, no mail and no name to settle.
    return { agents: agents, history: history, roster: roster, machines: view.machines || [] };
  };

  /**
   * The joined rows for one frame, computed once.
   *
   * Every card and every mail row asks for a session's word, and the join is the same answer each
   * time within a frame: a page with thirty cards and a queue would otherwise rebuild the whole
   * roster per card. A frame arrives as a new object, so the cache cannot outlive what it describes.
   */
  var rowsFrame;
  var rowsJoined;
  function rowsOf(view) {
    if (rowsFrame !== view) {
      var joined = board.rosterOf(view);
      rowsFrame = view;
      rowsJoined = joined.agents.concat(joined.history);
    }
    return rowsJoined;
  }

  /**
   * The roster row for one session, found the way a card is paired with its owner: by the id the
   * record carries, and by a word only when the owner has no id.
   *
   * The id first is the whole rule. A card records the name its write knew, and a session that joined
   * or renamed since holds a different word under the same id, so a lookup by word alone would miss a
   * row that is right there — lib/workflow/round-text.ts resolves an owner the same way, and the page
   * and the round must name one session the same.
   */
  function rowOf(view, owner) {
    if (owner === undefined) return undefined;
    var rows = rowsOf(view);
    if (owner.id !== undefined) {
      for (var i = 0; i < rows.length; i++) if (rows[i].id === owner.id) return rows[i];
    }
    for (var j = 0; j < rows.length; j++) {
      // Either word a row answers to: the team's name, or the label the bus holds.
      if (sameLabel(rows[j].label, owner.label) || sameLabel(rows[j].name, owner.label)) return rows[j];
    }
    return undefined;
  }

  /**
   * The team's word for one session, or the word the card kept when nothing backs it.
   *
   * One resolver behind every surface that prints a session: a card's owner, a message's sender, a
   * recipient. The page already had both words and printed whichever the surface was written with, so
   * one board could name kate on a card and my-pi-agent-51d173 on the mail beside it.
   */
  board.nameOf = function (view, owner) {
    if (owner === undefined) return "";
    // A roster row carries its own word already; the join would tell it nothing.
    if (owner.name !== undefined) return owner.name;
    var row = rowOf(view, owner);
    return row === undefined ? owner.label : row.name;
  };

  /**
   * The word the bus holds for a holder: the address a peer sends to, and the hover beside its name.
   *
   * From the row nameOf joins, so a surface that prints both words prints one session's facts — and
   * the address is the one the bus holds **now**, not the word the card recorded (#1085): a session
   * restarted under a new label must never hover a word a send refuses. A holder no row answers keeps
   * the word its card carries, which is what the page printed before any of this.
   */
  board.addressOf = function (view, owner) {
    if (owner === undefined) return "";
    var row = rowOf(view, owner);
    return row === undefined ? owner.label : row.label;
  };

  /**
   * The hover word: the name a reader sees, and the address beside it only when the two differ.
   *
   * The address is what a peer sends to, so it is never dropped — it is the tooltip rather than the
   * heading, which is the shape #1059 gave the Agents column.
   */
  board.addressed = function (view, owner) {
    if (owner === undefined) return "";
    var name = board.nameOf(view, owner);
    var address = board.addressOf(view, owner);
    return name === address ? name : name + " (" + address + ")";
  };
})();`;
