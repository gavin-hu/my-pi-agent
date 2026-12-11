/**
 * The Activity column: what nobody has read, then what the cards say happened.
 *
 * Two panes, because they answer two different questions. **Waiting** is a debt ledger — what one
 * side still owes another, oldest first — and it is the only pane on this page whose fact lives
 * outside the board. **Recent** is history, derived from the cards' own records
 * (`lib/record/workflow/activity.ts`), and it is what says a board is moving when nobody is writing to
 * it.
 *
 * Three rules the panes keep:
 *
 * - **A waiting row carries its recipient's state.** A handoff to a session that is gone looks
 *   exactly like one to a live peer otherwise, and picking the first up is the lead's work.
 * - **A broadcast is one row.** The bus writes one file per recipient sharing one message id;
 *   the row names them once, `all (3)`, and keeps every name and state in its tooltip.
 * - **Mail nobody holds is a line, not a row.** A copy sitting in an inbox no session record names
 *   is no one's to answer: it waits for a session that may never resume that id, and the bus's own
 *   `Unheld` scope ends it. The pane draws none of it and says the count instead, because rows a
 *   reader cannot act on are how the real debts get missed — they spend the pane's six slots too.
 *
 * Neither pane writes: the bus owns the inbox, and a page that marked mail read would eat the
 * queue it was describing.
 */

export function feedJs(rules: { labels: string }): string {
	return feedTemplate.replace("__ACTIVITY_LABEL__", rules.labels);
}

const feedTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var el = board.el;
  var chipNode = board.chipNode;
  var ago = board.ago;
  var plural = board.plural;
  var paneHead = board.paneHead;
  var unreadableText = board.unreadableText;

  var ACTIVITY_LABEL = __ACTIVITY_LABEL__;

  /** The kind tables lived here: a glyph per kind was decoration, and the cards no longer draw one. */

  /** The state a dot wears, worst first: the one a reader must act on leads a group. */
  var STATE_RANK = { gone: 0, quiet: 1, absent: 2, unknown: 3, live: 4 };

  /**
   * What a row owes, in the words the line prints where the kind used to sit.
   *
   * The clause is the row's question, and the kind is only why: a reader scans the column for the
   * thing they must do, not for a label's shape.
   */
  var DEBT_WORD = { answer: "owes an answer", start: "owes a start", nobody: "nobody to read" };

  /** A state dot, with the word it stands for on the hover: a colour alone says nothing. */
  function dot(state) {
    var node = el("span", N.dot);
    node.setAttribute("data-state", state === undefined ? "unknown" : state);
    node.setAttribute("aria-hidden", "true");
    node.title = state === undefined ? "the bus says nothing" : state;
    return node;
  }

  /** The worst state among a message's recipients, which is the one worth a dot. */
  function worstOf(to) {
    var worst = undefined;
    for (var i = 0; i < to.length; i++) {
      var state = to[i].state === undefined ? "unknown" : to[i].state;
      if (worst === undefined || STATE_RANK[state] < STATE_RANK[worst]) worst = state;
    }
    return worst;
  }

  /**
   * Who a message waits for: one name, or all (3) with every name on the hover.
   *
   * The name is the team's word and the address rides beside it on the hover, because the inbox holds
   * the address a peer sends to and the row is read by the name a person knows.
   */
  function recipients(to) {
    var node = el("span", N.mailTo);
    node.appendChild(dot(worstOf(to)));
    if (to.length === 1) {
      var named = board.nameOf(board.view, to[0]);
      node.appendChild(document.createTextNode(named));
      if (named !== to[0].label) node.title = "Addressed to " + board.addressed(board.view, to[0]) + ".";
      return node;
    }
    node.appendChild(document.createTextNode("all (" + to.length + ")"));
    var names = [];
    for (var i = 0; i < to.length; i++) {
      names.push(board.addressed(board.view, to[i]) + " (" + (to[i].state === undefined ? "no bus" : to[i].state) + ")");
    }
    node.title = names.join(", ");
    return node;
  }

  /** One message whose debt the pane draws. */
  function mailRow(message) {
    var row = el("li", "bf-row " + N.mail);
    // A mail row is its own sheet, so it takes the design page's brand rule the way a plan card does:
    // one attribute on the card that asked for it, and the lane's notes keep their paper alone.
    row.setAttribute("data-rule", "brand");
    // The id is how a case finds the row, and how the pane re-opens the one a reader pressed: the
    // open id lives on the board, not in a class a frame would rebuild away.
    row.setAttribute("data-mail", message.id);
    var open = board.openMail === message.id;
    var body = el("div", N.mailBody);
    row.appendChild(body);
    var line = el("div", "bf-row__meta");
    line.appendChild(el("span", N.mailFrom, board.nameOf(board.view, { label: message.fromLabel })));
    var arrow = el("span", N.mailArrow, "\u2192");
    arrow.setAttribute("aria-hidden", "true");
    line.appendChild(arrow);
    line.appendChild(recipients(message.to));
    // The debt, where the kind chip sat: one question per row, and the kind only adds the why.
    line.appendChild(chipNode({ label: DEBT_WORD[message.owed] || message.owed, tone: "muted" }));
    line.appendChild(board.stamp(message.at, undefined, true));
    body.appendChild(line);
    // The text is the reason to open it, and it never fits a row: on the hover, whole — with both words
    // for every session it names, because this is the one line that has room for the address.
    row.title =
      board.addressed(board.view, { label: message.fromLabel }) +
      " \u2192 " +
      message.to.map(function (each) { return board.addressed(board.view, each); }).join(", ") +
      ": " +
      message.text;
    // A row that opens is a row a reader can press: the frame already carries the body whole, so the
    // expansion is what the row clipped, drawn where the reader is rather than in a dialog. The board
    // holds which one, so a frame that rebuilds the pane re-opens the same row.
    row.setAttribute("role", "button");
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) {
      var whole = el("p", N.mailOpen);
      whole.appendChild(document.createTextNode(message.text));
      body.appendChild(whole);
      var said = document.createElement("p");
      said.className = N.mailOpen;
      var facts = [message.kind];
      if (message.about !== undefined) facts.push("about #" + message.about);
      if (message.replyTo !== undefined) facts.push("re: " + message.replyTo);
      said.appendChild(document.createTextNode(facts.join(" \u00b7 ")));
      body.appendChild(said);
    }
    /** One press opens the row, the next folds it. Named for the mail so it cannot collide with the
     * lane's own toggle, which the bundle already carries. */
    function toggleMail(event) {
      if (event !== undefined && event.type === "keydown") {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
      }
      board.openMail = open ? undefined : message.id;
      board.renderTeam(board.view);
    }
    row.addEventListener("click", toggleMail);
    row.addEventListener("keydown", toggleMail);
    return row;
  }

  /** What an event did, in the table's own words, with the lane the move went to. */
  function eventWhat(event) {
    var label = ACTIVITY_LABEL[event.kind] || event.kind;
    if (event.lane === undefined) return label;
    var lane = board.laneOf(board.view, event.lane);
    return label.replace("{lane}", lane === undefined ? event.lane : lane.label.toLowerCase());
  }

  /** One thing that happened: the lane it happened in, the card, and what it was. */
  function eventRow(event) {
    var row = el("li", "bf-row " + N.event);
    var body = el("div", N.mailBody);
    row.appendChild(body);
    var line = el("div", "bf-row__meta");
    if (event.lane !== undefined) {
      var laneDot = dot("live");
      laneDot.setAttribute("data-lane", event.lane);
      laneDot.removeAttribute("data-state");
      line.appendChild(laneDot);
    }
    line.appendChild(el("span", N.eventRef, "#" + event.card));
    line.appendChild(el("span", N.eventWhat, eventWhat(event)));
    line.appendChild(board.stamp(event.at, undefined, true));
    body.appendChild(line);
    row.title = "#" + event.card + " " + event.title;
    return row;
  }

  /** What the queue says about the mail it drew none of: where it sits, and the door that ends it. */
  function unheldText(count) {
    return plural(count, "message") + " in " + (count === 1 ? "an inbox" : "inboxes") + " nobody holds \u2014 /mails \u00b7 Unheld ends " + (count === 1 ? "it" : "them");
  }

  /**
   * The two panes, as separate signatures and builders.
   *
   * Separately, because they move on different clocks: a message landing must not rebuild the
   * history behind it, and a card's move must not repaint a queue somebody is reading. Neither
   * reads the filter: it narrows the cards, and a queue of mail is not one.
   */
  board.feedPanes = function (view) {
    // The queue arrives with the count its cap left out, so a repository with twenty unread
    // messages does not read like a quiet one.
    var queue = view.waiting === undefined ? { messages: [], dropped: 0, unheld: 0 } : view.waiting;
    var waiting = queue.messages;
    // A frame from a build that did not count it says nothing about mail nobody holds, so the pane
    // draws no line for it rather than claiming a zero.
    var unheld = queue.unheld === undefined ? 0 : queue.unheld;
    var recent = view.activity === undefined ? { events: [], dropped: 0 } : view.activity;
    var events = recent.events;

    var mailSig = [];
    // The open row is part of what the pane draws, so the signature carries it: a press re-draws the
    // pane, and a frame that changes nothing else leaves the reader's open message as it was.
    mailSig.push("open:" + (board.openMail === undefined ? "-" : board.openMail));
    for (var m = 0; m < waiting.length; m++) {
      var names = [];
      for (var t = 0; t < waiting[m].to.length; t++) names.push(waiting[m].to[t].label + ":" + waiting[m].to[t].state);
      mailSig.push(waiting[m].id + ":" + waiting[m].owed + ":" + waiting[m].at + ":" + names.join("+"));
    }
    var eventSig = [String(recent.dropped)];
    for (var e = 0; e < events.length; e++) {
      eventSig.push(events[e].kind + ":" + events[e].card + ":" + events[e].at + ":" + (events[e].lane || ""));
    }

    return {
      waiting: {
        sig: mailSig.join("|"),
        count: waiting.length,
        total: waiting.length,
        unheld: unheld,
        build: function (slot) {
          // The pane says how deep the queue is, the way RECENT says how much history it left
          // out: a cap that dropped rows must not read like a quiet board.
          if (waiting.length > 0) slot.setAttribute("data-tone", "accent");
          else slot.removeAttribute("data-tone");
          // The head carries the rule as well as the number: a row is one send, so the count is not
          // the sum a reader takes across the cards.
          var tone = waiting.length > 0 ? "accent" : undefined;
          var head = paneHead("Waiting", waiting.length, waiting.length + queue.dropped, tone);
          head.title = "One row per send: a broadcast names every inbox it reached, and each Agents card counts the news.";
          slot.appendChild(head);
          // A file this build cannot parse is not a row and not a number: it is a note under the
          // queue, drawn first so an inbox whose only file is that one does not read as quiet.
          var refused = queue.refused === undefined ? [] : queue.refused;
          if (refused.length > 0) slot.appendChild(el("p", N.teamEmpty, unreadableText(refused)));
          if (waiting.length === 0) {
            slot.appendChild(el("p", N.teamEmpty, "nothing is owed"));
          } else {
            var list = el("ul", N.waiting);
            for (var i = 0; i < waiting.length; i++) list.appendChild(mailRow(waiting[i]));
            slot.appendChild(list);
          }
          // Under the queue rather than above it: the debts are the pane's subject, and this is the
          // footnote a reader meets after them — still drawn when nothing is owed, because the mail it
          // names is the only thing on the pane that is not quiet.
          if (unheld > 0) slot.appendChild(el("p", N.teamEmpty, unheldText(unheld)));
        }
      },
      recent: {
        sig: eventSig.join("|"),
        count: events.length,
        total: recent.events.length,
        build: function (slot) {
          // The count is what the rail has room for against what the board holds, so a busy
          // board does not read like a quiet one.
          slot.appendChild(paneHead("Recent", events.length, events.length + recent.dropped));
          if (events.length === 0) {
            slot.appendChild(el("p", N.teamEmpty, "nothing has happened yet"));
            return;
          }
          var list = el("ul", N.recent);
          for (var i = 0; i < events.length; i++) list.appendChild(eventRow(events[i]));
          slot.appendChild(list);
        }
      }
    };
  };

})();`;
