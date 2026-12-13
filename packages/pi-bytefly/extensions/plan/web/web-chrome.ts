/**
 * The review page's chrome: what the page says about itself.
 *
 * It is a fragment of the same IIFE `web-client.ts` ships (`WEB_CHROME_JS` is
 * interpolated into `REVIEW_CLIENT_JS`), kept in its own module so the state
 * chip, the status line, and the reload control are read together and away from
 * the document rendering. It paints only text it was handed: the pill's shape and
 * tone are the kit's (`paintLive`), the ring it wears while a round is Pi's is the kit's
 * too (`components/turn.ts`), and what a state *says* is this page's own.
 *
 * It also owns the turn's three facts — a request in flight, a round that went back to
 * Pi, a review that ended — because every one of them is a reader's verbs going off or
 * coming back together, and one function writes all four of them.
 */

export const WEB_CHROME_JS = String.raw`  // Set once the page has been told it is stale — by a conflict, or by a stream that has
  // gone — so a later frame cannot hide the one control that still helps.
  var needsReload = false;

  // Whether the page answered a save and is standing between rounds: the model has the comments and
  // is writing the revision this tab will read. Not settled — the stream is still the point.
  var parked = false;

  // The round this page parked on, captured when the ask was answered rather than read back from the
  // island: a refetch replaces data.round, and a page that compared a frame against the newer number
  // would call its own answer "nothing new" and stay parked for ever (#1738).
  var parkedRound = -1;

  // Whether the revision has landed and the island carrying it is being adopted: the verbs are handed
  // back with the island, never on the frame before it.
  var unparkAtReload = false;

  // Whether a door's request is in flight: the page has asked and the server has not answered yet.
  //
  // One of the three facts a verb asks (settled, asking, parked). It is the request's, not the
  // turn's: a save that answers parks the page and clears this, or every verb below comes back
  // disabled once the revision arrives — the latch #1738 found behind "Approve stopped working".
  var asking = false;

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

  // The always-visible header chip: whose the turn is, and how many of the plan's notes are open.
  // The three settled words are this page's; the stream's four words and their tones are the kit's
  // table, so a reader sees the same ones on every served page.
  function updateState() {
    if (!stateEl) return;
    // The count is the *open* notes — what a reader is left to answer — and it says so: the one
    // tally divides the list (web-band.ts's notesTally), so this chip, the band's, the rail's fact
    // and the column's head cannot disagree about how many notes there are (#1674).
    var count = notesTally(notes).open;
    var suffix = " \u00b7 " + count + (count === 1 ? " open note" : " open notes");
    // A settled review says so whatever the connection is doing: settling ends the stream, and
    // none of these three is a stream state.
    var settled = approved || saved || closed;
    // This tab's unsent notes are the *door's* fact, not the chip's: the chip names the turn, and the
    // count beside it is the plan's list. A dot on the Save control says "something here is not
    // filed" where a reader would press to file it, and the sentence behind the mark is the
    // button's own description — so nothing is encoded by the dot alone (#1739).
    var dot = saveButton && saveButton.querySelector ? saveButton.querySelector(".review-save__dot") : null;
    if (dot) dot.hidden = !dirty || settled;
    // Parked is not settled: the round went back to Pi (a save, a refine) and the page stays for the
    // revision. The word is "working" because that is what the reader is owed — the terminal has the
    // round, and this page is what follows it (891858).
    var parkedNow = parked && !settled;
    if (approved) paintLive(stateEl, "success", "approved" + suffix);
    else if (saved) paintLive(stateEl, "success", "saved" + suffix);
    else if (closed) paintLive(stateEl, "", "closed" + suffix);
    else if (parkedNow) paintLive(stateEl, "accent", "working \u00b7 with Pi" + suffix);
    else paintLiveState(stateEl, liveState, suffix);
    // The round is Pi's and this page can still be told the revision: the kit's ring turns in the chip's
    // own mark slot, from the same boolean as the word. A stream that has gone keeps the word and loses
    // the motion, because a mark turning over a page that can no longer hear the answer is motion that
    // lies.
    var working = parkedNow && liveState !== "dead";
    var spin = stateEl.querySelector ? stateEl.querySelector(".bf-spin") : null;
    if (spin && spin.classList) spin.classList.toggle("bf-spin--on", working);
    // A stream that has gone is where this page stops being true, so it offers the reload
    // beside the state that says so. A conflict, which said the same thing about the file,
    // keeps offering it too.
    if (!settled && liveState === "dead") offerReload();
    else if (reloadEl && !needsReload) reloadEl.hidden = true;
  }

  /**
   * The page answered its ask and is waiting for the revision.
   *
   * The review is not over, so the chip says who has it; the writes go off because the plan they
   * would land on is about to be replaced. The ask is over either way, so
   * the in-flight flag clears here: what is true now is that the turn is Pi's (#1738).
   */
  function markParked() {
    parked = true;
    // The round the frame has to beat, read while the island is still this page's.
    parkedRound = currentRound();
    asking = false;
    dirty = false;
    clearDraft();
    syncActions();
    updateState();
  }

  /** Whether the revision this page asked for has landed: the round moved past the one it parked on. */
  function revisionIsHere(round) {
    return typeof round === "number" && round > parkedRound;
  }

  /**
   * The revision arrived: this is a review again, and the reader can save or approve it.
   *
   * Called with the island in hand, never on the frame alone: every verb posts the revision this page
   * renders, so a verb handed back before the new island lands would post the old one and the store
   * would refuse it — the 409 that made a returned turn look like a dead page (#1738).
   */
  function unpark() {
    parked = false;
    parkedRound = -1;
    syncActions();
    updateState();
  }

  /**
   * Set the four verbs from the caps and the turn's three facts, in the one place any of them is
   * written.
   *
   * asking and parked are both "not the reader's turn" and are different facts: a request in
   * flight, and a round that went back to Pi. The caps decide the rest — an owner may save, only a
   * review that may approve offers Approve, a viewer's page holds neither control. parked takes the
   * three dispositions and leaves Back alone: a round that never returns must not take the reader's
   * one door with it (891858).
   *
   * A control the page does not hold is absent from the document, so each is guarded rather than
   * assumed.
   */
  function syncActions() {
    var owner = role === "owner";
    var busy = asking || parked;
    if (approveButton) approveButton.disabled = busy || !(owner && data.canApprove === true);
    if (refineButton) refineButton.disabled = busy || role === "viewer";
    if (saveButton) saveButton.disabled = busy || !owner;
    if (cancelButton) cancelButton.disabled = asking || !owner;
    paintDoors();
  }

  // A parking door's own word, and the outcome it shows for a moment after the round goes to Pi.
  //
  // The clean label is read once from the word the page served it in, so a door returns to the page's
  // language rather than to a string this bundle repeats — a zh page confirms in zh, and the door
  // never learns a second name. A page with no Refine control (a viewer) simply paints nothing.
  var DOOR_WORDS_MS = 2500;
  var doorNames = ["save", "refine"];
  var doorClean = { save: "", refine: "" };
  var doorShown = { save: "", refine: "" };
  var doorTimer = 0;

  function doorWord(name) {
    var button = name === "refine" ? refineButton : saveButton;
    return button && button.querySelector ? button.querySelector(".review-door__word") : null;
  }

  function paintDoors() {
    for (var i = 0; i < doorNames.length; i += 1) {
      var word = doorWord(doorNames[i]);
      if (word) word.textContent = doorShown[doorNames[i]] || doorClean[doorNames[i]];
    }
  }

  // The words the page served those doors in, captured before anything can repaint them.
  for (var d = 0; d < doorNames.length; d += 1) {
    var served = doorWord(doorNames[d]);
    if (served) doorClean[doorNames[d]] = served.textContent || "";
  }

  /**
   * A parking door landed: it says its own outcome for a moment, and the server's sentence rides its
   * tooltip and the announce region.
   *
   * The line stays quiet, because a success is not a state: the chip has already turned to
   * working-with-Pi, and the reader's question ("did mine land?") is asked and answered on the
   * control they pressed. The word expires, because a confirmation nobody asked for must not outlive
   * its press — the same rule the note undo follows on this page (web-comments.ts).
   */
  function confirmDoor(name, sentence) {
    var button = name === "refine" ? refineButton : saveButton;
    var word = doorWord(name);
    if (!button || !word || !doorClean[name]) return;
    doorShown[name] = doorClean[name] + " \u2713";
    paintDoors();
    button.title = sentence;
    // The ask this door painted ("Saving…") is not a state the page still has: the door that answered
    // owns the sentence now, and the line is left empty rather than holding the request it sent.
    setStatus("");
    if (announceEl) announceEl.textContent = sentence;
    if (doorTimer) window.clearTimeout(doorTimer);
    doorTimer = window.setTimeout(function () {
      doorTimer = 0;
      doorShown[name] = "";
      paintDoors();
    }, DOOR_WORDS_MS);
  }

  /** A door was pressed: the verbs go off and the status line says what is being asked. */
  function ask(text) {
    asking = true;
    setStatus(text);
    syncActions();
    updateState();
  }

  /**
   * The ask is over, whichever way it went: the verbs come back under the caps, and the sentence is the
   * reason when there is one.
   *
   * One handback for every outcome — a refusal, a conflict, a success — because a page that leaves a
   * verb off is a page a reader cannot act on. It used to be the failure path's alone, so a refused
   * request returned the verbs and a successful one took them away for good (#1738).
   */
  function handBack(say) {
    asking = false;
    if (say) setStatus(say, "error");
    syncActions();
    updateState();
  }

  // The stream exists only to notice a closed tab. Once the review is settled it
  // has no job, and leaving it open retries a dead port until the tab closes.
  function settleStream() {
    if (stream && stream.close) { stream.close(); stream = null; }
  }
`;
