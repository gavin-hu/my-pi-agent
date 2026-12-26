/**
 * The chrome: the toolbar's subject and progress, the footer, the tab's name, and the ages.
 *
 * Three of its values cross the string boundary as holes rather than as bodies — `__PLURAL__`,
 * `__SKIPPED__` and `__TAB_TITLE__` — because the count's wording, the refused files and the
 * tab's shape are rules `lib/` owns and the page reads, never a second wording. `refreshAges` is
 * here because an age is chrome: the ticker re-reads every stamp already on the page rather than
 * letting a frame's ages slowly lie.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, joined after the helpers and before the
 * lanes, inside the same IIFE. `CHROME_CSS` at the foot of this module is the same chrome's one
 * colour: the meter the toolbar draws is the only gauge on any page that counts a lane.
 */
import { LANE_WORDS } from "../card/tone.ts";

export const CHROME_JS = String.raw`  /** The toolbar's subject, its progress, the footer, and the tab's own name. */
  function renderChrome(view) {
    // The board's subject, which the header carries: the repository's name, with the root's
    // whole path on the hover, because a name alone cannot tell two clones of one repository
    // apart. It arrives in the document too, so this keeps it true if a frame ever names a
    // different store; it writes into the kit's isolate, never over it, because the row is rtl.
    var repo = document.getElementById("board-repo");
    if (repo) {
      (repo.querySelector("bdi") || repo).textContent = view.repo;
      repo.title = view.root;
    }
    var progress = document.getElementById("board-progress");
    var done = laneOf(view, "done");
    var finished = done === undefined ? 0 : done.cards.length;
    if (progress) {
      var total = view.total;
      // One or two cards is not a ratio: an empty gauge beside "0/1 done" is noise. And the ratio is the
      // round's, so the mails desk does not carry it: its three columns count mail, and a gauge over them
      // would lend the works' record to a tab about something else (#1714).
      progress.hidden = total < 3 || board.viewName() === "mails";
      var filled = total === 0 ? 0 : Math.round((finished / total) * 10);
      var cells = document.getElementById("board-progress-cells");
      if (cells) {
        cells.textContent = "";
        for (var cell = 0; cell < 10; cell++) {
          if (cell < filled) cells.appendChild(document.createTextNode("\u25b0"));
          else cells.appendChild(el("span", "bf-gauge__empty", "\u25b1"));
        }
      }
      progress.setAttribute("aria-valuenow", String(finished));
      progress.setAttribute("aria-valuemax", String(total));
      progress.setAttribute("aria-label", finished + " of " + total + " done");
      var text = document.getElementById("board-progress-text");
      if (text) text.textContent = finished + "/" + total + " done";
    }
    // The presence button: the count, and the sheet it opens (#1689). The label is the number a reader
    // scans the head for — four names outgrew the row and elided before the count — so the names move to
    // the hover and to the sheet, which is where the members' column went: who each one is, what they
    // hold, and the machines the bus has seen. The word here stays, so the number reads as a place
    // rather than a total.
    var presence = document.getElementById("board-presence");
    var here = view.teammates === undefined ? [] : view.teammates;
    if (presence) {
      var names = [];
      for (var person = 0; person < here.length && person < 4; person++) names.push(here[person].label);
      var more = here.length - names.length;
      presence.textContent = here.length === 0 ? "nobody here" : "here " + here.length;
      presence.title =
        here.length === 0
          ? "Nobody is on this bus yet \u2014 team join puts a session on it"
          : names.join(" \u00b7 ") + (more > 0 ? " +" + more : "") + " \u2014 " + plural(here.length, "session") +
            " on this bus \u00b7 who each is, what they hold, and the machines";
    }
    var rosterCount = document.getElementById("board-roster-count");
    if (rosterCount) rosterCount.textContent = here.length === 0 ? "" : plural(here.length, "session");
    var where = document.getElementById("board-where");
    if (where) {
      // The footer adds only what the header does not: which store these cards are filed
      // under, how many, and what they weigh. A footer that only counted read cards would
      // say "2 cards" over a directory holding three files, so the refused ones are counted
      // beside the size and named with the store's own reason on the hover — the line has no
      // room for a file and a reason each, and a count alone is a fact a reader cannot act on.
      where.textContent =
        "store " + view.where + " · " + plural(view.total, "card") + " · " + size(view.bytes) +
        (view.skipped.length > 0 ? " · " + plural(view.skipped.length, "file") + " could not be read" : "");
      if (view.skipped.length > 0) where.title = skippedText(view.skipped);
      else where.removeAttribute("title");
    }
    // The tab has to tell two boards apart, and a board's subject is its repository: one
    // board per repository, named the way the directory holding it is. The store key is a
    // hash, which no reader can say out loud, so it is not what a tab leads with. The count
    // is what a browser full of tabs is read for, and an empty board says nothing rather
    // than 0.
    var open = view.total - finished;
    document.title = tabTitle("team", view.repo, open > 0 ? open + " open" : undefined);
    // The footer's key hint follows the tab on screen: ? carries both halves, the hint names the
    // one this tab answers to.
    var keysHint = document.getElementById("board-keys-hint");
    if (keysHint) keysHint.textContent = board.viewName() === "mails" ? keysMails : keysWorks;
  }

  /** 1 card, 2 cards — the one body, handed in by the bundle's assembler. */
  var plural = __PLURAL__;
  /** The footer's key hint per view, from the key table's own module, handed in. */
  var keysWorks = __KEYS_WORKS__;
  var keysMails = __KEYS_MAILS__;
  /** The refused files, named with their reasons: the tool's own sentence, handed in. */
  var skippedText = __SKIPPED__;
  /** board · my-pi-agent · 3 open, the tab's one shape, handed in the same way. */
  var tabTitle = __TAB_TITLE__;

  /**
   * Rewrite every age already on the page from its own timestamp.
   *
   * A frame carries the ages of the moment it was built, so on a board nobody is
   * writing to the cards would slowly lie about how long they have sat there. The
   * ticker calls this; it touches nothing else, so a filter, a folded lane, or an
   * open dialog survives it.
   *
   * A stamp carries its own wording ("updated {age}", "last note {age} by …"), because a card now
   * shows two ages and a ticker that assumed one would relabel the other, and speaks the groups too.
   */
  function refreshAges() {
    var nodes = document.querySelectorAll("[data-at]");
    for (var i = 0; i < nodes.length; i++) {
      var at = Number(nodes[i].getAttribute("data-at"));
      var wording = nodes[i].getAttribute("data-at-title");
      // A stamp prints the age alone — the meta line's "5m" — unless it says it is a sentence, and
      // then it re-reads the whole wording with the age in it, which is what a reason line is.
      var sentenceStamp = nodes[i].getAttribute("data-at-sentence") !== null;
      var next = sentenceStamp && wording !== null ? board.sentence(wording, ago(at)) : ago(at);
      if (nodes[i].textContent !== next) nodes[i].textContent = next;
      if (wording !== null) nodes[i].title = board.sentence(wording, ago(at));
    }
    board.speakAll();
  }`;

/**
 * The chrome's own sheet: the meter's margin, and the one colour it does not take from the kit.
 *
 * The kit fills every gauge with `--accent`, the page's cyan, because a gauge there reports how far a
 * page has got. This one counts the finished lane of the board in front of the reader — the same lane
 * whose head, dot and cards' marks wear the role `LANE_WORDS` gives it — so it wears that role too, and
 * a recoloured `done` recolours the meter rather than leaving a colour behind.
 *
 * Scoped under the page's own class, so the kit's `.bf-gauge` keeps its cyan on `/code` and `/plan`: two
 * classes against the kit's one, later in the sheet, so no `!important` is needed to win.
 */
export const CHROME_CSS = `.board-progress{margin:0;--lane-role:var(--${LANE_WORDS.done.role})}
.board-progress .bf-gauge__cells{color:var(--lane-role)}`;
