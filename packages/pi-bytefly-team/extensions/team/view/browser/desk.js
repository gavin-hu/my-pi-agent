(function () {
  "use strict";
  var board = window.bfBoard || (window.bfBoard = {});

  /** Every message the desk holds, capped by the ledger rather than by this pane. */
  function itemsOf(view) {
    return view === undefined || view.mail === undefined ? [] : view.mail.items;
  }
  board.itemsOf = itemsOf;

  /** The desk's two panes, once each: a frame paints them and moves nothing else. */
  function tracks() {
    if (board.deskPanes !== undefined) return board.deskPanes;
    var root = document.getElementById("board-desk");
    var list = document.getElementById("board-desk-list");
    var read = document.getElementById("board-desk-read");
    if (!root || !list || !read) return undefined;
    board.deskPanes = { root: root, list: list, read: read };
    return board.deskPanes;
  }

  /** Refill one pane, but only when what it draws has moved: a frame leaves a reader's scroll alone. */
  function fillTrack(slot, sig, build) {
    if (slot.getAttribute("data-sig") === sig) return;
    slot.setAttribute("data-sig", sig);
    slot.textContent = "";
    build(slot);
  }

  /**
   * One frame on the desk.
   *
   * The panes move on two clocks: a message landing must not rebuild the thread somebody is reading, and
   * a thread's new row must not rebuild the pane it is not about. The list keeps its own signature in its
   * own module; the pane's is this thread and every fact it prints.
   */
  board.renderDesk = function (view) {
    var shell = tracks();
    if (shell === undefined) return;
    var thread = board.shownThread(view);
    board.deskThread = thread === undefined ? undefined : thread.key;
    // The drawn order, so j and k walk the list as it reads: the sections top to bottom, and each
    // section's cards in the order the grid lays them out.
    var sections = board.sectionsOf(view);
    var drawn = [];
    for (var s = 0; s < sections.length; s++) {
      for (var t = 0; t < sections[s].threads.length; t++) drawn.push(sections[s].threads[t].key);
    }
    board.deskShown = drawn;
    board.renderIndex(view);
    // The pane's scroll is the reader's place: a frame that redraws the thread they are on — a settling
    // reply, a second message about the card — must not send them back to its first line. A different
    // thread starts at the top, which is where a reader who moved expects to land.
    var key = thread === undefined ? "-" : thread.key;
    var holding = board.deskRead === key;
    var keptScroll = holding ? shell.read.scrollTop : 0;
    board.deskRead = key;
    fillTrack(shell.read, thread === undefined ? "-" : key + ":" + board.readFacts(view, thread), function (slot) {
      if (thread === undefined) {
        slot.appendChild(
          document.createTextNode(""),
        );
        var empty = document.createElement("p");
        empty.className = N.teamEmpty;
        empty.textContent = "nothing to read \u2014 mail earns a row here, and a peer writes with team send";
        slot.appendChild(empty);
        return;
      }
      board.fillRead(slot, view, thread);
    });
    if (holding) shell.read.scrollTop = keptScroll;
    // A thread the reader moved to is a new place, and a new place starts at the top: emptying the pane
    // and filling it again leaves the old offset when the new thread is tall enough to keep it.
    else shell.read.scrollTop = 0;
  };

  /**
   * The address is the desk's whole state: which thread, and which message inside it, or none.
   *
   * The thread is addressed as card rather than by a third word because every link the round ever wrote names a card,
   * and a thread is named by the card it is about. The address's "who" is gone with the session scope
   * (#1716), and a link carrying it is not read — the next write deletes it.
   */
  function writeAddress() {
    var url = new URL(window.location.href);
    url.searchParams.delete("who");
    if (board.threadId === undefined) url.searchParams.delete("card");
    else url.searchParams.set("card", board.threadId);
    if (board.mailId === undefined) url.searchParams.delete("id");
    else url.searchParams.set("id", board.mailId);
    window.history.replaceState(null, "", url.toString());
  }

  /**
   * Read one thread, or put the desk back to the top of its list.
   *
   * The address is the selection: a reader copies the row they mean, and a reload lands on it. The id is
   * rewritten rather than pushed, because walking a list with j is one place in one page, not a history.
   * A message the thread no longer holds is dropped the way a filter change drops one: a link that says
   * "#1607, message m-3" must name a message in #1607.
   */
  board.showThread = function (key) {
    board.threadId = key;
    var view = board.view;
    var thread = view === undefined || key === undefined ? undefined : board.threadOf(view, key);
    var keep = false;
    if (thread !== undefined && board.mailId !== undefined) {
      for (var i = 0; i < thread.messages.length; i++) if (thread.messages[i].id === board.mailId) keep = true;
    }
    if (!keep) board.mailId = undefined;
    writeAddress();
    if (view !== undefined) board.renderDesk(view);
  };

  /**
   * The way back to the list, which is the one move the desk's keyboard owns.
   *
   * The row the reader came from takes the focus back: the list is what Esc is for, and a focus left on
   * the pane would make the next j read as a key the pane does not own.
   */
  board.deskBack = function () {
    if (board.viewName() !== "mails") return false;
    // A thread the address pinned is dropped by Escape, so a link cannot leave a reader on one thread with
    // no way back to the desk's own start; the list is where the desk begins, and the newest thread opens
    // from there. With nothing pinned the key is the page's, not the desk's.
    var pinned = board.threadId !== undefined;
    if (pinned) board.showThread(undefined);
    var row = document.querySelector('#board-desk-list [aria-selected="true"]');
    if (pinned && row !== null && row.focus) row.focus();
    return pinned;
  };

})();
