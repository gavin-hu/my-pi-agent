/**
 * The kit's turn mark: the ring a page draws while a session is inside a round with something of the
 * reader's in hand — a card a peer is working, a plan Pi is revising.
 *
 * One component with two facts, and no knowledge of either host. The host says *whose* turn it is with
 * a tone, because the ring's ink is `currentColor`: `bf-tone--success` beside a card's holder, the
 * accent a live chip already wears. The host says *that* the turn is on with `--on`. Both are
 * one-word claims, so a third surface that needs the mark states the same two things rather than
 * drawing a second ring.
 *
 * The box is reserved in both states, so a turn starting never moves the word beside it. A reader who
 * asked for less motion still gets the fact: the arc closes into a ring, which states a turn without
 * moving and cannot be read as a filled presence dot at the same size. Paper is a snapshot, so the
 * mark goes with the motion.
 *
 * It was the team page's, drawn at the document as `.board-row__spin` beside a sheet it did not
 * belong to, and invisible to every other page. #1738 moved it here when the plan review needed the
 * same mark, and the move is what lets one `--on` mean one thing on two pages.
 */
import { reducedMotion } from "../media.ts";

export const WEB_TURN_CSS = `.bf-spin{flex:0 0 auto;align-self:center;inline-size:8px;block-size:8px;border-radius:50%;border:1.5px solid transparent;border-top-color:currentColor;visibility:hidden}
.bf-spin--on{visibility:visible;animation:turn-rotate var(--motion-turn) linear infinite}
/* An unprefixed name on purpose: a page's own sheet is inlined in its document, and a bf- word in it
   reads as a class the page emits (test/web-page.test.ts and test/web-classes.test.ts both scan the
   served text). A keyframes name is global, so the only cost is a name no other rule may take. */
@keyframes turn-rotate{to{transform:rotate(360deg)}}
/* A reader who asked for less motion keeps the fact and loses the movement: the arc closes. */
${reducedMotion(".bf-spin--on{animation:none;border-color:currentColor}")}
@media print{.bf-spin{display:none}}
/* The live chip's own mark: the word says what is happening and the ring draws it in the slot the
   resting glyph keeps. The part is absent until the turn is on, because at rest the chip's line
   carries one mark and every served page pays that width for it. */
.bf-live__spin{display:none}
.bf-live:has(.bf-spin--on) .bf-live__spin{display:inline-block}
.bf-live:has(.bf-spin--on) .bf-live__glyph{display:none}`;
