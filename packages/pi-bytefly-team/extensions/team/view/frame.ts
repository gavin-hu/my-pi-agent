/**
 * The frame: what one snapshot does to the page, and the helpers it hands the other fragments.
 *
 * `board.render` reads what moved against the frame before it, paints the chrome, the lanes, the
 * quick-open list and the round, keeps an open record current, marks the cards that moved, and puts
 * the reader's focus back. The publications under it are the last statement of the IIFE on purpose:
 * they read values the chunks above assign, so a frame that ran them earlier would hand out
 * `undefined` for an age or a rank.
 *
 * One chunk of [`render.ts`](./render.ts)'s template, joined last, inside the same IIFE.
 */
export const FRAME_JS = String.raw`  /** Paint a whole snapshot. */
  board.render = function (view) {
    // What moved is read against the frame before this one, so a lane rebuilt here still knows
    // which of its cards a peer just wrote.
    var previous = board.view;
    board.view = view;
    board.changed = changedIds(previous, view);
    renderChrome(view);
    renderLanes(view);
    board.renderQuickOpen(view);
    board.renderTeam(view);
    // The dialog module keeps an open record current — or closes it when its card left the
    // frame — so the panel and the board cannot disagree about one card.
    board.syncDialog(view);
    // The marks are painted after the frame, not with each card: a lane is rebuilt whole
    // when its cards move, and a reader's place must survive that.
    board.markCards();
    armChanged();
    // Last, because the control it looks for is one this frame has just built.
    restoreFoldFocus();
  };

  board.el = el;
  board.chipNode = chipNode;
  board.typing = typing;
  board.drawKeyed = drawKeyed;
  board.paneHead = paneHead;
  board.kindLabel = kindLabel;
  board.ago = ago;
  board.ageWords = ageWords;
  board.findCard = findCard;
  board.drawnCards = drawnCards;
  board.rank = rank;
  board.reasonFor = reasonFor;
  // The one staleness rule, for the drawer: its signature row asks whether the sign still speaks for
  // the contract drawn above it, and a fragment below the render IIFE cannot see the splice.
  board.speaks = speaks;
  board.decisionRank = decisionRank;
  board.labelMap = labelMap;
  board.decisionTone = decisionTone;
  board.reasonTone = reasonTone;
  board.laneCount = LANE_COUNT;
  board.laneOf = laneOf;
  board.refreshAges = refreshAges;
  // The chrome's painter, for the one fact it owns that moves without a frame: the strip switches tabs.
  board.renderChrome = renderChrome;
  board.plural = plural;`;
