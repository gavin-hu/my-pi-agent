/**
 * The review's stream half: what another writer's change does to this page, and what a
 * stream that came back owes it.
 *
 * A fragment of the same IIFE `web-client.ts` ships (`WEB_COLLAB_JS` is
 * interpolated into `REVIEW_CLIENT_JS`), kept apart so the stream-driven refetch is
 * read on its own. It owns no state of its own: it reads the page's `data`,
 * `notes` and `role`, and calls the page's own `renderAll` / `setStatus` /
 * `updateState`.
 */

export const WEB_COLLAB_JS = String.raw`  /**
   * Another open page changed the review: a comment landed, or the plan was saved.
   *
   * The island is the one contract, so the page re-reads it and re-renders rather
   * than growing a second update path. The frame says whether there is anything to
   * read — the revision for a plan, the count for a comment — and a frame this page
   * already holds is answered with nothing, which is what keeps a busy session from
   * repainting under a reader who is looking at the page.
   */
  function refreshFromServer(event) {
    var frame = parseFrame(event && event.data);
    if (!frame) return;
    // A terminal frame is the server saying this page will not update again: being
    // told beats reading "Offline".
    if (frame.kind === "closed") {
      if (saved || approved || closed) return;
      closed = true;
      clearDraft();
      settleStream();
      // A settled review takes no new comment, and the frame renderer is the rule that decides that, so
      // the repaint goes with the verbs that stop it.
      syncActions();
      renderAll();
      setStatus("The review is closed.", "info");
      updateState();
      return;
    }
    if (saved || approved || closed) return;
    // What this page already holds, as one fact: the round it is in, and what its island drew.
    var held = {
      rev: typeof data.rev === "string" ? data.rev : "",
      count: notes.length,
      round: currentRound()
    };
    var say = frame.kind === "plan" ? "The plan changed on disk; showing the new version." : "Updated with a new comment.";
    // A page waiting on its own save has one question left: has the reviewer's turn come back?
    // That is the round's own fact, and it is tested before the document's — a round whose change
    // lives in the plan's ledger announces the revision this page already renders, so a page that
    // waited on the revision instead waited for ever. A comment frame is never that answer: those
    // are the notes this page just sent.
    if (parked) {
      // Judged against the round this page parked on, not the one its island names: a refetch moves
      // data.round, and a frame compared with the newer number would be called "nothing new" (#1738).
      if (frame.kind !== "plan" || !revisionIsHere(frame.round)) return;
      // The verbs come back with the island, never here: the press that follows posts the revision the
      // page renders, so unpark runs when the refetch has adopted it.
      unparkAtReload = true;
      say = "The revision is here; read it, then save or approve.";
    } else if (!frameIsNews(frame, held)) return;
    if (editingCard(planEl)) {
      setStatus("A change arrived; finish or discard the comment you are editing to see it.");
      return;
    }
    reloadIsland(say);
  }

  /**
   * Re-read the island and repaint it, saying why.
   *
   * One fetch for every reason a page re-reads itself — a frame, a conflict, the re-open after a
   * dropped stream — so the one repaint and the one sentence cannot drift apart.
   *
   * What this tab has not saved travels with it, and it needs no carrying: a note names a section
   * and quotes its words, so the arriving island places it exactly as the old one did. Only the
   * composer's block has to be looked up again, because a line is the one thing a rewrite moves.
   */
  function reloadIsland(say) {
    var typing = captureComposer(planEl);
    var mine = notes.slice();
    var beforeRev = typeof data.rev === "string" ? data.rev : "";
    fetch(window.location.pathname + window.location.search)
      .then(function (response) { return response.text(); })
      .then(function (html) {
        var parsed = new DOMParser().parseFromString(html, "text/html");
        var node = parsed.getElementById("review-data");
        if (!node || !node.textContent) return;
        var next = JSON.parse(node.textContent);
        data = next;
        var nextRev = typeof next.rev === "string" ? next.rev : "";
        // A live revision is the page's new review: a comparison to an older one ends with it.
        var compared = reviewIsland !== null;
        if (compared) {
          reviewIsland = null;
          revCurrent = null;
        }
        // A rewritten plan is a new revision to compare against: the history chip arrives even if
        // the page opened before the first refine wrote one.
        if (compared || beforeRev !== nextRev) loadRevisions();
        // The revision is judged on the island this page just adopted, not on the frame that asked for
        // it: a frame a dropped stream lost, or one a catch-up refetch outran, would otherwise leave the
        // page parked for ever with every verb off (#1738).
        if (parked && revisionIsHere(next.round)) unparkAtReload = true;
        // The island's list is the plan's; this tab's holds what it has not saved. When the two
        // disagree it is because this tab wrote, so its list is the one the reader is looking at.
        notes = placedNotes(next.notes);
        if (dirty && mine.length > 0) notes = mine;
        renderAll();
        if (typing && typing.anchor !== undefined) {
          reopenComposer(composer(), typing, { saved: saved, approved: approved, closed: closed }, blocks());
        }
        // The stored draft follows the island, so a reload from here restores this tab's notes
        // rather than dropping the draft because the revision moved under it.
        saveDraft();
        setStatus(say);
      })
      .catch(function () {})
      .then(function () {
        // Both arms: a refetch that failed hands the verbs back too, because the page can be pressed
        // again — the store refuses a stale revision in its own words, and that refusal is the
        // handback this page has already learned to survive.
        if (!unparkAtReload) return;
        unparkAtReload = false;
        unpark();
      });
  }

  /**
   * The stream came back after a drop, so whatever the server sent while this page was
   * away landed nowhere: re-read the island once.
   *
   * The chip said live for the whole outage, which is a claim about a socket and not
   * about the document, so the page is the only thing that can make them agree again.
   */
  function catchUp() {
    if (saved || approved || closed) return;
    if (editingCard(planEl)) {
      setStatus("A change arrived; finish or discard the comment you are editing to see it.");
      return;
    }
    reloadIsland("Reconnected; showing the current plan.");
  }
`;
