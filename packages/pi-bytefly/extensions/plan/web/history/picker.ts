/**
 * The plan's own history, as one chip and one list.
 *
 * A reader who has refined a plan twice is owed the difference between what they read then and what is
 * in front of them. That difference is the page's own: a comparison is the island built with that
 * revision as its baseline, so the block marks a review already draws say what moved — this module
 * only asks for it, paints the answer and puts the review's island back.
 *
 * Persisting nothing is the rule that keeps it quiet: the picked revision lives in this tab's memory
 * until another pick or a reload, so a page reopened is the review it was, and no byte of the chain is
 * cached where a later round could read a stale one.
 *
 * Raw source rather than spliced functions, for the reason the rest of the bundle is: it reads
 * `document`, `fetch` and the page's own `data`, and the bundle is one scope that carries them.
 */

export const WEB_HISTORY_JS = String.raw`  // The chip, its list, and the review's own island — kept so "This revision" is a swap, not a request.
  var revMenu = document.getElementById("rev-menu");
  var revList = document.getElementById("rev-list");
  // The review's own island, and the revision the page is comparing against; null is this revision.
  var reviewIsland = null;
  var revCurrent = null;

  /** When a revision was written, in the reader's words: a date and a minute, no zone. */
  function revWhen(iso) {
    return String(iso || "").slice(0, 16).replace("T", " ");
  }

  /** One row of the list: what a reader presses, and what it does. */
  function revRow(label, run, current) {
    var button = el("button", "bf-btn bf-menu__item" + (current ? " bf-btn--primary" : ""), label);
    button.type = "button";
    if (current) button.setAttribute("aria-current", "true");
    button.addEventListener("click", run);
    revList.appendChild(button);
  }

  /** The list: this revision first, then each one the store kept, newest first. */
  function paintRevisions(revs, current) {
    if (!revList) return;
    revList.textContent = "";
    revRow("This revision", function () { backToReview(); }, current === null);
    for (var i = 0; i < revs.length; i += 1) {
      (function (rev) {
        var size = Math.max(1, Math.round((rev.bytes || 0) / 1024));
        var label = revWhen(rev.at) + " \u00b7 " + size + " KB";
        revRow(label, function () { compareWith(rev.id, label); }, current === rev.id);
      })(revs[i]);
    }
  }

  /** Close the list: a pick or a return is the end of the question. */
  function closeRevisions() {
    if (revMenu) revMenu.open = false;
  }

  /** Read the chain once, and show the chip only when there is something to compare. */
  function loadRevisions() {
    if (!revMenu) return;
    fetch(pageBase() + "/api/revisions?token=" + encodeURIComponent(token))
      .then(function (answer) { return answer.ok ? answer.json() : null; })
      .then(function (chain) {
        if (!chain || !chain.revs || chain.revs.length === 0) {
          revMenu.hidden = true;
          revMenu.open = false;
          return;
        }
        revMenu.hidden = false;
        paintRevisions(chain.revs, revCurrent);
      })
      .catch(function () {});
  }

  /** Compare with one revision: the same island, built as a review of that text. */
  function compareWith(id, label) {
    closeRevisions();
    // A comparison repaints the document like a view switch: a half-written comment would be lost.
    if (confirmNoDraft()) return;
    fetch(pageBase() + "/api/revisions?token=" + encodeURIComponent(token) + "&against=" + encodeURIComponent(id))
      .then(function (answer) { return answer.ok ? answer.json() : null; })
      .then(function (picked) {
        if (!picked || !picked.page) {
          setStatus("That revision is no longer kept.", "error");
          return;
        }
        if (confirmNoDraft()) return;
        if (!reviewIsland) reviewIsland = data;
        data = picked.page;
        revCurrent = id;
        renderAll();
        setStatus("Comparing with " + label + ": the marks are what moved since then.");
        loadRevisions();
      })
      .catch(function () { setStatus("Could not read that revision.", "error"); });
  }

  /** Put the review's own island back, marks and all. */
  function backToReview() {
    closeRevisions();
    if (confirmNoDraft()) return;
    if (reviewIsland) {
      data = reviewIsland;
      reviewIsland = null;
      renderAll();
    }
    revCurrent = null;
    setStatus("Showing this revision.");
    loadRevisions();
  }`;
