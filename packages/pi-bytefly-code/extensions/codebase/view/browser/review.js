import { pageBase } from "./kit/base.js";
import { el, getJson, liveBind, liveStream, postJson, typing } from "./kit/runtime.js";
import { codeWrap } from "./kit/code.js";
import { keyAction } from "./kit/keys.js";
import { fileState, railNoteText, splitPath, stateWord } from "./kit/labels.js";
import { syncSide } from "./kit/side.js";
import { pathRef, plural } from "./kit/text.js";
import { checkComposerText, clipQuote, submitOnModEnter } from "./kit/note/composer.js";
import { clearStoredDraft, mintDraftId, readStoredDraft, writeStoredDraft } from "./kit/note/draft.js";
import { keyRoute, peelEscape } from "./kit/note/keys.js";

var root = document.getElementById("rv-data");
if (!root) throw new Error("review: missing #rv-data island");
var data = JSON.parse(root.textContent || "{}");
var base = data.base || pageBase();
var token = data.token || "";
var rev = data.rev || "";
// The state the fragments share. cursor, anchor and currentFile are the place's —
// which row the keys act on, and which file the rail marks and the spy writes; DRAFT_KEY is
// the comments'; base, data, token, rev and toastTimer are the page's, read by both.
var DRAFT_KEY = "rv-review-drafts";
var PAGE_KEYS = __KEY_ROWS__;
var BROWSE_HREF = __BROWSE_HREF__;
var liveBadge = liveBind(document, {
	chip: "rv-live",
	reload: "reload-hint",
	settled: function () { return ctx.liveSettled; },
	words: function () {
		if (!ctx.liveSettled) return null;
		return { tone: "muted", label: "review closed", title: "This review ended — run /review to open another" };
	},
});

__STATE__
__DRAFTS__
__COMMENTS__
__COMPOSER__
__REVEAL__
__VIEWFILE__
__PLACE__
__FILTER__
__KEYS__
__LIVE__

/**
 * The one context every fragment reads the page through: shared state, page facts, kit helpers,
 * and sibling capabilities bound to this same context. A fragment receives it directly; there is
 * no per-capability adapter and no second copy of a mutable value.
 */
function bound(fn) {
	return function () {
		return fn.apply(null, [ctx].concat(Array.prototype.slice.call(arguments)));
	};
}

