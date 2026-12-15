/**
 * The frame's shared vocabulary: the IIFE's own head, and every helper the other chunks call.
 *
 * The board namespace, the two periods a frame runs on, the fold thresholds, the runtime splice
 * and the two publications that follow it, the decision and reason tone tables, and then the
 * helpers themselves — a card's kind label, its age, the ids that changed between frames, the
 * cards a reader can see, the cards whose hints collide, and a pane's head.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, not a module of its own: `renderSource`
 * joins it with `chrome.ts`, `lanes.ts` and `frame.ts` inside one IIFE and in that order, so
 * every `var` here is the page's own and no name reaches `window` that the page does not publish
 * on `board`. Its boundary is the blank line before the chrome, and nothing else.
 */
export const VOCABULARY_JS = String.raw`  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /**
   * The page holds no lane table: a lane's words, colour, limit, and count arrive with it
   * from the snapshot, so a head, a picker button, and the transcript cannot name one lane
   * two ways — the words are decided once, in lib/record/workflow/tone.ts.
   */
  /** How many placeholder trays the skeleton paints: the lane table's own length, spliced in. */
  var LANE_COUNT = __LANE_COUNT__;
  /**
   * How many rows a list may show before it starts folded, by list — one table, because two
   * lists are the same pile and a second threshold is a second answer to "how much is history".
   *
   * A board of 26 cards is 19 of them finished, and an open Done lane is four times the
   * height of the three that carry work: three or four is work a reader still checks, past
   * six it is history, and the count says how much. The roster has the same problem for the
   * same reason — a label that ever claimed a card stays an owner for good, so a long
   * history is a wall of no-record rows — and three is where it stops being a team.
   *
   * A working lane has its own number and a bigger one: twenty-four cards at 140-190px each
   * is a 4,000px wall that pushes every lane beside it out of sight, and a reader who wants
   * it open is one press away from it either way. The count stays in the head, which is the
   * fact a fold like this is owed.
   *
   * The queue's bands carry a smaller number and a different shape: a band is not a column and
   * cannot fold away whole, because the asks under it are what the pane is for — it shows five
   * and counts the rest behind one control. Five rows of a queue is a lead's afternoon; sixty
   * is a wall between the reader and the three swimlanes the column exists to preview.
   */
  var FOLD_AT = { done: 6, lane: 24, queue: 5 };

  var CHANGE_MS = __CHANGE_MS__;

  /** How long a claimed card may go without a write before its lane calls it stranded: lib's own bound. */
  var UNTOUCHED_MS = __UNTOUCHED_MS__;

  /** The same table, for the fragments painted after this one: a lane folds on its own count. */
  board.foldAt = FOLD_AT;

__RUNTIME__

  /** The live chip's state table, for the stream's fragment: one body, written in the kit. */
  board.paintLiveState = paintLiveState;

  /** The bound live badge, owning paint, the stale reveal and the reload click for this page. */
  board.liveBind = liveBind;

  /** The stream client, for the same fragment: one state machine, and this page's words. */
  board.liveStream = liveStream;

  /**
   * The queue's order, its colours, and the tone a reason line wears — spliced in from
   * lib/record/workflow/tone.ts, which the terminal reads through extensions/board/tone.ts. One
   * table, so a row cannot be the second-strongest reason and the quietest colour.
   */
  var DECISION_RANK = __DECISION_RANK__;
  var DECISION_TONE = __DECISION_TONES__;
  var REASON_TONE = __REASON_TONES__;

  /** Where a kind sits in the queue: the order the table states, not a copy. */
  function decisionRank(kind) {
    return DECISION_RANK.indexOf(kind);
  }

  /**
   * A label is a name a session asks for -- a peer may join as "constructor" -- and a plain
   * object inherits constructor, toString, __proto__ and the rest, so a label that spells one
   * read as a hit that was never written. A null prototype has no members to fall back on.
   * Here, for both fragments that key by a label: the queue's gone-set and the roster's rows.
   */
  function labelMap() { return Object.create(null); }

  /** The colour a decision row is drawn in — its edge and its reason line. */
  function decisionTone(kind) {
    return DECISION_TONE[kind] || "dim";
  }

  /** The colour a card's reason line is drawn in, by the kind the rule reported. */
  function reasonTone(kind) {
    return REASON_TONE[kind] || "muted";
  }


  /**
   * One button that calls back, so nothing on the page is a click handler in markup.
   *
   * The class comes from the caller: a card's title and a lane's head are buttons drawn
   * by the page's own rule, not by the kit's chip-with-border look — and a card draws no
   * action button at all, since claiming, moving, and editing are the tools' work.
   */
  function actionButton(className, label, onClick) {
    var node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }

  /**
   * The kind a card is, and — inside the same label — whether it breaks an existing user.
   *
   * One label rather than two facts: feature · breaking says something about the kind, and a
   * second word of the same weight read as another kind of card. It is drawn here because the
   * face, the record, and the lead's queue all wear it, and three fragments building one label
   * is three ways for it to drift.
   */
  function kindLabel(card) {
    if (card.type === undefined && card.breaking !== true) return undefined;
    var label = el("span", "bf-row__kind", card.type === undefined ? "" : card.type);
    if (card.breaking === true) {
      if (card.type !== undefined) label.appendChild(document.createTextNode(" \u00b7 "));
      label.appendChild(el("span", "bf-row__breaking", "breaking"));
    }
    return label;
  }

  /**
   * "12m", "3h", "2d" — an age, compact enough for a meta line.
   *
   * The transcript prints the same rule for the same fact, so the body is spliced in from
   * lib/format.ts rather than written twice; its words cross the same way.
   */
  var ageText = __AGE__;
  var ageWords = __AGE_WORDS__;
  function ago(at) { return ageText(Date.now(), at); }

  /** Bytes, the way the footer says them. */
  function size(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " kB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  /** Every card the snapshot carries, in lane order. */
  function allCards(view) {
    var all = [];
    for (var i = 0; i < view.lanes.length; i++) all = all.concat(view.lanes[i].cards);
    return all;
  }

  /** One card by id, or undefined when the last frame no longer has it. */
  function findCard(view, id) {
    var all = allCards(view);
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return undefined;
  }

  /**
   * The ids whose card moved since the frame before: a revision that climbed, or an arrival.
   * A first frame marks nothing — the whole board is new to whoever just opened it — and a
   * card that left is not marked, because it is not drawn.
   */
  function changedIds(previous, view) {
    var changed = {};
    if (!previous) return changed;
    var before = {};
    var prior = allCards(previous);
    for (var i = 0; i < prior.length; i++) before[prior[i].id] = prior[i].rev;
    var now = allCards(view);
    for (var j = 0; j < now.length; j++) {
      if (before[now[j].id] !== now[j].rev) changed[now[j].id] = true;
    }
    return changed;
  }

  /**
   * Clear the mark a frame put on the cards that moved, after one breath. A frame replaces the
   * mark before it, so a card stays marked only while its move is the latest news; this is the
   * other end — the board goes quiet, and no further frame comes to take the mark away.
   */
  function armChanged() {
    if (board.changedTimer !== undefined) clearTimeout(board.changedTimer);
    board.changedTimer = setTimeout(function () {
      board.changedTimer = undefined;
      board.changed = {};
      board.markCards();
    }, CHANGE_MS);
  }

  /**
   * The cards as the page draws them: a board face, a queue row, or a mission card.
   *
   * All three open their card, so all three are what j/k walks and what the dialog's position
   * counts. A folded lane keeps its cards in the document, and so does a panel the other tab
   * hides: the box is the only honest test of whether a reader can see one.
   */
  function drawnCards() {
    // Cards only: an ask row is a line about a card, not a card, so counting it made one card two stops.
    var nodes = document.querySelectorAll(".board-row");
    var seen = [];
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].hidden) continue;
      if (!nodes[i].getClientRects || nodes[i].getClientRects().length === 0) continue;
      seen.push(nodes[i]);
    }
    return seen;
  }

  /**
   * A pane's head: its name and how much it holds, in the shape a column counts itself in.
   *
   * Shared by the activity panes and the decisions strip, because the tab has one way of
   * saying a number: the pill is count/total when a cap left something out, and the spoken
   * label spells that ratio out rather than reading a slash aloud.
   */
  /**
   * The sessions on the frame's roster that are here now, by label and by id.
   *
   * One reading of liveness for every surface that marks a collision, because the alternative is two
   * answers to "who else is working here": live while the heartbeat holds, and nothing at all for a
   * board with no bus -- which is a page that cannot say who is around, so it marks nothing.
   *
   * A card's owner is named by the label its write knew and by the id the bus knows, and the pair is
   * tested both ways: a session renamed since keeps its cards marked, and a label two sessions have
   * taken marks the one the id names.
   */
  function liveKeys(view) {
    var live = {};
    var teammates = view.teammates;
    if (teammates === undefined) return live;
    for (var i = 0; i < teammates.length; i++) {
      if (teammates[i].state !== "live") continue;
      live[teammates[i].label] = true;
      if (teammates[i].id !== undefined) live[teammates[i].id] = true;
    }
    return live;
  }

  /**
   * The pairs of held cards whose path hints nest, with the hints that do it.
   *
   * Hints are prefixes, so two cards collide when one names a path the other nests inside -- the
   * board's own matching, never string equality, because lib/surface and lib/surface/web are the same
   * directory in the end. Three things are not a collision: a card nobody holds (that is work to pick
   * up), a card naming no hints, and two cards of *one* session -- the bus grants one session a path
   * twice, so a mark there would refuse nothing and mean nothing.
   *
   * One walker for both surfaces. The Team tab marks the row and the Board tab marks the hint, and a
   * rule stated twice is a rule that answers twice.
   */
  function pathPairs(view) {
    var all = allCards(view);
    var live = liveKeys(view);
    var pairs = [];
    function held(card) {
      if (card.owner === undefined) return false;
      return live[card.owner.label] === true || (card.owner.id !== undefined && live[card.owner.id] === true);
    }
    /** One session, by the id both cards carry where they carry one and by the name where they do not. */
    function sameOwner(one, other) {
      if (one.owner.id !== undefined && other.owner.id !== undefined) return one.owner.id === other.owner.id;
      return one.owner.label === other.owner.label;
    }
    function nests(one, other) {
      return one === other || one.indexOf(other + "/") === 0 || other.indexOf(one + "/") === 0;
    }
    /** The colliding hint pairs, one entry per hint against hint: a card may hit another twice. */
    function shared(one, other) {
      var hits = [];
      for (var i = 0; i < one.paths.length; i++) {
        for (var j = 0; j < other.paths.length; j++) {
          if (nests(one.paths[i], other.paths[j])) hits.push([one.paths[i], other.paths[j]]);
        }
      }
      return hits;
    }
    for (var i = 0; i < all.length; i++) {
      if (!held(all[i]) || all[i].paths.length === 0) continue;
      for (var j = i + 1; j < all.length; j++) {
        if (!held(all[j]) || all[j].paths.length === 0) continue;
        if (sameOwner(all[i], all[j])) continue;
        var hits = shared(all[i], all[j]);
        if (hits.length > 0) pairs.push({ one: all[i], other: all[j], hints: hits });
      }
    }
    return pairs;
  }

  /** The cards whose path hints overlap another held card's, by id: the one chip a Team-tab row wears. */
  function pathClashes(view) {
    var pairs = pathPairs(view);
    var clash = {};
    function notePair(card, peer) {
      var peers = clash[card] === undefined ? [] : clash[card];
      if (peers.indexOf(peer) < 0) clash[card] = peers.concat(peer);
    }
    for (var i = 0; i < pairs.length; i++) {
      notePair(pairs[i].one.id, pairs[i].other.id);
      notePair(pairs[i].other.id, pairs[i].one.id);
    }
    return clash;
  }
  board.pathClashes = pathClashes;

  /**
   * Which of a card's hints another live session's card names too, by card id and then by hint.
   *
   * The Board tab marks the hint rather than the card, because a card names five paths and one of them
   * colliding is the fact a reader acts on. Liveness is the roster's, and only the roster's: a claim
   * file would outlive the card that earned it (this directory's claim-files.ts), so a page drawing
   * one would name a holder for a path its card no longer names -- the gate's own sentence, kept where
   * it decides something. This mark is dropped by the frame that reports the peer quiet.
   */
  function hintPeers(view) {
    var pairs = pathPairs(view);
    var peers = {};
    function note(card, hint, peer) {
      var byHint = peers[card] === undefined ? {} : peers[card];
      var named = byHint[hint] === undefined ? [] : byHint[hint];
      if (named.indexOf(peer) >= 0) return;
      byHint[hint] = named.concat(peer);
      peers[card] = byHint;
    }
    for (var i = 0; i < pairs.length; i++) {
      for (var j = 0; j < pairs[i].hints.length; j++) {
        note(pairs[i].one.id, pairs[i].hints[j][0], pairs[i].other.id);
        note(pairs[i].other.id, pairs[i].hints[j][1], pairs[i].one.id);
      }
    }
    return peers;
  }
  board.hintPeers = hintPeers;

  function paneHead(text, count, total, tone) {
    var head = el("h3", "bf-section__cap");
    board.headDot(head);
    head.appendChild(document.createTextNode(text));
    var filtered = total !== undefined && total !== count;
    var pill = el("span", "bf-section__count", filtered ? count + "/" + total : String(count));
    // A count that is asking for something wears the accent; a count that is merely true does not.
    if (tone !== undefined) pill.setAttribute("data-tone", tone);
    head.appendChild(pill);
    head.setAttribute("aria-label", text + ", " + (filtered ? count + " of " + total : plural(count, "row")));
    return head;
  }`;
