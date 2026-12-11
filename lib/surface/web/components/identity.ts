/**
 * The kit's identity and its states: the lockup and its mark, the page's title and subject, tags,
 * the live chip and its reload, and the one tone set they wear.
 *
 * A tone is a colour and nothing else — a tag, a live state and a reload all set their default at
 * single-class specificity, so the tone set sits below them on purpose: declared above, a tone lost
 * to the element's default and no page could paint a warn tag. `tone.test.ts` boots a browser and
 * reads the result rather than trusting the order.
 */
export const WEB_IDENTITY_CSS = `.bf-brand{position:relative;display:inline-flex;align-items:baseline;gap:var(--space-2);font:var(--fw-semibold) var(--fs-base) var(--font-ui);letter-spacing:-.01em;white-space:nowrap}
.bf-mark{display:inline-block;width:18px;height:18px;flex:0 0 18px;align-self:center}
.bf-mark__top{fill:var(--accent)}
.bf-mark__bottom{fill:var(--accent-alt)}
/* The mark's rule is the signature's first home: out of flow under the mark, so an identity
   row that wraps at 860 cannot stretch it into a bar beside the path. It is the brand gradient at
   the mark's own width, which is the same two ink families the rule used to draw as two hard stops. */
.bf-brand__rule{position:absolute;left:0;top:100%;margin-top:4px;width:18px;height:2px;background:var(--gradient-brand)}
/* The wordmark is the gradient clipped to the glyphs, and its colour is the fallback: a reader whose
   browser cannot clip text — or whose media dropped the gradient in media.ts — reads --text on the
   page's plane, never an empty rectangle. It wears --gradient-ink and not --gradient-brand: the
   brand's fixed cyan is 1.66:1 on a light canvas, so words take the appearance's accents and the
   drawn lines take the fixed trio. */
.bf-wordmark{color:var(--text);background:var(--gradient-ink);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.bf-title{margin:0;font-weight:var(--fw-semibold);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bf-context{font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The page's subject: the identity row's splitter, and the one label it truncates. RTL keeps the
   end of a path — the folder a reader is in — over its head, which names only the machine. */
.bf-context--subject{flex:1 1 auto;direction:rtl;text-align:left;color:var(--dim);line-height:18px}
.bf-spacer{flex:1 1 auto}
/* A tag is a glyph and a word: the glyph is a mark before the word, the tone is the word's
   colour. No rail, no box and no radius, because a box in this kit is a container or an action. */
.bf-tag{display:inline-flex;align-items:center;gap:5px;font:var(--fs-xs) var(--font-ui);color:var(--muted);white-space:nowrap}
.bf-tag__glyph{font-size:10px;line-height:1}
.bf-tag--trunc{max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* The live state and its one action: borderless, the tone is the text's colour, so a new state
   never costs a new shape. */
.bf-live,.bf-reload{display:inline-flex;align-items:center;gap:5px;border:0;background:none;padding:0;font:var(--fs-xs) var(--font-ui)}
.bf-live{color:var(--accent)}
.bf-live__glyph{font-size:9px;line-height:1}
.bf-live__text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bf-reload{appearance:none;color:var(--warn);cursor:pointer}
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
