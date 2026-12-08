/**
 * The review's stream half: what another writer's change does to this page, and what a
 * stream that came back owes it.
 *
 * A fragment of the same IIFE `web-client.ts` ships (`WEB_COLLAB_JS` is
 * interpolated into `REVIEW_CLIENT_JS`), kept apart so the stream-driven refetch is
 * read on its own. It owns no state of its own: it reads the page's `data`,
 * `annotations` and `role`, and calls the page's own `renderAll` / `setStatus` /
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
      lockActions();
      setStatus("The review is closed.", "info");
      updateState();
      return;
    }
    if (saved || approved || closed) return;
    // The frame's own news: a plan this page already renders, or a count it already lists.
    if (!frameIsNews(frame, { rev: typeof data.rev === "string" ? data.rev : "", count: annotations.length })) return;
    var say = frame.kind === "plan" ? "The plan changed on disk; showing the new version." : "Updated with a new comment.";
    // A page waiting on its own save has one question left: has the revision it asked for arrived?
    // A comment frame is not it — those are the notes this page just sent.
    if (parked) {
      if (frame.kind !== "plan") return;
      unpark();
      say = "The revision is here; read it, then save or approve.";
    }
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
   * What this tab has not saved travels with it. The island it was showing is still in hand when
   * the next one arrives, so every unsaved note and the open composer are carried onto the block
   * whose words they were written against, and a note whose block moved is marked. A reader never
   * trades a sentence they wrote for a newer plan.
   */
  function reloadIsland(say) {
    // The island as this page shows it, read before anything replaces it: the carry needs the
    // blocks and the notes as they were, which is the half only this side has.
    var before = { blocks: blocks(), annotations: annotations };
    var mineNotes = fieldNotes.filter(isMineNote);
    var typing = captureComposer(planEl);
    // The composer's place rides the carry as a note with no words: what the page needs back is
    // where its anchor went, and the field itself is the one the arriving island draws.
    var place = typing && typing.anchor !== undefined ? [{ anchor: typing.anchor }] : [];
    fetch(window.location.pathname + window.location.search)
      .then(function (response) { return response.text(); })
      .then(function (html) {
        var parsed = new DOMParser().parseFromString(html, "text/html");
        var node = parsed.getElementById("review-data");
        if (!node || !node.textContent) return;
        var next = JSON.parse(node.textContent);
        var arrived = Array.isArray(next.blocks) ? next.blocks : [];
        var carried = carryNotes(before.blocks, arrived, before.annotations.filter(isMine).concat(place));
        var mine = carried.slice(0, carried.length - place.length);
        data = next;
        annotations = Array.isArray(next.annotations) ? next.annotations.slice() : [];
        // This tab's own unsaved comments sit on top of what just arrived.
        if (mine.length > 0) {
          annotations = annotations.filter(function (annotation) { return !isMine(annotation); }).concat(mine);
          dirty = true;
        }
        fieldNotes = (Array.isArray(next.fieldNotes) ? next.fieldNotes : []).filter(function (note) { return !isMineNote(note); }).concat(mineNotes);
        if (mineNotes.length > 0) dirty = true;
        renderAll();
        if (typing) {
          reopenComposer(composer(), {
            anchor: place.length > 0 ? carried[carried.length - 1].anchor : undefined,
            field: typing.field,
            index: typing.index,
            quote: typing.quote,
            text: typing.text,
            caret: typing.caret
          }, { saved: saved, approved: approved, closed: closed }, blocks());
        }
        // The stored draft follows the island, so a reload from here restores the carried notes
        // rather than dropping the draft because the revision moved under it.
        saveDraft();
        setStatus(say);
      })
      .catch(function () {});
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
