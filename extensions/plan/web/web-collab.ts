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
   * repainting under a reader who is looking at the page. A draft in progress is
   * never thrown away; the status line says what arrived instead.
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
    if (draftTextarea(planEl)) {
      setStatus("A change arrived; finish or discard your draft to see it.");
      return;
    }
    reloadIsland(frame.kind === "plan" ? "The plan changed on disk; showing the new version." : "Updated with a new comment.");
  }

  /**
   * Re-read the island and repaint it, saying why.
   *
   * One fetch for every reason a page re-reads itself — a frame, and the re-open after a
   * dropped stream — so the one repaint and the one sentence cannot drift apart.
   */
  function reloadIsland(say) {
    fetch(window.location.pathname + window.location.search)
      .then(function (response) { return response.text(); })
      .then(function (html) {
        var parsed = new DOMParser().parseFromString(html, "text/html");
        var node = parsed.getElementById("review-data");
        if (!node || !node.textContent) return;
        var next = JSON.parse(node.textContent);
        data = next;
        annotations = Array.isArray(next.annotations) ? next.annotations.slice() : [];
        // This tab's own unsaved comments belong on top of what just arrived.
        restoreDraft();
        // The whole repaint: the frame paints the facts and the header chip itself, so
        // the one thing this page still owes the reader is why the plan changed.
        renderAll();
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
    if (draftTextarea(planEl)) {
      setStatus("A change arrived; finish or discard your draft to see it.");
      return;
    }
    reloadIsland("Reconnected; showing the current plan.");
  }
`;
