/**
 * The Agents column: one card per session, the lead pinned first.
 *
 * The card answers three questions in the order a lead asks them — *who*, *how are they*,
 * *what are they holding* — and answers each as a shape rather than a sentence: a monogram
 * and a name, a state pill whose word is always spelled out beside the dot, and one line per
 * mission with the lane as a bar.
 *
 * Two of the card's facts are the reason it exists rather than a bare list:
 *
 * - **A lead's card counts what waits for it.** The eye starts top-left while the queue is in
 *   the middle column, so the first card points at it: `1 needs you`.
 * - **A quiet session's pill carries its age.** "quiet" alone does not tell a lead whether to
 *   reclaim the card a session dropped; the heartbeat age does — and a working session's does the
 *   same for its turn, so a long think reads differently from a stuck one.
 *
 * A label the bus has no record of, holding nothing, is history — not a row, and not a fold: the
 * column is about who is here, so the row that stated those labels once each is gone with them.
 */

export function fleetJs(): string {
	return fleetTemplate;
}

const fleetTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var chipNode = board.chipNode;
  var plural = board.plural;
  var unreadableText = board.unreadableText;

  /**
   * The words a session's state can be read as; a colour never carries it alone.
   *
   * The fallback table, not the answer: "wordOf" is what both columns draw, because a session
   * inside a turn reads "working" and no state the roster files says that. Local rather than
   * published, because the resolver is the only reader — a published table is a second door for
   * a surface to take instead (#1357).
   */
  var STATE_WORD = { live: "free", quiet: "quiet", gone: "gone", absent: "no record", unknown: "\u2014" };

  /**
   * The one word a session's state is read as, and the moment it carries.
   *
   * Published, because two columns say it: the Agents card prints it beside the dot, and the
   * queue's owner cell reads it for the row it names. A turn outranks the state — a live session
   * inside one is "working", not "free" — so a resolver each column called itself is how one
   * session started reading two ways on one page (#1357). The moment comes back with the word, so
   * the cell with room for an age draws "working {age}" and the one without prints the word alone,
   * both from one decision.
   */
  function wordOf(row) {
    if (row === undefined) return { word: STATE_WORD.unknown };
    // A turn is a different fact from a heartbeat, and the one a lead picking a card up needs:
    // "working" is a session that will read the handoff at the end of its turn.
    if (row.working) {
      return row.turnAt === undefined
        ? { word: "working" }
        : { word: "working", at: row.turnAt, wording: "working {age}" };
    }
    if (row.state === "quiet" && row.seen !== undefined) {
      return { word: "quiet", at: row.seen, wording: "quiet {age}" };
    }
    return { word: STATE_WORD[row.state] || row.state };
  }
  board.wordOf = wordOf;

  /** How many missions one card prints before it counts the rest. */
  var MISSIONS = 3;

  /**
   * The two graphemes a session is recognised by.
   *
   * Two and not one, because billing-core and billing-other share a first letter; and by
   * code point, so a label a session chose in its own script is not cut through the middle of
   * a character. Escaped like any other text, because it is one.
   */
  function monogram(label) {
    var letters = Array.from ? Array.from(label) : label.split("");
    return letters.slice(0, 2).join("").toUpperCase();
  }

  /** How the session is doing, as a pill: the word, the age a quiet or a working one needs, and a dot. */
  function statePill(agent) {
    var pill = el("span", N.agentState);
    pill.setAttribute("data-state", agent.state);
    var dot = el("span", N.dot);
    dot.setAttribute("data-state", agent.state);
    dot.setAttribute("aria-hidden", "true");
    pill.appendChild(dot);
    var said = wordOf(agent);
    // No stamp, no age: a record written before the clock was carried says the word and never
    // guesses one, and a turn without it is the one case that needs the longer spoken form.
    if (said.at === undefined) {
      pill.appendChild(document.createTextNode(said.word));
      if (agent.working) pill.setAttribute("aria-label", "working, inside a turn");
      return pill;
    }
    pill.appendChild(document.createTextNode(said.word + " "));
    // The turn's age is what tells a long think from a stuck one, and it is a stamp rather than
    // text: the ticker rewrites it, so a minute passing costs no frame and the column keeps the
    // reader's place. The stamp is the clock and nothing else — the words belong to the group, so
    // the drawn age and the spoken one cannot drift into two grammars.
    pill.appendChild(board.stamp(said.at, undefined, true));
    pill.setAttribute("data-at-label", said.wording);
    board.speak(pill);
    return pill;
  }

  /** One mission: a lane bar, the id, the lane's word, one age — and, when it is parked, why. */
  function mission(card, laneWord) {
    var line = el("li", N.mission);
    line.setAttribute("data-lane", card.lane);
    // The lane is the word beside the number and nothing else: a 2px bar in its colour said the
    // same thing a second time, and inside a card the paper is what carries the lane.
    line.appendChild(el("span", N.missionRef, "#" + card.id));
    line.appendChild(el("span", N.missionLane, laneWord(card.lane)));
    // One age, and the card's own clock: when it last moved. The lane's birthday is the Board
    // tab's answer, and a second age on a three-word line is noise.
    line.appendChild(board.stamp(card.updatedAt, undefined, true));
    // A parked card says what it waits on: the lane word says the lane, and the park is somebody else's
    // decision — the one reason a lead has to know without opening the card. Nothing else earns the line:
    // an unsigned run, a note or a wait is the lane's own state, and this column is a scan.
    var parked = card.lane === "blocked" && card.waiting !== undefined ? card.waiting.why : undefined;
    if (parked !== undefined) line.appendChild(el("span", N.missionWhy, parked));
    line.title = "#" + card.id + " " + card.title + (parked === undefined ? "" : " \u2014 waiting on " + parked);
    return line;
  }

  /** The word a lane is printed as, from the snapshot's own table rather than a second copy. */
  function laneWord(view, key) {
    var lane = board.laneOf(view, key);
    return lane === undefined ? key : lane.label;
  }

  /** One agent's card. */
  function agentCard(agent, view, needs, clashes) {
    var card = el("li", "bf-row " + N.agent);
    card.setAttribute("data-state", agent.state);
    // The turn is a second fact, so it gets its own attribute: presence owns the card's paper, and a
    // rule keyed on a state of "working" could never match — the state carries presence, and the turn
    // is a boolean beside it (extensions/team/roster/tab.ts, believed only on a live session).
    if (agent.working) card.setAttribute("data-working", "1");
    if (agent.lead) card.setAttribute("data-lead", "1");
    // The team's word for the session, through the one resolver every surface names a session with —
    // and the address the frame carries (a build before #1060 has only that) when no slot backs it.
    var name = board.nameOf(view, agent);
    var mark = el("span", "bf-row__mark " + N.monogram, monogram(name));
    mark.setAttribute("aria-hidden", "true");
    card.appendChild(mark);
    var body = el("div", N.agentBody);
    card.appendChild(body);

    var head = el("div", N.agentHead);
    var title = el("span", N.agentName, name);
    // The address stays reachable without being the row's heading: it is what a peer sends to, and
    // the one spelling session send answers whatever the team calls the session.
    if (name !== agent.label) title.title = "Addressed as " + agent.label + " on the bus.";
    head.appendChild(title);
    // The state is the last fact on the name's line, at the row's edge: tags are labels a
    // reader scans once, and a state is the one word compared from row to row.
    head.appendChild(statePill(agent));
    body.appendChild(head);

    var chips = el("div", N.agentChips);
    // One fact: the row holding the seat is the lead, and the lease's id decides which row it is.
    if (agent.lead) chips.appendChild(chipNode({ label: "lead", tone: "accent" }));
    // Where the session is, when it is not here: a card that looks addressable otherwise, and a
    // lead reading "free" off a session whose process is on another machine.
    if (agent.machine !== undefined) {
      var machine = chipNode({ label: "on " + agent.machine });
      machine.title = "This session is on " + agent.machine + ", not on this machine.";
      chips.appendChild(machine);
    }
    // A live peer whose watch is off reads a handoff at its next turn instead of being woken.
    if (agent.state === "live" && agent.listening === false) {
      var silent = chipNode({ label: "not listening" });
      silent.title = "Mail waits for this session's next turn; it is not woken for it.";
      chips.appendChild(silent);
    }
    if (agent.mail > 0) {
      var mail = el("span", N.agentMail, plural(agent.mail, "mail"));
      // The unit, because this is a file count: it is what a session's status row prints, and it
      // is not the number the Waiting pane counts.
      mail.title = plural(agent.mail, "unread file") + " in its inbox";
      chips.appendChild(mail);
    }
    if (agent.refused !== undefined && agent.refused.length > 0) {
      // A second chip rather than a bigger number: this file is not mail its owner can open, so
      // the count above stays true and the row says the file exists. The title is the whole
      // sentence, because "unread" here would read as the mail beside it.
      var refused = el("span", N.agentMail, plural(agent.refused.length, "unreadable file"));
      refused.title = unreadableText(agent.refused);
      chips.appendChild(refused);
    }
    // How far behind the session is, in the word the terminal prints: the count is what the column
    // is scanned for, and the age — which the chip row has no width for — is the title.
    if (agent.overdue !== undefined && agent.overdue.count > 0) {
      var overdue = el("span", N.agentMail, agent.overdue.count + " overdue");
      overdue.title = plural(agent.overdue.count, "ask") + " past the bound \u00b7 oldest " + agent.overdue.age;
      chips.appendChild(overdue);
    }
    // The lead's own card says how much of the queue is its work, so the scan that starts
    // top-left lands on the reason to look right.
    if (agent.lead && needs > 0) chips.appendChild(chipNode({ label: needs + " needs you", tone: "accent" }));
    body.appendChild(chips);

    var missions = el("ul", N.missions);
    var live = agent.cards.live;
    // One lookup for the card's whole list: the lane table is the snapshot's, so the word a
    // mission prints is the one the Board tab's head prints.
    var word = function (key) { return laneWord(view, key); };
    if (live.length === 0) {
      var none = el("li", N.agentNone, "no mission");
      missions.appendChild(none);
    }
    for (var i = 0; i < live.length && i < MISSIONS; i++) missions.appendChild(mission(live[i], word));
    if (live.length > MISSIONS) {
      var rest = el("li", N.agentNone, "+" + (live.length - MISSIONS) + " more");
      rest.title = board.plural(live.length, "open card");
      missions.appendChild(rest);
    }
    body.appendChild(missions);
    // Two sessions in one directory is the collision nobody sees until a write is refused: the row says
    // it, from the two cards' own hints, and names the peers on the hover.
    var peers = [];
    for (var c = 0; c < live.length; c++) {
      var against = clashes[live[c].id];
      if (against === undefined) continue;
      for (var p = 0; p < against.length; p++) {
        if (peers.indexOf(against[p]) < 0) peers.push(against[p]);
      }
    }
    if (peers.length > 0) {
      var clash = chipNode({ label: "paths overlap", tone: "warn" });
      clash.title = "Another session here holds a card that names the same paths: #" + peers.join(", #");
      chips.appendChild(clash);
    }
    return card;
  }

  /**
   * The other machines, as one line under the roster.
   *
   * A machine is not a session: it has no presence, no missions and no name a peer is addressed by,
   * so a card shaped like a teammate's made the column answer "who is here" with two populations, and
   * a reader counted a host as a member. It keeps the one fact it has — it was here, and how long ago
   * — on a line after the last session, and only when no row already names it.
   */
  function machineLine(machines) {
    var line = el("li", "bf-row " + N.elsewhere);
    line.appendChild(document.createTextNode("elsewhere: "));
    for (var i = 0; i < machines.length; i++) {
      if (i > 0) line.appendChild(document.createTextNode(", "));
      line.appendChild(document.createTextNode(machines[i].name + " "));
      line.appendChild(board.stamp(machines[i].seen));
    }
    // The whole sentence on the hover, because the line clips: a reader owed "which machine" gets every
    // name here, and the count is what the fold of a column would otherwise hide.
    line.title =
      "Not on this machine, and no session row here names them: " +
      machines.map(function (machine) { return machine.name; }).join(", ");
    return line;
  }

  /**
   * A caption's count, in the one shape both the eye and a screen reader can read.
   *
   * The noun is the caller's, because the columns count different things: agents, cards, and
   * rows. Spoken, "AGENTS, 4" is a word and a number with nothing between them; "4 agents" is
   * the sentence the pill already draws as a 4.
   */
  /**
   * The mark a deck's head wears: one lane glyph, in the column's role.
   *
   * The Team tab draws two marks and no lines — this dot and the paper a card sits on — and the
   * dot is the board's lane dot, so a column and a lane are marked by the same thing.
   */
  board.headDot = function (head) {
    var dot = el("span", "bf-lane__dot", "\u25a0");
    dot.setAttribute("aria-hidden", "true");
    head.appendChild(dot);
  };

  /**
   * A column's caption: the mark, the name and the count.
   *
   * A caption is a count, not a share — but a filter narrows one column, and then the count alone
   * would hide what it hid. The optional total is the one case it carries: 0/6 on the head, and
   * "0 of 6 asks" for a reader who hears it. The queue's caption is the only caller today.
   */
  board.captionOf = function (text, count, noun, total) {
    var head = el("h2", "bf-section__cap");
    board.headDot(head);
    head.appendChild(document.createTextNode(text));
    var filtered = total !== undefined && total !== count;
    head.appendChild(el("span", "bf-section__count", filtered ? count + "/" + total : String(count)));
    head.setAttribute("aria-label", text + ", " + (filtered ? count + " of " + plural(total, noun) : plural(count, noun)));
    return head;
  };

  /**
   * The seat with nobody in it, drawn where the lead's row would be.
   *
   * The middle column is the seat's own queue, so a column that draws those moves and never says the
   * office is empty reads as nobody attending rather than nobody holding it — and a lapse is the
   * ordinary case: ten minutes after the last renew, or the moment a session stops. No control: a page
   * is a view, so the door is named in words a reader types.
   */
  function seatRow(view) {
    // Not an agent card: the column counts sessions, and an office is not one — while the classes inside
    // are the card's own, so a vacancy reads in the same shape and adds no second set of rules.
    var row = el("li", "bf-row " + N.seat);
    row.setAttribute("data-seat", "vacant");
    var mark = el("span", "bf-row__mark " + N.monogram, "\u2014");
    mark.setAttribute("aria-hidden", "true");
    row.appendChild(mark);
    var body = el("div", N.agentBody);
    row.appendChild(body);
    var head = el("div", N.agentHead);
    var title = el("span", N.agentName, "no one holds the seat");
    title.title = "The office is free; the queue below is its work.";
    head.appendChild(title);
    // The pill, in the shape a record that is not there wears: a hollow ring and a word, never a hue.
    var pill = el("span", N.agentState);
    pill.setAttribute("data-state", "absent");
    var dot = el("span", N.dot);
    dot.setAttribute("data-state", "absent");
    dot.setAttribute("aria-hidden", "true");
    pill.appendChild(dot);
    pill.appendChild(document.createTextNode("unheld "));
    if (view.seat.lapsedAt !== undefined) {
      pill.appendChild(board.stamp(view.seat.lapsedAt, undefined, true));
      pill.setAttribute("data-at-label", "unheld {age}");
      board.speak(pill);
    }
    head.appendChild(pill);
    body.appendChild(head);
    var missions = el("ul", N.missions);
    // The seat holds no card by rule, so its line is the door rather than an empty holding.
    missions.appendChild(el("li", N.agentNone, "type /lead take to hold it"));
    body.appendChild(missions);
    return row;
  }

  /**
   * The column, as a signature and a builder: the facts its cards print, and the drawing.
   *
   * The signature is what keeps a frame from repainting a card the reader is on: it lists the
   * facts the rows read and nothing that moves on its own — a heartbeat is not one, an age is not
   * one, and a turn's *start* is. A fact no cell draws is not one either: the landed count is on
   * the row and printed nowhere here, so signing it bought a rebuild without a pixel. The
   * filter is not one either: it narrows the cards, and this column is about who is here.
   */
  board.fleetColumn = function (view, decisions) {
    var joined = board.rosterOf(view);
    var agents = joined.agents;
    var machines = joined.machines;
    var needs = decisions.length;
    // The seat is a fact of the column and not only of a row: a lease lapsing moves no card and no
    // roster row, and the lead's chip is exactly what stops being drawn when it does.
    var seat = view.seat;
    var vacant = seat !== undefined && seat.holder === undefined;
    var seatSig = "seat:unknown";
    if (seat !== undefined) {
      seatSig = vacant ? "seat:free:" + (seat.lapsedAt === undefined ? "" : seat.lapsedAt) : "seat:" + seat.holder;
    }
    var sig = [joined.roster === null ? "no bus" : "bus", String(needs), seatSig];
    function row(agent) {
      var ids = [];
      for (var i = 0; i < agent.cards.live.length; i++) {
        ids.push(agent.cards.live[i].id + ":" + agent.cards.live[i].rev + ":" + agent.cards.live[i].updatedAt);
      }
      return [
        agent.label, agent.name, agent.state, agent.turnAt ?? (agent.working ? 1 : 0), agent.lead ? 1 : 0,
        agent.mail, agent.listening, agent.overdue === undefined ? "" : agent.overdue.count + ":" + agent.overdue.age,
        ids.join("+")
      ].join(",");
    }
    for (var i = 0; i < agents.length; i++) sig.push(row(agents[i]));
    // A machine's row moves on its name and its state, never on its age: the age is drawn by the
    // ticker, and a signature that carried it would repaint the column every second.
    for (var m = 0; m < machines.length; m++) sig.push("@" + machines[m].name + ":" + machines[m].state);

    return {
      sig: sig.join("|"),
      count: agents.length,
      build: function (slot) {
        // The section head is the dialog's own, not the page's lane caption: the roster sheet is a dialog on
        // raised paper, so the lane's sticky canvas band and 2px role rule belong to the page behind it.
        var head = el("h3", N.dialogHeading);
        head.appendChild(document.createTextNode("agents"));
        head.appendChild(el("span", N.dialogCount, " \u00b7 " + agents.length));
        head.setAttribute("aria-label", "agents, " + plural(agents.length, "agent"));
        slot.appendChild(head);
        if (agents.length === 0) {
          slot.appendChild(el("p", N.teamEmpty, joined.roster === null ? "session-bus is not loaded here" : "nobody is here yet"));
          return;
        }
        var list = el("ul", N.agents);
        // The vacancy takes the lead's pinned place: the eye starts top-left, and that is where the
        // office a reader is looking for would have been.
        if (vacant) list.appendChild(seatRow(view));
        // The clash rule reads the roster for itself: a mark is between sessions that are here now, and
        // the page states that once rather than once per surface (vocabulary.ts's pathPairs).
        var clashes = board.pathClashes(view);
        for (var k = 0; k < agents.length; k++) list.appendChild(agentCard(agents[k], view, needs, clashes));
        // One team: a session is a member and a machine is where it is. A machine whose session has a
        // row is already named by that row's chip, so only a machine nobody here stands on earns a
        // line of its own — the one fact its sessions' rows cannot carry.
        var stood = {};
        for (var r = 0; r < agents.length; r++) {
          if (agents[r].machine !== undefined) stood[agents[r].machine] = true;
        }
        var silent = [];
        for (var m2 = 0; m2 < machines.length; m2++) {
          if (stood[machines[m2].name] !== true) silent.push(machines[m2]);
        }
        if (silent.length > 0) list.appendChild(machineLine(silent));
        slot.appendChild(list);
      }
    };
  };
})();`;