var ctx = {
	doc: document,
	win: window,
	data: data,
	base: base,
	pageBase: pageBase(),
	token: token,
	rev: rev,
	DRAFT_KEY: DRAFT_KEY,
	keyRows: PAGE_KEYS,
	browseHref: BROWSE_HREF,
	live: liveBadge,
	cursor: null,
	anchor: null,
	currentFile: null,
	restoring: true,
	expectedScroll: null,
	spyFrame: 0,
	viewFileSeeds: {},
	anchorNumber: null,
	anchorRow: null,
	headObserver: null,
	unplaceableComments: [],
	unplaceableDrafts: [],
	livePending: null,
	liveSettled: false,
	toastTimer: 0,
	byId: byId,
	nodeList: nodeList,
	sections: sections,
	sectionFor: sectionFor,
	railFor: railFor,
	rowFor: rowFor,
	draftsOf: draftsOf,
	reviewedSet: reviewedSet,
	commentsFor: commentsFor,
	commentBody: commentBody,
	pageStateOf: pageStateOf,
	railNote: railNote,
	excerpt: excerpt,
	rowAnchor: rowAnchor,
	numberedRows: numberedRows,
	rowText: rowText,
	visibleFiles: visibleFiles,
	rowAtCursor: rowAtCursor,
	fileState: fileState,
	railNoteText: railNoteText,
	splitPath: splitPath,
	stateWord: stateWord,
	pathRef: pathRef,
	plural: plural,
	composerAt: composerAt,
	composerSpan: composerSpan,
	readStoredDraft: readStoredDraft,
	writeStoredDraft: writeStoredDraft,
	clearStoredDraft: clearStoredDraft,
	mintDraftId: mintDraftId,
	checkComposerText: checkComposerText,
	submitOnModEnter: submitOnModEnter,
	clipQuote: clipQuote,
	readingLine: readingLine,
	pressView: pressView,
	typing: typing,
	keyAction: keyAction,
	keyRoute: keyRoute,
	peelEscape: peelEscape,
	el: el,
	postJson: postJson,
	getJson: getJson,
	liveStream: liveStream,
	syncSide: syncSide,
	codeWrap: codeWrap,
	setTimer: function (callback, ms) { return setTimeout(callback, ms); },
	clearTimer: function (id) { clearTimeout(id); },
	now: function () { return Date.now(); },
	random: function () { return Math.random(); },
	isSendOpen: function () { return !!(window.rvSend && window.rvSend.isOpen()); },
	createResizeObserver: function (handler) {
		if (typeof ResizeObserver === "undefined") return null;
		return new ResizeObserver(handler);
	},
	revealReload: function () { liveBadge.stale(); },
	adoptReview: function (review) { adopt(ctx, { body: { review: review } }); },
	barClearance: bound(barClearance),
	paintRail: bound(paintRail),
	cursorAnchor: bound(cursorAnchor),
	composer: bound(composer),
	paintSend: bound(paintSend),
	paintSendList: bound(paintSendList),
	paintOrphans: bound(paintOrphans),
	liveFlush: bound(liveFlush),
	toast: bound(toast),
	focusCursor: bound(focusCursor),
	filtered: bound(filtered),
	measureHeads: bound(measureHeads),
	paintProgress: bound(paintProgress),
	pressComposer: bound(pressComposer),
	discardDraft: bound(discardDraft),
	forgetDraft: bound(forgetDraft),
	closeComposer: bound(closeComposer),
	addComment: bound(addComment),
	post: bound(post),
	staleCheck: bound(staleCheck),
	paintSelection: bound(paintSelection),
	paintThreads: bound(paintThreads),
	paintChrome: bound(paintChrome),
	selectionSpan: bound(selectionSpan),
	typedComposers: bound(typedComposers),
	storedDrafts: bound(storedDrafts),
	newDraftId: bound(newDraftId),
	keepDraft: bound(keepDraft),
	cancelComposer: bound(cancelComposer),
	keepTyping: bound(keepTyping),
	reveal: bound(reveal),
	syncViewFile: bound(syncViewFile),
	fitTail: bound(fitTail),
	cursorRow: bound(cursorRow),
	placeCursor: bound(placeCursor),
	markReviewed: bound(markReviewed),
	writePlace: bound(writePlace),
	followCursor: bound(followCursor),
	moveCursor: bound(moveCursor),
	moveHunk: bound(moveHunk),
	clearSelection: bound(clearSelection),
	commentOnSelection: bound(commentOnSelection),
	openSend: bound(openSend),
	closeSend: bound(closeSend),
	sendNow: bound(sendNow),
	clearFilter: bound(clearFilter),
};

landWholeLine(ctx);
wireKeys(ctx);
startLive(ctx);

// The file the reader is in starts as the one the server marked current.
var startRail =
	nodeList(document, ".cb-rail-row").filter(function (row) { return row.getAttribute("aria-current") === "true"; })[0] ||
	nodeList(document, ".cb-rail-row")[0];
if (startRail) ctx.currentFile = startRail.getAttribute("data-path");
measureHeads(ctx);
observeHeads(ctx);
paintThreads(ctx);
paintChrome(ctx);
// Drafts before the place: a restored composer is height above the line the hash names, and the
// reveal measures the viewport it lands in — restoring afterwards would scroll to where the line
// was before the box opened.
restoreDrafts(ctx);
fitTail(ctx);
restorePlace(ctx);
// The view this page is, so the landing re-opens it after a key switch as well as a click (#1640).
try { localStorage.setItem(__VIEW_STORE__, "review"); } catch (error) { /* storage refused: the page still reads */ }
var reviewMain = document.getElementById("rv-main");
if (reviewMain) reviewMain.addEventListener("scroll", function () { onScroll(ctx); }, { passive: true });
window.addEventListener("resize", function () { remeasure(ctx); });
// A hash-only navigation does not reload, and the fragment names no element: without this the
// browser has nothing to scroll to and the reader stays where they were.
window.addEventListener("hashchange", function () { restorePlace(ctx); });
__THEME_TOGGLE__
__SEND_DIALOG__
__KEYS_DIALOG__
