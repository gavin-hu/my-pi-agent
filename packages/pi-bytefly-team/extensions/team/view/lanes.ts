/**
 * The lanes and the narrow rail: a column's head, its count, its cards and its fold.
 *
 * The three splice bindings a lane reads sit at the top — `rank` (`__MATCH_RANK__`), `reasonFor`
 * (`__REASON__`) and `heldSentence` (`__HELD__`) — because a lane asks one of them per card and
 * they are the rules `lib/` owns. Then the lane's own vocabulary: its count and the same count
 * spoken, the section it is built as, the frame that draws it card by card, the picker the narrow
 * layout shows instead of five columns, and the focus a fold puts back where the reader had it.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, joined after the chrome and before the
 * frame, inside the same IIFE.
 */
export const LANES_JS = String.raw`  /** What a query names, and how strongly: the module's one rank, which each lane reads as its filter. */
  var rank = __MATCH_RANK__;
  /** The spot-check rule reasonFor asks below, and the bodies it calls: lib/record/workflow/lead.ts's own. */
  __SPEAKS__

  /** Why a card sits where it does: one body, spliced in from lib/record/workflow/reason.ts. */
  var reasonFor = __REASON__;

  /** What is wrong with a lane: one body, spliced in from view/debt.ts. */
  var laneDebt = __LANE_DEBT__;

  /** What a blocked card waits on: the round's own words, which reasonFor above asks for one park. */
  var heldSentence = __HELD__;

  /** One lane from the snapshot, by its name; absent when the snapshot no longer has it. */
  function laneOf(view, key) {
    for (var i = 0; i < view.lanes.length; i++) if (view.lanes[i].key === key) return view.lanes[i];
    return undefined;
  }

  /**
   * The reason kinds that owe somebody a pen: a contract to approve, a run to present, a sign to give.
   *
   * One table, because the head's count and the row's sentence read the same rule: a kind added to the
   * reason body that asks a hand for something belongs here, and one that only states a fact does not.
   */
  var SIGN_KINDS = { approval: true, requested: true, review: true };

  /** A lane head's count: n/limit while the lane is pulled, and n otherwise. */
  function headCount(lane) {
    return lane.limit === undefined ? String(lane.count) : lane.count + "/" + lane.limit;
  }

  /**
   * The same count, in words a screen reader can read.
   *
   * The pill prints "1/3" because an eye takes the slash in at a glance; spoken, it is
   * punctuation between two numbers. The heading therefore names itself from the same
   * facts -- "Plan, 1 of 3" -- and the pill keeps the shape.
   */
  function headLabel(lane, shown, owed, spoken) {
    var signs = owed === undefined || owed === 0 ? "" : ", " + owed + " waiting on a signature";
    var more = spoken === undefined || spoken === "" ? "" : ", " + spoken;
    if (shown !== undefined) return lane.label + ", " + shown + " of " + lane.cards.length + more + signs;
    if (lane.limit !== undefined) return lane.label + ", " + lane.count + " of " + lane.limit + more + signs;
    return lane.label + ", " + plural(lane.count, "card") + more + signs;
  }

  /** The lane section for one lane, created once and then reused. */
  function laneNode(lane) {
    var section = document.querySelector('.board-lane[data-lane="' + lane.key + '"]');
    if (section) return section;
    section = el("section", "bf-lane " + N.lane);
    section.setAttribute("data-lane", lane.key);
    var head = el("h2", "bf-lane__head");
    var toggle = actionButton(N.laneToggle, lane.label, function () {
      board.toggleFold(lane.key);
    });
    toggle.setAttribute("data-fold", lane.key);
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-controls", "lane-" + lane.key);
    toggle.id = "lane-head-" + lane.key;
    board.headDot(head);
    head.appendChild(toggle);
    head.appendChild(el("span", "bf-lane__count"));
    // The pens a pulled lane is waiting on, beside its count: a lane can be half full and hold
    // nothing but signatures, and the pill alone cannot say that.
    head.appendChild(el("span", N.laneSigns));
    // The pool's shape, and what a sweep can take: facts about this lane's own cards from the groups
    // the frame computes, printed only where they have something to say.
    head.appendChild(el("span", N.laneSplit));
    head.appendChild(el("span", N.laneSweep));
    section.appendChild(head);
    var list = el("ol", N.laneList);
    list.id = "lane-" + lane.key;
    section.appendChild(list);
    section.appendChild(el("p", "bf-lane__empty", lane.empty));
    // The foot: one line under the cards, filled by the frame and empty on a healthy lane.
    var foot = el("p", N.laneFoot, "");
    foot.hidden = true;
    section.appendChild(foot);
    return section;
  }

  /** Draw the lanes: each column decides for itself which of its faces moved. */
  function renderLanes(view) {
    var lanes = document.getElementById("board-lanes");
    if (!lanes) return;
    if (lanes.getAttribute("data-skeleton") === "1") {
      // The placeholders have done their job; the real lanes replace them whole.
      lanes.textContent = "";
      lanes.removeAttribute("data-skeleton");
    }
    var query = board.query || "";
    var shownTotal = 0;
    for (var i = 0; i < view.lanes.length; i++) {
      var lane = view.lanes[i];
      var section = laneNode(lane);
      if (section.parentNode !== lanes) lanes.appendChild(section);
      // A lane past its threshold starts folded, once: the default is what the page opens
      // with, and toggleFold writes a boolean from then on, so a reader who unfolds a lane
      // keeps it unfolded through every frame a peer's write causes. Finished work folds
      // sooner than work in flight — one is history, the other is a wall of the same lane.
      var foldAt = lane.key === "done" ? FOLD_AT.done : FOLD_AT.lane;
      if (lane.cards.length >= foldAt) {
        board.collapsed = board.collapsed || {};
        if (board.collapsed[lane.key] === undefined) board.collapsed[lane.key] = true;
      }
      // A lane holding nothing is a rail: its dot, its word, and its count, in the width
      // the fact deserves. The filter never does this — filtering is a view of the cards,
      // not a statement that the lane has none.
      section.setAttribute("data-empty", lane.cards.length === 0 ? "true" : "false");
      // The lane's share of the row follows the work it holds: the sheet turns this number
      // into a flex-grow, so two cards earn more width than one and a title is not wrapped
      // for want of a column the lane is not using. A count, never text.
      section.style.setProperty("--lane-count", String(lane.cards.length));
      var shown = lane.cards.filter(function (card) { return rank(card, query) !== undefined; });
      shownTotal += shown.length;
      // The list is drawn from the frame, not rebuilt: a card whose own key moved is the only node
      // replaced, so a neighbour's write cannot take the reader's selection, hover or focus (see
      // board.drawFaces). The lane's head, count, rail and fold are painted below, every frame.
      var list = section.querySelector('.' + N.laneList);
      if (list) board.drawFaces(list, shown);
      var count = section.querySelector(".bf-lane__count");
      var head = section.querySelector(".bf-lane__head");
      if (count) {
        var filtered = query !== "" && shown.length !== lane.cards.length;
        count.textContent = filtered ? shown.length + "/" + lane.cards.length : headCount(lane);
        // A lane at its cap says so in the pill's own colour: the number was the only place the limit
        // showed, and three planned cards of three read exactly like one of three.
        if (lane.limit !== undefined && lane.count >= lane.limit) count.setAttribute("data-tone", "warn");
        else count.removeAttribute("data-tone");
        // The pens owed, from the one rule a card's sentence comes from: a contract to approve, a
        // presented run, a spot-check. A lane owing nothing keeps its pill alone rather than "0 to sign".
        // Every lane counts them: a capless lane was silent about a pen, which is the one fact a
        // reader must see before anything else.
        var owed = 0;
        for (var k = 0; k < lane.cards.length; k++) {
          var owing = reasonFor(lane.cards[k], ago);
          if (owing !== undefined && SIGN_KINDS[owing.kind] === true) owed++;
        }
        var signs = section.querySelector("." + N.laneSigns);
        if (signs) {
          signs.textContent = owed === 0 ? "" : "\u00b7 " + owed + " to sign";
          signs.hidden = owed === 0;
        }
        // What the pool is made of, and what a sweep can take: two groups the frame computes and no
        // lane could show. Scoped to their own lane — a sweep count over Execute would be a lie —
        // and silent at zero, like every other clause on this head.
        var roundOf = view.round || {};
        var split = section.querySelector("." + N.laneSplit);
        var splitSaid = "";
        if (split) {
          var ready = lane.key === "backlog" ? (roundOf.ready || []).length : 0;
          var shelved = lane.key === "backlog" ? (roundOf.shelved || []).length : 0;
          var parts = [];
          if (ready > 0) parts.push(ready + " ready");
          if (shelved > 0) parts.push(shelved + " shelved");
          splitSaid = parts.join(", ");
          split.textContent = parts.length === 0 ? "" : " \u00b7 " + splitSaid;
          split.hidden = parts.length === 0;
        }
        var sweep = section.querySelector("." + N.laneSweep);
        var sweepSaid = "";
        if (sweep) {
          var sweepable = lane.key === "done" ? (roundOf.archivable || []).length : 0;
          if (sweepable > 0) sweepSaid = sweepable + " to sweep";
          sweep.textContent = sweepSaid === "" ? "" : " \u00b7 " + sweepSaid;
          sweep.hidden = sweepSaid === "";
        }
        // The visible pill and the spoken name come from the same numbers, so a filtered lane
        // says "1 of 2" rather than reading as a board of one card.
        if (head) {
          var spoken = [splitSaid, sweepSaid].filter(function (said) { return said !== ""; }).join(", ");
          head.setAttribute("aria-label", headLabel(lane, filtered ? shown.length : undefined, owed, spoken));
        }
      }
      var none = section.querySelector(".bf-lane__empty");
      if (none) {
        none.hidden = shown.length !== 0;
        none.textContent = query !== "" && lane.cards.length > 0 ? "no match" : lane.empty;
      }
      // The lane's judgement: what is wrong with it, not what is here. One function decides, only the
      // facts that are true are printed, and a healthy lane draws no paragraph at all.
      var foot = section.querySelector("." + N.laneFoot);
      if (foot) {
        var debt = laneDebt(lane.cards, Date.now(), UNTOUCHED_MS);
        var said = [];
        if (debt.stranded > 0) said.push([String(debt.stranded), "stranded"]);
        if (debt.unclaimed > 0) said.push([String(debt.unclaimed), "unclaimed"]);
        if (debt.oldest !== undefined) said.push([ago(debt.oldest), "oldest"]);
        foot.textContent = "";
        foot.hidden = said.length === 0;
        for (var d = 0; d < said.length; d++) {
          if (d > 0) foot.appendChild(document.createTextNode(" \u00b7 "));
          foot.appendChild(el("span", N.laneFootCount, said[d][0]));
          foot.appendChild(document.createTextNode(" " + said[d][1]));
        }
        if (said.length > 0) {
          foot.setAttribute(
            "aria-label",
            lane.label + " \u2014 " + said.map(function (part) { return part[1] + " " + part[0]; }).join(", ")
          );
        } else {
          foot.removeAttribute("aria-label");
        }
      }
      var collapsed = board.collapsed && board.collapsed[lane.key] === true;
      var list = section.querySelector('.' + N.laneList);
      if (list) list.hidden = collapsed;
      // A folded lane shows nothing, so it takes the rail's width the way an empty one
      // does: the count in its head is the whole fact, and the lanes with cards keep the
      // width that would otherwise be a tray of nothing.
      section.setAttribute("data-folded", collapsed ? "true" : "false");
      var toggle = section.querySelector(".board-lane__toggle");
      if (toggle) toggle.setAttribute("aria-expanded", String(!collapsed));
    }
    // The turn each holder is in, on the nodes the frame kept: one walk after the faces are drawn, because
    // a turn starting moves no key and so replaces no card (view/card.ts).
    board.paintSpin(view);
    board.renderEmpty(view, query, shownTotal);
    renderPicker(view);
  }

  /**
   * The lane selector the narrow layout shows instead of five columns.
   *
   * The rail is a table of lanes rather than a view of the cards: a frame that moves no count, no
   * limit, and not the pressed place has nothing to say here, and at this width the rail is where a
   * reader's focus sits more often than anywhere else — so it is rebuilt only when the table moved,
   * and the focus is put back on the place it names when it is.
   */
  function renderPicker(view) {
    var picker = document.getElementById("board-picker");
    if (!picker) return;
    var parts = [];
    for (var laneIndex = 0; laneIndex < view.lanes.length; laneIndex++) {
      var described = view.lanes[laneIndex];
      parts.push(described.key + ":" + described.label + ":" + headCount(described));
    }
    parts.push(board.shown || "");
    var sig = parts.join("|");
    if (picker.getAttribute("data-sig") !== sig) {
      // Where the reader is, read before the buttons go: the place is the button's name, and it is
      // what the rebuilt rail is asked for. A click on a lane sets the shown place itself, so the restore
      // only matters for a reader who was Tab-walking the rail when a frame landed.
      var here = document.activeElement;
      var pressed = here && here.closest ? here.closest("#board-picker [data-value]") : null;
      var held = pressed ? pressed.getAttribute("data-value") : null;
      picker.setAttribute("data-sig", sig);
      picker.textContent = "";
      for (var i = 0; i < view.lanes.length; i++) {
        (function (lane) {
          // A lane switch, not a tablist: it shows one lane and there is no tabpanel behind
          // each button, so the pressed state is the honest one rather than a tab without its
          // panel. The counts stay on the face, where a reader chooses by them.
          // The lane switch is a filter, so it asks the kit for one: the count is the kit's own slot
          // and the pressed place is the attribute the paint reads, which no page spells for itself.
          var item = tabItemNode({
            id: "board-picker-" + lane.key,
            label: lane.label,
            value: lane.key,
            count: headCount(lane),
            pressed: lane.key === board.shown
          });
          item.addEventListener("click", function () { board.showLane(lane.key); });
          picker.appendChild(item);
        })(view.lanes[i]);
      }
      if (held !== null) {
        var back = picker.querySelector('[data-value="' + held + '"]');
        if (back) back.focus();
      }
    }
    board.applyLane();
  }

  /**
   * Put focus back on the control a reader just moved.
   *
   * A fold repaints the panel it lives in, so the element that was clicked is gone by the
   * time the frame lands and focus would fall to the document — a reader who folds with the
   * keyboard would then start again from the top of the page. toggleFold records the key
   * and each control names itself with it, so this is the whole lookup.
   */
  function restoreFoldFocus() {
    var key = board.foldFocus;
    if (key === undefined) return;
    board.foldFocus = undefined;
    var control = document.querySelector('[data-fold="' + key + '"]');
    if (control) control.focus();
  }`;
