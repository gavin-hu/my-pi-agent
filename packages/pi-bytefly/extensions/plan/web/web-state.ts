/**
 * What the review page holds before anyone acts: the read of the JSON island it is served
 * with, the role and the caps that island carries, the flags a settlement flips, the three
 * accessors that read the island's lists, an element handle per control the rules write to,
 * and the stream slot the boot fills in.
 *
 * The head of the client template `web-client.ts` ships: `WEB_STATE_JS` is interpolated into
 * `REVIEW_CLIENT_JS` where the handles stand, ahead of the runtime and every rule. Nothing
 * here decides anything — an accessor answers with the island's list or an empty one, and
 * the fallback covers an island that failed to parse. What the page does with a role, a cap,
 * or a handle belongs in the module that owns that rule, which is where each one lives.
 */

export const WEB_STATE_JS = String.raw`  var dataNode = document.getElementById("review-data");
  // The caps come from the island, which takes them from the server's own
  // validation; the fallback only guards a page whose island failed to parse.
  var fallback = { blocks: [], notes: [], outline: [], steps: { done: 0, total: 0 }, code: {}, limits: { notes: 200, note: 2000, quote: 500 }, token: "" };
  var data = fallback;
  if (dataNode && dataNode.textContent) {
    try { data = JSON.parse(dataNode.textContent); } catch (error) { data = fallback; }
  }
  var token = typeof data.token === "string" ? data.token : "";
  var limits = data.limits || fallback.limits;
  // Who the server says is looking: the owner approves, a viewer reads.
  // A role this page does not know is an owner's, which is the stricter guess: it draws the
  // controls, and the server refuses every write the browser then sends.
  var role = data.role === "viewer" ? "viewer" : "owner";
  var DRAFT_REFUSAL = "Add or discard the comment you are writing.";
  // What a body-less conflict says. A 409 the server explained is reported in its
  // own words: a plan that moved under the page lands here.
  var PLAN_MOVED = "The plan changed on disk \u2014 reload to review again.";
  /**
   * The island's notes as the one list this page draws and posts.
   *
   * A placed note answers where it sits as well as what it says; the page keeps the line it was
   * handed and adds the line a note written here was written on, so one shape is drawn, edited,
   * settled and sent — the record the server stores is the fields { at, section, quote, text,
   * resolved } plus the three a refinement needs — intent, scope and outcome — and line never
   * leaves the tab.
   */
  function placedNotes(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (placed) {
      var note = placed && placed.note ? placed.note : placed;
      var one = { at: note.at, section: note.section, text: note.text };
      if (typeof note.quote === "string") one.quote = note.quote;
      if (note.resolved === true) one.resolved = true;
      // A draft is marked until the round promotes it: the card shows the mark, and a save posts
      // the list without it, which is what turns the record into a sent note.
      if (note.draft === true) one.draft = true;
      // What the note means and what became of it travel with it: the page posts the whole list on
      // every save, so a field dropped here would erase an outcome at the next keystroke's save.
      if (typeof note.intent === "string") one.intent = note.intent;
      if (typeof note.scope === "string") one.scope = note.scope;
      if (note.outcome && typeof note.outcome === "object" && typeof note.outcome.state === "string") {
        var outcome = { state: note.outcome.state };
        if (typeof note.outcome.rev === "string") outcome.rev = note.outcome.rev;
        if (typeof note.outcome.reason === "string") outcome.reason = note.outcome.reason;
        one.outcome = outcome;
      }
      if (typeof placed.line === "number") one.line = placed.line;
      return one;
    });
  }
  var notes = placedNotes(data.notes);
  var saved = false;
  var approved = false;
  var closed = false;
  var parked = false;
  // A page that opens on stored drafts holds notes the file has not sent yet.
  var dirty = notes.some(function (note) { return note.draft === true; });
  /** Whether the single keys answer; the ? sheet's toggle sets it, and a reload reads it. */
  var shortcutsOn = true;
  /** The card a write asked the next frame to focus; the renderer consumes it once. */
  var pendingFocus = null;

  var sectionWatch = null;
  var pendingQuote = null;
  var activeIndex = -1;
  /** What the reader asked the plan to show: every block, the changed ones, or the annotated. */
  var view = "all";
  var outlineItems = {};
  /** The island's promise bands, or none: the lines the frame draws above the plan. */
  function promiseBands() {
    return Array.isArray(data.promise) ? data.promise : [];
  }

  /** The island's blocks, or none: one place the client reads them for navigation. */
  function blocks() {
    return Array.isArray(data.blocks) ? data.blocks : [];
  }

  /** The island's changed blocks, or none: the whole list is scanned, because it is short. */
  function changedBlocks() {
    return Array.isArray(data.changed) ? data.changed : [];
  }

  /**
   * The promise, as the rail's first entries: one per group the island carries, each landing on
   * the row promiseBand gave that id.
   *
   * A line of -1 is not a block: the scroll watcher pairs an entry with a block by its line, so a
   * promise entry is a jump target and never the section a reader is "in".
   */
  function promiseEntries() {
    var groups = [
      { kind: "outcome", id: "p-outcome", text: "What this changes" },
      { kind: "check", id: "p-checks", text: "How you'll know" },
      { kind: "surface", id: "p-surfaces", text: "What it looks like" },
      { kind: "exclusion", id: "p-not-doing", text: "Not doing" },
      { kind: "alternative", id: "p-considered", text: "What else was considered" }
    ];
    var bands = promiseBands();
    return groups
      .filter(function (group) {
        return bands.some(function (line) { return line.kind === group.kind; });
      })
      .map(function (group) {
        return { id: group.id, line: -1, level: 2, text: group.text };
      });
  }

  /** The island's outline, or none: the one place the client reads it for the outline. */
  function outlineEntries() {
    var sections = Array.isArray(data.outline) ? data.outline : [];
    return promiseEntries().concat(sections);
  }
  /** The round this page's island answers; a page from a build before the round holds none. */
  function currentRound() {
    return typeof data.round === "number" ? data.round : -1;
  }

  var stream = null;

  var planEl = document.getElementById("plan");
  // The notes column, where a thread is drawn beside its block rather than under it. A page that
  // writes no aside leaves this null, and the threads stay in the pane they always were.
  var notesList = document.querySelector("#review-notes .bf-aside__list");
  var statusEl = document.getElementById("status");
  // The sentence a screen reader hears: the visible line is painted, never announced.
  var announceEl = document.getElementById("review-announce");
  var stateEl = document.getElementById("review-state");
  var approveButton = document.getElementById("approve");
  var refineButton = document.getElementById("refine");
  var saveButton = document.getElementById("save");
  var cancelButton = document.getElementById("cancel");
  var outlineList = document.getElementById("outline-list");
  var viewSwitch = {
    segments: document.querySelectorAll("[data-value]"),
    line: document.getElementById("review-note"),
    sentence: document.getElementById("review-note-view"),
    reason: document.getElementById("review-view-why"),
    group: document.getElementById("review-view"),
  };
  var liveBadge = liveBind(document, {
    chip: "review-state",
    reload: "reload-hint",
    settled: function () { return approved || saved || closed; },
    words: function (state) {
      if (approved) return { tone: "success", label: "approved" };
      if (saved) return { tone: "success", label: "saved" };
      if (closed) return { tone: "", label: "closed" };
      // The turn word is the page's only while the stream is live: a parked tab that loses its
      // connection owes the reader the connection's word, not a turn it can no longer follow.
      if (parked && state === "live") return { tone: "accent", label: "working \u00b7 with Pi" };
      return null;
    },
  });`;
