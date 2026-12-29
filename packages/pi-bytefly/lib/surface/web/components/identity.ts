/**
 * The kit's identity and its states: the lockup and its mark, the page's title and subject, tags,
 * the live chip and its reload, and the one tone set they wear.
 *
 * A tone is a colour and nothing else — a tag, a live state and a reload all set their default at
 * single-class specificity, so the tone set sits below them on purpose: declared above, a tone lost
 * to the element's default and no page could paint a warn tag. `tone.test.ts` boots a browser and
 * reads the result rather than trusting the order.
 */
import { coarsePointer } from "../media.ts";

export const WEB_IDENTITY_CSS = `.bf-brand{position:relative;display:inline-flex;align-items:baseline;gap:var(--space-2);font:var(--fw-semibold) var(--fs-base) var(--font-ui);letter-spacing:-.01em;white-space:nowrap}
.bf-mark{display:inline-block;width:var(--brand-mark);height:calc(var(--brand-mark)/2);flex:0 0 var(--brand-mark);align-self:center}
.bf-mark__top{fill:var(--accent)}
.bf-mark__bottom{fill:var(--signature)}
/* The mark's rule is the signature's first home: out of flow under the mark, so an identity
   row that wraps at 860 cannot stretch it into a bar beside the path. It is the brand gradient at
   the mark's own width, and both numbers are the token and the step: the 18px copy it used to
   restate was a second size that drifted from the box above it. */
.bf-brand__rule{position:absolute;inset-inline-start:0;top:100%;margin-top:var(--space-1);width:var(--brand-mark);height:2px;background:var(--gradient-brand)}
/* The wordmark is the page's own ink, and the gradient stays in the rule the reader can see whole.
   The clip it used to wear put --signature — 3.75:1 on the dark canvas, the pair tokens.ts cites
   for canvas-on-signature — through the middle of a 15px word. A logotype is exempt from 1.4.3, so
   that was never a conformance bug; it was the nameplate reading dimmer in its middle than at its
   ends, at the one size a header is read at. Two inks in the mark, three in the line under it. */
.bf-wordmark{color:var(--text)}
.bf-title{margin:0;font-weight:var(--fw-semibold);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bf-context{font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The page's subject: the identity row's splitter, and the one label it truncates. RTL keeps the
   end of a path — the folder a reader is in — over its head, which names only the machine. */
.bf-context--subject{flex:1 1 auto;direction:rtl;text-align:left;color:var(--dim);line-height:18px}
.bf-spacer{flex:1 1 auto}
/* A tag is a glyph and a word: the glyph is a mark before the word, the tone is the word's
   colour. No rail, no box and no radius, because a box in this kit is a container or an action. */
.bf-tag{display:inline-flex;align-items:center;gap:5px;font:var(--fs-xs) var(--font-ui);color:var(--muted);white-space:nowrap}
.bf-tag__glyph{font-size:var(--fs-xs);line-height:1}
.bf-tag--trunc{max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* The live state and its one action: borderless, the tone is the text's colour, so a new state
   never costs a new shape. */
.bf-live,.bf-reload{display:inline-flex;align-items:center;gap:5px;border:0;background:none;padding:0;font:var(--fs-xs) var(--font-ui)}
.bf-live{color:var(--accent)}
.bf-live__glyph{font-size:var(--fs-xs);line-height:1}
.bf-live__text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bf-reload{appearance:none;color:var(--warn);cursor:pointer;min-height:24px}
/* The reload is the smallest control a page draws — 12px of word with no padding is 14 — and it is
   the one action a stale page offers, so it takes the family's pointer floor and a finger's 44. */
${coarsePointer(".bf-reload{min-height:44px}")}
.bf-reload:hover{color:var(--warn);text-decoration:underline}
/* One tone set, worn by a tag, a row's reason, or a lane's mark: a glyph carries the state and
   the colour only agrees with it, so nothing is encoded by hue alone. It sits below the three
   rules above on purpose: a tag, a live state and the reload each set a default colour at this
   same specificity, so a tone declared before them lost to them — every tone painted its
   element's default — and a colour declared below this block wins again. The tone suite reads the
   painted colours and refuses both. */
.bf-tone--accent{color:var(--accent)}
.bf-tone--success{color:var(--success)}
.bf-tone--warn{color:var(--warn)}
.bf-tone--danger{color:var(--danger)}
.bf-tone--dim{color:var(--dim)}
.bf-tone--muted{color:var(--muted)}`;
