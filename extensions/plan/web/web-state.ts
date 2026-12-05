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
  var fallback = { blocks: [], annotations: [], outline: [], steps: { done: 0, total: 0 }, code: {}, limits: { comments: 200, comment: 2000, quote: 500 }, token: "" };
  var data = fallback;
  if (dataNode && dataNode.textContent) {
    try { data = JSON.parse(dataNode.textContent); } catch (error) { data = fallback; }
  }
  var token = typeof data.token === "string" ? data.token : "";
  var limits = data.limits || fallback.limits;
  // Who the server says is looking: the owner approves, a reviewer comments, a viewer reads.
  // A role this page does not know is an owner's, which is the stricter guess: it draws the
  // controls, and the server refuses every write the browser then sends.
  var role = data.role === "reviewer" || data.role === "viewer" ? data.role : "owner";
  var reviewerName = typeof data.author === "string" ? data.author : "";
  if (!reviewerName) {
    try { reviewerName = window.localStorage.getItem("bf-review-name") || ""; } catch (error) { reviewerName = ""; }
  }
  // Set once the server has bound a name to this link, which makes it final.
  var reviewerBound = typeof data.author === "string" && !!data.author;
  var DRAFT_REFUSAL = "Add or discard the comment you are writing.";
  // What a body-less conflict says. A 409 the server explained is reported in its
  // own words: a plan that moved and a link bound to another name both land here.
  var PLAN_MOVED = "The plan changed on disk \u2014 reload to review again.";
  var annotations = Array.isArray(data.annotations) ? data.annotations.slice() : [];
  /**
   * The field notes the plan carries, and the ones this tab added: the same list the page draws
   * under a promise row, so a repaint reads it instead of the DOM.
   */
  var fieldNotes = Array.isArray(data.fieldNotes) ? data.fieldNotes.slice() : [];
  var saved = false;
  var approved = false;
  var closed = false;
  var dirty = false;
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
  var stream = null;

  var planEl = document.getElementById("plan");
  var statusEl = document.getElementById("status");
  // The sentence a screen reader hears: the visible line is painted, never announced.
  var announceEl = document.getElementById("review-announce");
  var stateEl = document.getElementById("review-state");
  var approveButton = document.getElementById("approve");
  var saveButton = document.getElementById("save");
  var postButton = document.getElementById("post");
  var cancelButton = document.getElementById("cancel");
  var outlineList = document.getElementById("outline-list");
  var viewSwitch = {
    segments: document.querySelectorAll("[data-value]"),
    line: document.getElementById("review-note"),
    sentence: document.getElementById("review-note-view"),
    reason: document.getElementById("review-view-why"),
    group: document.getElementById("review-view"),
  };
  var reloadEl = document.getElementById("reload-hint");`;
