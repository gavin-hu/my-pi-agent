/**
 * The client's wiring: the tabs, the lane picker, the filter, and the live frame stream.
 *
 * A frame is a whole snapshot, so every message repaints from it rather than patching
 * it — the renderer decides what actually changed. The only client state is which tab
 * is showing, the filter text, which lanes are collapsed, which card's dialog is open,
 * and where the reader is on the board — the card they are on and the ones they have
 * read; none of it is authoritative, and none of it is sent anywhere.
 */

export function liveJs(rules: { picker: string; ageTick: string }): string {
	return liveTemplate.replace("__PICKER_MQ__", rules.picker).replace("__AGE_TICK_MS__", rules.ageTick);
}

const liveTemplate = String.raw`(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});
  var token = new URLSearchParams(window.location.search).get("token") || "";
  /**
   * The width below which the board shows one lane at a time, with the picker.
   *
   * One constant, spliced from the stylesheet's own number: the media query and the two
   * matchMedia calls here are the same question, and two copies of it is how the picker
   * came to appear 320px after the lanes had already started stacking under each other.
   */
  var PICKER_MQ = "(max-width: " + __PICKER_MQ__ + "px)";

  /**
   * The bound live badge: the kit owns the table, the stale reveal and the reload click.
   *
   * The board appends the frame's age and nothing else, so a quiet board can show that its
   * frames are still arriving without owning a second table of what a state says. The hover names
   * the state and the age in full: the visible suffix is only the age, and "live · 1m" needs the
   * tooltip to read as the last frame's age rather than a disconnection.
   */
  var badgeView = board.liveBind(document, {
    chip: "board-status",
    reload: "reload-hint",
    suffix: function (state) {
      if (state !== "live") return "";
      // "now" would read as "live · now ago", so a fresh frame adds nothing to the word.
      var age = board.lastFrame === undefined ? "now" : board.ago(board.lastFrame);
      return age === "" || age === "now" ? "" : " · " + age;
    },
    title: function (state) {
      if (state === "live") {
        var age = board.lastFrame === undefined ? "now" : board.ago(board.lastFrame);
        return age === "" || age === "now"
          ? "connected \u2014 frames arriving"
          : "connected \u2014 last frame " + age + " ago";
      }
      if (state === "reconnecting") return "reconnecting \u2014 retrying the stream";
      if (state === "dead") return "offline \u2014 reload, or run /board again";
      return "connecting \u2014 waiting for the first frame";
    },
  });

  /** Show one tab: this page's own two facts — the document's view and the address — then the kit's.
   *
   * The strip is the kit's: its selection, its roving tab stop and the panel it hides are
   * tablistScript's, and this page only says what the value means. So a view is written down
   * once, in an address a reader can share, and the markup is told rather than repainted.
   */
  /** Load and install the desk module once; Works boots without it. */
  function ensureDesk() {
    if (board.renderDesk) return Promise.resolve();
    if (!board.deskLoad) {
      board.deskLoad = import("./desk.js").catch(function () {
        board.deskLoad = undefined;
      });
    }
    return board.deskLoad;
  }

  function repaintView() {
    if (board.view && board.renderTeam) board.renderTeam(board.view);
    if (board.view && board.renderChrome) board.renderChrome(board.view);
  }

  function showView(view) {
    var named = view === "mails" ? "mails" : "works";
    document.documentElement.setAttribute("data-view", named);
    var url = new URL(window.location.href);
    url.searchParams.set("view", named);
    window.history.replaceState(null, "", url.toString());
    if (window.bfTabs) window.bfTabs.select(named);
    // Both bodies are in the document and the strip hides the one not shown, so a switch moves nothing
    // and costs no request: the works is the band and the lanes, the mails is the mail column (#1689).
    // The desk module is fetched lazily the first time Mails shows; a failsafe retry leaves the page
    // on its Works paint if that fetch cannot complete.
    if (named === "mails" && !board.renderDesk) {
      void ensureDesk().then(function () {
        if (board.viewName() === "mails") repaintView();
      });
      return;
    }
    repaintView();
  }

  board.viewName = function () {
    var named = document.documentElement.getAttribute("data-view");
    return named === "mails" ? "mails" : "works";
  };

  /** The narrow layout shows one lane; the picker is the only way to change it. */
  function applyLane() {
    var narrow = window.matchMedia && window.matchMedia(PICKER_MQ).matches;
    var lanes = document.querySelectorAll(".board-lane");
    for (var i = 0; i < lanes.length; i++) {
      var selected = lanes[i].getAttribute("data-lane") === board.shown;
      lanes[i].hidden = narrow && !selected;
    }
    var items = document.querySelectorAll("#board-picker [data-value]");
    for (var j = 0; j < items.length; j++) {
      // A pressed button, because the picker shows one lane rather than joining a tablist:
      // "true" is the lane a reader is looking at, and the kit paints it from this state.
      items[j].setAttribute("aria-pressed", items[j].getAttribute("data-value") === board.shown ? "true" : "false");
    }
  }

  board.applyLane = applyLane;

  board.showLane = function (lane) {
    board.shown = lane;
    applyLane();
  };

  /**
   * Fold one list away and leave its control standing.
   *
   * Three things on the page fold: a lane, the roster's tail of owners nothing answers to, and
   * the Done strip. They share one map, and a key says which kind it is: a lane keeps its own
   * name, and the two the Team tab owns are team-roster and team-done, because done is
   * already a lane.
   *
   * The key is also recorded, because the panel a fold lives in is repainted: the element the
   * reader clicked no longer exists when the frame lands, and the renderer focuses
   * data-fold="<key>" to put the keyboard back where it was.
   */
  board.toggleFold = function (key) {
    board.collapsed = board.collapsed || {};
    board.collapsed[key] = board.collapsed[key] !== true;
    board.foldFocus = key;
    if (board.view) board.render(board.view);
  };

  board.showView = showView;

  /**
   * Put the reader in the quick open, on the query the board already carries.
   *
   * One door for the three callers — the slash key, the bar's trigger, and the no-match state's way
   * back — because the palette, the query and the board are one state: opening it anywhere means
   * the same thing, and the fragment that owns the palette owns what that is.
   */
  board.focusFilter = function () {
    board.openFilter();
  };

  /** Apply the filter box's text to the board, without waiting for a frame. */
  board.applyFilter = function () {
    var input = document.getElementById("board-filter");
    board.query = input ? input.value.trim() : "";
    if (board.view) board.render(board.view);
  };

  board.hasFilter = function () {
    return board.query !== undefined && board.query !== "";
  };

  board.clearFilter = function () {
    var input = document.getElementById("board-filter");
    if (input && input.value !== "") {
      input.value = "";
      board.applyFilter();
    }
  };

  board.openKeys = function () {
    if (window.bfKeys) window.bfKeys.open();
  };
  board.closeKeys = function () {
    if (window.bfKeys) window.bfKeys.close();
  };
  board.keysOpen = function () {
    return window.bfKeys ? window.bfKeys.isOpen() : false;
  };

  /**
   * The roster sheet's door from the keyboard: w opens the same sheet the here button opens.
   *
   * The dialog script owns the sheet's state, its focus and its aria-expanded on the trigger, so the
   * key goes through it rather than opening the dialog node by hand — a second opener is a second state.
   */
  board.toggleRoster = function () {
    if (window.bfRosterSheet) window.bfRosterSheet.toggle();
  };

  /**
   * The grey cards a page shows while it waits for its first frame.
   *
   * They are marked as placeholders rather than given a lane status: the renderer
   * looks lanes up by data-lane, so a skeleton that carried one would be adopted
   * as the real lane and the cards would never be drawn into it.
   */
  function skeletons() {
    var lanes = document.getElementById("board-lanes");
    if (!lanes || lanes.childElementCount > 0) return;
    lanes.setAttribute("data-skeleton", "1");
    for (var i = 0; i < board.laneCount; i++) {
      var lane = board.el("section", N.lane);
      for (var j = 0; j < 2; j++) lane.appendChild(board.el("div", N.skeleton));
      lanes.appendChild(lane);
    }
  }

  /**
   * The grey rows each column gets before its first frame: a page that has not been told anything
   * should look like it is loading, not like it has nothing to say. Each host is its own — the band,
   * the sheet's column, the mail's — so a host that already has content is left alone.
   */
  function teamSkeleton() {
    var hosts = ["board-band", "board-fleet", "board-desk-list"];
    for (var h = 0; h < hosts.length; h++) {
      var root = document.getElementById(hosts[h]);
      if (!root || root.childElementCount > 0) continue;
      var column = board.el("section", N.teamColumn);
      for (var j = 0; j < 2; j++) column.appendChild(board.el("div", N.teamSkeleton));
      root.appendChild(column);
    }
  }

  /**
   * The lane a narrow reader lands on: the first with a card in it, else the first
   * lane. Opening on an empty Backlog while the only card sits in Blocked is a blank
   * page with a picker nobody has a reason to press.
   */
  function laneWithWork(view) {
    for (var i = 0; i < view.lanes.length; i++) if (view.lanes[i].cards.length > 0) return view.lanes[i].key;
    return view.lanes[0] ? view.lanes[0].key : "backlog";
  }

  /**
   * The frame as the page reads it: the rollup's names expanded to the cards the lanes carry.
   *
   * A frame carries every card once — in its lane — and the rollup groups by id, so the same
   * card is not sent four times. This is the one place a name becomes an object again:
   * decisionsOf and rosterOf read the rollup, every other fragment reads the view, and
   * after this both see exactly what an uncompacted frame gave them.
   */
  function hydrate(view) {
    var byId = {};
    var lanes = view.lanes;
    for (var i = 0; i < lanes.length; i++) {
      var cards = lanes[i].cards;
      for (var j = 0; j < cards.length; j++) byId[cards[j].id] = cards[j];
    }
    function expand(ids) {
      var out = [];
      for (var k = 0; k < ids.length; k++) {
        var card = byId[ids[k]];
        // A group only ever names a card its lanes carry; a name nothing carries is dropped
        // rather than drawn as a hole.
        if (card !== undefined) out.push(card);
      }
      return out;
    }
    var round = view.round;
    var owners = [];
    for (var g = 0; g < round.owners.length; g++) {
      owners.push({
        ...(round.owners[g].id === undefined ? {} : { id: round.owners[g].id }),
        ...(round.owners[g].absent === true ? { absent: true } : {}),
        label: round.owners[g].label,
        cards: expand(round.owners[g].cards),
        done: expand(round.owners[g].done)
      });
    }
    view.round = {
      owners: owners,
      // The rollup's groups, expanded to the cards they name. unassigned is not here: it is the
      // pool's remainder (count minus ready minus shelved), so sending it would be the frame doing
      // arithmetic the page can do, for a group nothing reads.
      ready: expand(round.ready),
      shelved: expand(round.shelved),
      unplanned: expand(round.unplanned),
      unapproved: expand(round.unapproved),
      unreviewed: expand(round.unreviewed),
      blocked: expand(round.blocked),
      untold: expand(round.untold),
      requested: expand(round.requested),
      untouched: expand(round.untouched),
      done: expand(round.done),
      archivable: expand(round.archivable)
    };
    return view;
  }
  /**
   * The server's initial snapshot, when the page carried one.
   *
   * It paints before the skeletons and the stream so a loaded tab shows the board at once; the
   * stream still opens and replaces it when news arrives. This is an initial read, not a frame,
   * so it does not increment board.frames.
   */
  function paintIsland() {
    var node = document.getElementById("board-data");
    if (!node) return false;
    var view;
    try {
      view = JSON.parse(node.textContent || "");
    } catch (error) {
      return false;
    }
    if (!view || !view.lanes) return false;
    board.lastFrame = Date.now();
    board.shown = board.shown || laneWithWork(view);
    board.render(hydrate(view));
    return true;
  }

  /**
   * One frame: paint and record when it arrived.
   *
   * board.frames is the suite's count of applied frames, beside board.ticks and for the same reason: a
   * case that means "a frame landed" otherwise has no way to say it, and reports a missing frame as a
   * content miss at the end of a budget. Nothing on the page reads it back.
   */
  function paintFrame(view) {
    board.lastFrame = Date.now();
    board.shown = board.shown || laneWithWork(view);
    board.render(hydrate(view));
    board.frames = (board.frames || 0) + 1;
  }

  /** The live channel: one state machine for every page, in this page's words. */
  function stream() {
    board.liveStream({
      url: pageBase() + "/events",
      token: token,
      words: function (state) {
        badgeView.paint(state);
      },
      frame: function (event) {
        var view;
        try {
          view = JSON.parse(event.data);
        } catch (error) {
          return;
        }
        paintFrame(view);
      },
    });
  }

  /** The filter and the two tab sets. */
  function wireChrome() {
    var filter = document.getElementById("board-filter");
    if (filter) {
      filter.addEventListener("input", function () {
        board.applyFilter();
      });
    }
    // The × beside the trigger: the query outlives the palette, so the closed bar needs its own
    // way back for a reader with no keyboard, and it is the same clear the Esc ladder runs.
    var clearFilter = document.getElementById("board-filter-clear");
    if (clearFilter) {
      clearFilter.addEventListener("click", function () {
        board.clearFilter();
      });
    }
    // The no-match state's one control: a view action, like the tab switch, and it puts the
    // reader back in the field they were typing in.
    var clear = document.getElementById("board-no-match-clear");
    if (clear) {
      clear.addEventListener("click", function () {
        board.clearFilter();
        board.focusFilter();
      });
    }
    var strip = document.getElementById("board-view");
    if (strip) {
      strip.addEventListener("bf:tab", function (event) {
        showView(event.detail.value);
      });
    }
    // A card's title button takes the keyboard from j/k, a Tab, or a click, and the mark
    // follows focus rather than the key that moved it. A focus outside the cards leaves the
    // last card marked, which is what a reader coming back from the filter expects.
    document.addEventListener("focusin", function (event) {
      var node = event.target;
      var card = node && node.closest ? node.closest(".board-row") : null;
      if (!card) return;
      board.current = card.getAttribute("data-card");
      board.markCards();
    });
    var picker = document.getElementById("board-picker");
    if (picker) {
      // The count is a child of the button now, so a click lands on the span as often as on the
      // item: the nearest item is what a reader pressed.
      picker.addEventListener("click", function (event) {
        var node = event.target && event.target.closest ? event.target.closest("[data-value]") : null;
        var lane = node ? node.getAttribute("data-value") : null;
        if (lane) board.showLane(lane);
      });
    }
    if (window.matchMedia) {
      var query = window.matchMedia(PICKER_MQ);
      var onChange = function () {
        applyLane();
      };
      if (query.addEventListener) query.addEventListener("change", onChange);
      else if (query.addListener) query.addListener(onChange);
    }
    // The badge says how fresh the last frame is, which is the one thing a quiet
    // board cannot show by changing; the ages are the other, so the same tick keeps
    // them honest without waiting for somebody to write.
    window.setInterval(function () {
      if (board.lastFrame !== undefined) badgeView.paint(badgeView.state());
      board.refreshAges();
      // A tick counter the suite reads, not product state: browser tests wait on it to know that time
      // passed, because the ages this tick redraws read the browser's clock against stamps carrying the
      // fixture's and so come out identical. Nothing on the page reads it back.
      board.ticks = (board.ticks || 0) + 1;
    }, __AGE_TICK_MS__);
  }

  board.start = function () {
    board.shown = undefined;
    board.openId = undefined;
    board.openSig = undefined;
    board.query = "";
    board.collapsed = {};
    // The fold a reader just moved, and the panels' remembered signatures: both belong to the
    // tab, and a fresh tab is a fresh read of what the store holds.
    board.foldFocus = undefined;
    board.teamPanels = undefined;
    // The desk's two panes, and the thread and message its address named: a fresh tab reads the same link
    // the person pasted, so the selection survives a reload the way the tab already does.
    board.deskPanes = undefined;
    board.mailId = new URL(window.location.href).searchParams.get("id") || undefined;
    board.threadId = new URL(window.location.href).searchParams.get("card") || undefined;
    // Where the reader is and has been: the two marks a card face can wear, which live as
    // long as the tab does and never reach the store.
    board.current = undefined;
    board.visited = {};
    // The served document is the truth about which tab is open: the server read the view parameter and
    // wrote the strip's selection, each panel's hidden attribute, and the root's own data-view, so the tab
    // is shown from that one fact rather than from a second parse of the address - which is how the two
    // names this page answered to before the round had three tabs (board, team) outlived them, and sent
    // every view=mail link to the cards (#1655).
    //
    // The address's own word is read once, before showView writes the canonical one back: a ?view=roster
    // link named the members' column, and the column is a sheet now — so the alias lands on the works with
    // that sheet open, which is the page the link asked for (#1689).
    var asked = new URL(window.location.href).searchParams.get("view");
    showView(board.viewName());
    if (asked === "roster" && window.bfRosterSheet) window.bfRosterSheet.open();
    wireChrome();
    if (!paintIsland()) skeletons();
    teamSkeleton();
    board.bindKeys(document);
    stream();
  };
})();`;
