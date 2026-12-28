/**
 * The browser review client, served as `/client.js`.
 *
 * Served as one script with no build step, assembled from typed source: the element builder,
 * typing test, status paint, and JSON POST come from `lib/surface/page/client/`, and every
 * rule the page has lives in its own `web-*.ts` module, interpolated below — the outline,
 * the blocks and their navigation, the composer, the draft guard, the frame, the settlement,
 * the keymap, and the Markdown, chrome, comments, and collaboration halves.
 *
 * The page itself is three parts, and this module is the middle one: `web-state.ts` holds what
 * it reads before anyone acts — the island, the flags, the handles — and `web-boot.ts` holds
 * what it attaches and the order it starts in — the dialogs, the listeners, the stream, the
 * folds. What is left here is the composition root, deliberately: the order the fragments are
 * spliced in, one adapter per rule that names it without arguments, the one repaint, and the
 * settlement calls. None of it decides anything a test could disagree with — a rule that does
 * belongs in a module, where it can be typed and driven.
 *
 * It renders the plan from the JSON data island using DOM text nodes only — plan and comment
 * text never becomes markup — with each block's comment threads indented beneath it, code
 * highlighted by copying only `tok-*` spans through `DOMParser`, and the annotation list
 * saved back to the server.
 */

import { INLINE_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/base/markdown/inline.ts";
import { BASE_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client/base.ts";
import { RUNTIME_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client-script.ts";
import { MARKDOWN_VIEW_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { MARKDOWN_SHAPE_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts";
import { NOTE_COMPOSER_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/note/composer.ts";
import { NOTE_DRAFT_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/note/draft.ts";
import { NOTE_KEYS_MODULE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/note/keys.ts";
import { WEB_BAND_JS } from "./web-band.ts";
import { WEB_BLOCKS_JS } from "./web-blocks.ts";
import { WEB_BOOT_JS } from "./web-boot.ts";
import { WEB_CHROME_JS } from "./web-chrome.ts";
import { WEB_COLLAB_JS } from "./web-collab.ts";
import { WEB_COMMENTS_JS } from "./web-comments.ts";
import { WEB_COMPOSER_JS } from "./web-composer.ts";
import { WEB_DRAFT_JS } from "./web-draft.ts";
import { WEB_JUMP_JS } from "./web-jump.ts";
import { WEB_KEYS_JS } from "./web-keys.ts";
import { WEB_NOTE_JS } from "./web-note.ts";
import { WEB_OUTLINE_JS } from "./web-outline.ts";
import { WEB_FRAMES_JS } from "./web-payload.ts";
import { WEB_HISTORY_JS } from "./history/picker.ts";
import { WEB_PLAN_JS } from "./web-plan.ts";
import { WEB_ROW_JS } from "./web-row.ts";
import { WEB_SETTLE_JS } from "./web-settle.ts";
import { WEB_STATE_JS } from "./web-state.ts";
import { WEB_VIEWS_JS } from "./web-views.ts";

/** The prefix the kit is served under, beside the page's own script. */
export const KIT_JS_PREFIX = "/kit/";

/**
 * The kit this page imports, by the path it is served at.
 *
 * A module page has an import graph, so the kit's bodies are no longer spliced into the page's
 * closure: the router answers these four paths beside the page's own script, and the page names
 * them with a relative specifier, which is why the base a page was served under does not enter
 * into it. The table lives here rather than in a module of its own because a start pays every
 * static import of an entry, and because these are the imports two
 * lines below. `shape.js` is the document's vocabulary — the lib module it is built from is
 * `lib/surface/web/markdown.ts`, and this page reaches it statically because a served string cannot
 * import a TypeScript one.
 */
export const REVIEW_MODULE_FILES: Readonly<Record<string, string>> = {
	[`${KIT_JS_PREFIX}base.js`]: BASE_MODULE_JS,
	[`${KIT_JS_PREFIX}runtime.js`]: RUNTIME_MODULE_JS,
	[`${KIT_JS_PREFIX}inline.js`]: INLINE_MODULE_JS,
	[`${KIT_JS_PREFIX}shape.js`]: MARKDOWN_SHAPE_MODULE_JS,
	[`${KIT_JS_PREFIX}note/draft.js`]: NOTE_DRAFT_MODULE_JS,
	[`${KIT_JS_PREFIX}note/composer.js`]: NOTE_COMPOSER_MODULE_JS,
	[`${KIT_JS_PREFIX}note/keys.js`]: NOTE_KEYS_MODULE_JS,
};

/**
 * The kit the page's own module imports, as the served file spells it.
 *
 * Only the names this page calls or hands on: `typing` is passed as a value into the key table
 * rather than called here, which is exactly the kind of read a call-site scan misses. `chipNode`
 * and `next` stay inside the runtime, where `liveStream` folds through `next` and nothing outside
 * it needs either.
 */
const KIT_IMPORTS = [
	'import { pageBase } from "./kit/base.js";',
	'import { documentOf, el, framesOf, liveBind, paintLive, paintLiveState, paintStatus, postJson, liveStream, typing } from "./kit/runtime.js";',
	'import { renderInline } from "./kit/inline.js";',
	'import { shape } from "./kit/shape.js";',
	'import { checkComposerText, clipQuote, submitOnModEnter } from "./kit/note/composer.js";',
	'import { clearStoredDraft, readStoredDraft, writeStoredDraft } from "./kit/note/draft.js";',
	'import { keyRoute, peelEscape } from "./kit/note/keys.js";',
].join("\n");

/** The names the page's client scope receives from the kit imports above. */
export const KIT_BINDINGS: ReadonlySet<string> = new Set([
	"pageBase",
	"documentOf",
	"el",
	"framesOf",
	"liveBind",
	"paintLive",
	"paintLiveState",
	"paintStatus",
	"postJson",
	"liveStream",
	"typing",
	"renderInline",
	"shape",
	"checkComposerText",
	"clipQuote",
	"submitOnModEnter",
	"clearStoredDraft",
	"readStoredDraft",
	"writeStoredDraft",
	"keyRoute",
	"peelEscape",
]);

const reviewSource = String.raw`${KIT_IMPORTS}

${WEB_STATE_JS}

${WEB_OUTLINE_JS}${"\n\n"}${WEB_JUMP_JS}${"\n\n"}${WEB_VIEWS_JS}${"\n\n"}${WEB_BAND_JS}

${WEB_BLOCKS_JS}

${WEB_NOTE_JS}

${WEB_KEYS_JS}

${WEB_SETTLE_JS}

${WEB_PLAN_JS}

${WEB_COMPOSER_JS}

${WEB_DRAFT_JS}

${WEB_CHROME_JS}

${WEB_COMMENTS_JS}

${WEB_FRAMES_JS}

${WEB_HISTORY_JS}

${WEB_COLLAB_JS}

${MARKDOWN_VIEW_JS}

${WEB_ROW_JS}

  // The page's own block primitive and the walk's only policy: a block the plan spells as two cells
  // is drawn here, and everything else is the document's.
  var REVIEW_POLICY = { block: function (wrap, block) { return drawRow(wrap, block); } };

  // Review facts: the plan's step progress, and the comments per section.
  function facts() {
    renderFacts(notes, notesTally(notes), outlineItems, outlineEntries(), data.proof);
    paintBandCounts(data.steps || { done: 0, total: 0 }, notes);
    updateState();
  }

  /**
   * What the composer lifecycle reads, built where its state is.
   *
   * The bundle holds the state and the element handles; web-composer.ts holds the rules,
   * so each call hands it the things those rules ask for and nothing more.
   */
  function composer() {
    return {
      planEl: planEl,
      blockAtLine: blockAtLine,
      blockElements: blockElements,
      setActive: setActive,
      statusEl: statusEl,
      refusal: DRAFT_REFUSAL,
      settled: function () { return saved || approved || closed; },
      setStatus: setStatus,
      saveDraft: saveDraft,
      open: openComposer,
      // The three facts a keyboard door needs: where the pointer is, and what it has selected. The
      // page answers them because the geometry and the selection are the document's, not a rule's.
      selected: selectedTarget,
      reading: readingTarget,
      quoteIn: selectionIn,
    };
  }

  /** The block and island entry for one rendered block, when both halves exist. */
  function targetOf(wrap) {
    if (!wrap) return null;
    return blockAtLine(planEl, blocks(), Number(wrap.getAttribute("data-line")));
  }

  /** The block the reader's selection starts in, or null when they have not selected any words. */
  function selectedTarget() {
    var selection = window.getSelection && window.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    var node = selection.getRangeAt(0).startContainer;
    var wraps = blockElements(planEl);
    for (var i = 0; i < wraps.length; i += 1) {
      if (wraps[i].contains && wraps[i].contains(node)) return targetOf(wraps[i]);
    }
    return null;
  }

  /** The block at the reading line: where a note goes when nothing is selected. */
  function readingTarget() {
    return targetOf(blockAtReading(planEl, blocks()));
  }

  /**
   * Close the composer, for the surfaces that never see the bundle.
   *
   * The comment fragments call this while they build the form; they own the DOM, not the
   * four pieces the rule reads, so they name the action and this supplies the state.
   */
  function closeOpenComposer() {
    // The words the card was about lose their cue with it: a mark left behind would claim a card that
    // is not on the page. The painter is the comments fragment's, spliced into this one scope.
    clearAnchorMark();
    closeComposer(composer());
  }
  /**
   * What storing a draft reads of the page: the composition root hands the rule the state it owns.
   *
   * A draft is one write per add, so the adapter is built per call rather than kept.
   */
  function drafts() {
    return {
      writable: function () { return role !== "viewer" && !saved && !approved && !closed; },
      base: pageBase,
      token: function () { return token; },
      setStatus: setStatus,
      post: postJson,
    };
  }

  /**
   * What a repaint reads and changes, built where the state is.
   *
   * Reads are getters and mutations are callbacks, so the bundle keeps every variable it
   * owns and web-plan.ts holds only the shape of one frame.
   */
  function planFrame() {
    return {
      planEl: planEl,
      threadsEl: notesList,
      outlineList: outlineList,
      focused: document.activeElement,
      blocks: blocks,
      blockElements: blockElements,
      setActive: setActive,
      promise: promiseBands,
      changed: function (line) { return changedBlocks().indexOf(line) >= 0; },
      notes: function () { return notes; },
      activeIndex: function () { return activeIndex; },
      setActiveIndex: function (index) { activeIndex = index; },
      pendingQuote: function () { return pendingQuote; },
      clearPendingQuote: function () { pendingQuote = null; },
      focusAfter: function () { return pendingFocus; },
      clearFocusAfter: function () { pendingFocus = null; },
      settled: function () { return saved || approved || closed; },
      composer: composer,
      // A viewer's page has nothing to write, so no rail button is drawn at all: a control
      // that opened a composer whose note could never be saved is not omitted, it is absent.
      canComment: function () { return role !== "viewer"; },
      // The walk is the kit's, not this page's, so a frame hands it the island it draws from: a
      // block's wrapper stays this page's (its rail and its data-line live on it), and the source
      // is the island itself, which is where the server's tok-* fence HTML arrives.
      renderBlock: function (wrap, block) { renderBlock(wrap, block, data, REVIEW_POLICY); },
      renderComments: renderComments,
      renderCommentCards: renderCommentCards,
      renderUnplaced: renderUnplaced,
      selectionIn: selectionIn,
      // The composer takes one anchor object, so a frame can hand it either kind.
      open: function (wrap, block, quote) { openComposer({ wrap: wrap, block: block }, quote); },
      facts: facts,
      updateState: updateState,
    };
  }

  /**
   * Apply the current view, and say beside the switch what it hid.
   *
   * The note sits under the control the reader pressed rather than in the header: the count
   * is the one fact that undoes a filtered plan reading as a short one, so it belongs beside
   * the switch. It is rewritten from the view on every render, which is why a sentence can no
   * longer outlive the view that wrote it.
   */
  function syncView() {
    var counts = applyView(planEl, view, notesList);
    var offered = views();
    var reason = offered.indexOf("changed") < 0 ? changedUnavailable() : "";
    // The pressed segment, the one that is off, and the line under them: web-views.ts owns what
    // that means, and this passes it the state the rail reads.
    syncSwitch(viewSwitch, view, offered, viewNote(view, counts), reason);
    paintBandView((document.querySelector('[data-value][aria-pressed="true"]') || {}).textContent || null);
  }

  /**
   * The order this page's views cycle in, which is also the set it can offer.
   *
   * The Changed view needs an earlier review to compare against, and a plan whose baseline
   * carries no block marks has none: the button is off and the key skips it.
   */
  function views() {
    return data.blockMarks === true ? ["all", "changed", "comments"] : ["all", "comments"];
  }

  /**
   * What the switch says about the view it is showing.
   *
   * The sentences belong to web-note.ts, keyed by view and by which nothing the view found;
   * the one rule here is that a settled review says nothing, because the header already
   * carries how it ended.
   */
  function viewNote(name, counts) {
    if (saved || approved || closed) return "";
    return reviewNote(name, counts);
  }

  /**
   * Walk from the active block to the next one that carries a comment.
   *
   * The block order is the document's, so "next" means further down the plan, not the next
   * comment by arrival: a reader walking notes is reading the document. A filtered view can
   * hide a commented block, and a hidden one is not a place to send the reader, so the step
   * skips it the way the block walk does. Nothing repaints, so no draft is at risk.
   */
  function moveComment(delta) {
    var list = blockElements(planEl);
    var start = activeIndex >= 0 ? activeIndex : delta > 0 ? -1 : list.length;
    for (var step = start + delta; step >= 0 && step < list.length; step += delta) {
      var block = list[step];
      if (!block || block.hidden === true) continue;
      if (!commented(block)) continue;
      var next = setActive(planEl, step);
      if (next !== null) {
        activeIndex = next;
        // The note walk is the block walk: a step moves the keyboard and the spoken place with it.
        placeReader(block, next, list.length);
      }
      if (block.scrollIntoView) block.scrollIntoView({ block: "center" });
      return;
    }
  }

  /**
   * Cycle the panel's views, skipping the one this page cannot offer.
   *
   * The repaint closes the composer, so a half-written comment refuses first, the way the
   * view buttons do.
   */
  function cycleView() {
    if (confirmNoDraft()) return;
    var order = views();
    var at = order.indexOf(view);
    view = order[(at + 1) % order.length] || "all";
    renderAll();
  }

  /**
   * Repaint the page: the rail first, then the frame that reads it.
   *
   * The outline is rebuilt before the frame because both the facts and the section watch
   * read the links and the counters it makes: a live plan change that repainted only the
   * body left the sidebar listing the headings it replaced, and the comment counts went to
   * the nodes those headings were in. This is the one repaint entry — every fragment, the
   * view switch, and the boot path below come through it.
   */
  // A write asks the next frame for the card it changed; the frame clears the request.
  function requestFocus(line, index) {
    pendingFocus = { line: line, index: index };
  }

  function renderAll() {
    outlineItems = renderOutline(outlineList, outlineEntries(), function (id) {
      focusSection(planEl, id);
    });
    sectionWatch = renderPlanFrame(planFrame(), watchSections, sectionWatch);
    // The card is a layer's, not the document's: the frame rebuilt the words it points at, so it is
    // placed again from the offsets it kept rather than closed and lost.
    repositionComposer();
    // The view first: it hides the blocks and the diff halves the reader is not shown, and a pad
    // measured against them would draw every card on a page that is not on screen. The column is a
    // distance in what the reader sees, so the filter owns the layout before the ruler does.
    syncView();
    // The column: its distances, then the position the plan's scroll picks. The frame rebuilt the
    // threads, so both are owed after it — the drive reads what the measure wrote.
    measurePads(planEl, notesList);
    syncColumn(planEl, notesList);
  }

  // Save, approve, and post share the same POST shape; what differs is whether
  // the review settles. Only the owner's save and approve resolve the session,
  // so only their callback marks the page terminal. A reviewer posts only their
  // own comments, so a page showing everyone's cannot re-post another writer's.
  // A composer holds text the page has not committed, so the ways off the page
  // refuse while it does: leaving would drop what the reviewer typed.
  /** The ways off the page refuse while a comment is half-written; this says so once. */
  function confirmNoDraft() {
    return guardDraft(planEl, statusEl, DRAFT_REFUSAL, paintStatus);
  }

  /**
   * What the settlement reads and changes, built where the state is.
   *
   * The flags live here, the buttons live here, the stream lives here; web-settle.ts owns
   * the rules about them and reports each change through these callbacks.
   */
  function settlement() {
    return {
      token: function () { return token; },
      base: pageBase,
      role: function () { return role; },
      // The whole list the page holds: a save makes the plan's notes exactly this, so a note the
      // reader deleted here is deleted there.
      notes: function () { return notes; },
      islandNotes: function () { return placedNotes(data.notes); },
      // The island's own revision: the server writes only into the plan this page read.
      rev: function () { return typeof data.rev === "string" ? data.rev : ""; },
      settled: function () { return saved || approved || closed; },
      setStatus: setStatus,
      // A parking door's success lands on the door: the chip has the turn, the door has the proof.
      confirm: confirmDoor,
      // Both islands are in this page's hands, so a conflict is answered by re-reading and carrying
      // the draft onto the revision that landed, not by disabling the writes.
      reload: function (say) { reloadIsland(say); },
      clearDraft: clearDraft,
      markClean: function () { dirty = false; },
      markParked: markParked,
      markSettled: function (kind) {
        if (kind === "saved") saved = true;
        else if (kind === "approved") approved = true;
        else closed = true;
        // Settling changes what the rail offers as well as what the row's verbs do: the frame renderer
        // reads settled(), so the repaint goes with the flags and the verbs follow the same fact.
        syncActions();
        renderAll();
      },
      // The turn's three facts, as the settlement asks them: one request in flight, one round that went
      // back to Pi, one review over. ask and handBack bracket a door's press.
      asking: function () { return asking; },
      parked: function () { return parked; },
      ask: ask,
      handBack: handBack,
      settleStream: settleStream,
      updateState: updateState,
      confirmNoDraft: confirmNoDraft,
      post: postJson,
      send: function (url) { return fetch(url, { method: "POST" }); },
      planMoved: PLAN_MOVED,
    };
  }

  function save() {
    saveReview(settlement());
  }

  function approve() {
    approveReview(settlement());
  }

  // The dialog's submit, and the fallback a page without the dialog script takes: one direction for
  // the whole plan, posted beside the notes the reader already wrote.
  function postRefine(words) {
    refineReview(settlement(), String(words === undefined ? "" : words));
  }

  function cancel() {
    cancelReview(settlement());
  }

${WEB_BOOT_JS}
`;

/**
 * The page's client, as the browser receives it: one ES module, the kit imported above it.
 *
 * A module is deferred by definition and evaluated once, in its own scope — the scope the IIFE
 * used to be — so the page's fragments still share one namespace and no fragment declares what
 * another reads. What changed is where the kit comes from: three imports the browser fetches
 * rather than three bodies pasted into this text.
 */
export const REVIEW_CLIENT_JS = reviewSource;
