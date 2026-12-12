/**
 * The review page's chrome: what the page says about itself.
 *
 * It is a fragment of the same IIFE `web-client.ts` ships (`WEB_CHROME_JS` is
 * interpolated into `REVIEW_CLIENT_JS`), kept in its own module so the state
 * chip, the status line, and the reload control are read together and away from
 * the document rendering. It paints only text it was handed: the pill's shape and
 * tone are the kit's (`paintLive`), and what a state *says* is this page's own.
 */

export const WEB_CHROME_JS = String.raw`  // Set once the page has been told it is stale — by a conflict, or by a stream that has
  // gone — so a later frame cannot hide the one control that still helps.
  var needsReload = false;

  // Whether the page answered a save and is standing between rounds: the model has the comments and
  // is writing the revision this tab will read. Not settled — the stream is still the point.
  var parked = false;

  // Whether a door's request is in flight: the page has asked and the server has not answered yet.
  // The verbs are off while it is true, and nothing is settled — a failure hands them straight back
  // (#1700: a close used to settle before its POST, so a dropped request left a tab reading
  // "Closed" with the round still unanswered).
  var pending = false;

  // The state the shared stream client last reported. The states themselves are its, so this
  // page cannot disagree with the board about what a dropped stream is; the words are here.
  var liveState = "connecting";

  function setStatus(text, kind) {
    if (statusEl) paintStatus(statusEl, text, kind);
    // The header is where a reader looks for the state, not a place to announce every repaint
    // (lib/surface/web/README.md): the sentence a screen reader hears is its own quiet node, so the line
    // can stay a line that changes colour without interrupting the reader on every frame.
    if (announceEl) announceEl.textContent = text;
  }

  // Reloading is the one action a stale page has: nothing here is unsaved, so it is a
  // control rather than a confirm dialog, and it is the kit's chip rather than a button
  // this page assembles at runtime.
  function offerReload() {
    needsReload = true;
    if (reloadEl) reloadEl.hidden = false;
  }

  // The always-visible header chip: connection, comment count, and whether there are edits
  // the file does not have yet. The three settled words are this page's; the stream's four words
  // and their tones are the kit's table, so a reader sees the same ones on every served page.
  function updateState() {
    if (!stateEl) return;
    // The count is the *open* notes — what a reader is left to answer — and it says so: the one
    // tally divides the list (web-band.ts's notesTally), so this chip, the band's, the rail's fact
    // and the column's head cannot disagree about how many notes there are (#1674).
    var count = notesTally(notes).open;
    var suffix = " \u00b7 " + count + (count === 1 ? " open note" : " open notes");
    if (dirty && !saved && !approved && !closed) suffix += " \u00b7 unsaved";
    // Parked is not settled: the review is still this page's, and who has it is the one fact the
    // chip owes a reader who just pressed Save.
    if (parked && !saved && !approved && !closed) suffix += " \u00b7 with Pi";
    // A settled review says so whatever the connection is doing: settling ends the stream, and
    // none of these three is a stream state.
    var settled = approved || saved || closed;
    if (approved) paintLive(stateEl, "success", "approved" + suffix);
    // A refine ends the page without approving it, so it takes the closed flag and its own word.
    else if (refined) paintLive(stateEl, "", "refined" + suffix);
    else if (saved) paintLive(stateEl, "success", "saved" + suffix);
    else if (closed) paintLive(stateEl, "", "closed" + suffix);
    else paintLiveState(stateEl, liveState, suffix);
    // A stream that has gone is where this page stops being true, so it offers the reload
    // beside the state that says so. A conflict, which said the same thing about the file,
    // keeps offering it too.
    if (!settled && liveState === "dead") offerReload();
    else if (reloadEl && !needsReload) reloadEl.hidden = true;
  }

  /**
   * The page answered its ask and is waiting for the revision.
   *
   * The review is not over, so the chip stops saying "unsaved" and says who has it; the writes go
   * off because the plan they would land on is about to be replaced.
   */
  function markParked() {
    parked = true;
    dirty = false;
    clearDraft();
    lockActions();
    updateState();
  }

  /** The revision arrived: this is a review again, and the reader can save or approve it. */
  function unpark() {
    parked = false;
    enableActions(pageCaps());
    updateState();
  }

  /**
   * Which verbs this page may offer, read from the two facts its island carries.
   *
   * web-page.ts writes the controls and data.role/data.canApprove is what it decided them from;
   * this is that rule read again on the client, so the one place a page re-enables a verb cannot
   * disagree with the one place it draws it (#1700).
   */
  function pageCaps() {
    return { role: role, canApprove: data.canApprove === true };
  }

  /**
   * Set the four verbs' availability from the caps, and from the one fact that outranks them.
   *
   * A control the page does not hold is absent from the document, so each is guarded rather than
   * assumed. Refine is in the same row and takes the same rule: lockActions used to skip it, so a
   * parked page still offered the one verb it could not answer.
   */
  function enableActions(surface) {
    var caps = surface || pageCaps();
    var owner = caps.role === "owner";
    if (approveButton) approveButton.disabled = pending || !(owner && caps.canApprove);
    if (refineButton) refineButton.disabled = pending || caps.role === "viewer";
    if (saveButton) saveButton.disabled = pending || !owner;
    if (cancelButton) cancelButton.disabled = pending || !owner;
  }

  /** A door was pressed: the verbs go off and the status line says what is being asked. */
  function markPending(text) {
    pending = true;
    setStatus(text);
    enableActions(pageCaps());
    updateState();
  }

  /**
   * The request came back a failure: the verbs return under the caps and the sentence is the reason.
   *
   * Nothing was settled, so nothing else is touched — no draft, no stream, no flag — which is what
   * leaves the page a reader can press again.
   */
  function clearPending(say) {
    pending = false;
    if (say) setStatus(say, "error");
    enableActions(pageCaps());
    updateState();
  }

  function lockActions() {
    if (approveButton) approveButton.disabled = true;
    if (saveButton) saveButton.disabled = true;
    if (cancelButton) cancelButton.disabled = true;
    // The rail's comment controls go with them: a settled review takes no new comment, and
    // the frame renderer is the one rule that decides that, so this asks for a repaint
    // rather than removing the buttons itself.
    renderAll();
  }

  // The stream exists only to notice a closed tab. Once the review is settled it
  // has no job, and leaving it open retries a dead port until the tab closes.
  function settleStream() {
    if (stream && stream.close) { stream.close(); stream = null; }
  }
`;
