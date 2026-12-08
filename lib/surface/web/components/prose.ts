/**
 * The document: a Markdown body in the UI face, with rule-only structure, one reading measure for
 * prose and a wider column for data.
 *
 * The ladder is six steps and one rule: every level changes size *and* weight, no level reads
 * quieter than the one beneath it, and nothing falls under `--fs-xs`. Before this, h1–h3 were set
 * and h4–h6 returned to the user agent's (1em bold, .83em, .67em), so a README's third heading was
 * louder than its second and its fifth was 10px.
 *
 * Two widths, because a document holds two kinds of thing: a sentence is read at the prose measure,
 * while a table, a fence or a claim/proof row is data a reader compares column to column and may
 * take the whole column the page gives it.
 *
 * The task checkbox is drawn rather than left native: a disabled native checkbox is UA gray in both
 * themes, so the done state could not carry the success colour — and its tick is `--tick`, stroke in
 * the appearance's own canvas, because a literal white on dark's success green is 2.54:1.
 */
export const WEB_PROSE_CSS = `/* The document is prose in the UI face: sans headings with a weight step instead of a rail glyph
   and rule-only rows. The measure is on the blocks, not on this box: a box with a max-width centres
   the text but cannot let a table past it. */
.bf-md{min-width:0;min-height:0;overflow:auto;padding:6px var(--space-5) var(--space-5);line-height:var(--lh-relaxed);overflow-wrap:anywhere}
.bf-md>*:first-child{margin-top:0}
/* Text reads at the prose measure; data may take the wide column. Where a block sits on that width
   is the page's own choice — the margins here are the kit's default (centred) — and a page that
   hands its document a column takes the rules below, which centre the prose on the page's own
   measure and let a fence or a table span the column instead. What the kit must not do is let the
   margin rules below reset the inline pair, which is why they are written as margin-block. */
.bf-md>*{max-width:var(--measure-prose);margin-inline:auto}
/* A page's document column (the frame's) centres its prose and spans it with the data: a paragraph,
   a bullet's text and a heading share one centred edge at the page's own measure, while a fence, a
   table or a claim/proof row takes the column's whole width — so the fence's plane reaches the
   card's gutter and its ink keeps the inset that starts it where the code above it starts.
   The data blocks state their margin because the rule under this one no longer sets one for them.
   That rule is a written-out list and never :is(): :is() takes its most specific argument, and
   .md-table-frame is a class, so a :is() here would outrank the fence's bleed rule below whatever
   the order — and the ink would leave the edge it is supposed to start on (card 1495). */
.bf-pane__column .bf-md>:is(p,ul,ol,blockquote,h1,h2,h3,h4,h5,h6,figure,hr,details){margin-inline:auto;max-width:var(--prose-cap,32rem)}
.bf-pane__column .bf-md>pre,.bf-pane__column .bf-md>.md-table-frame,.bf-pane__column .bf-md>table,.bf-pane__column .bf-md>.bf-row{margin-inline:0;max-width:none}
.bf-md>.md-table-frame,.bf-md>.bf-row,.bf-md>pre{max-width:var(--measure-wide)}
.bf-md h1,.bf-md h2,.bf-md h3,.bf-md h4,.bf-md h5,.bf-md h6{margin-block:1.2em .5em;font-family:var(--font-ui);letter-spacing:-.01em;line-height:var(--lh-tight)}
.bf-md h1{font-size:1.5em;font-weight:var(--fw-semibold)}
.bf-md h2{font-size:1.25em;font-weight:var(--fw-semibold)}
.bf-md h3{font-size:1.1em;font-weight:var(--fw-semibold)}
.bf-md h4{font-size:1em;font-weight:var(--fw-semibold)}
.bf-md h5{font-size:.95em;font-weight:var(--fw-semibold);color:var(--muted)}
.bf-md h6{font-size:.9em;font-weight:var(--fw-medium);color:var(--muted)}
.bf-md p,.bf-md ul,.bf-md ol,.bf-md blockquote,.bf-md table,.bf-md pre{margin-block:0 1em}
/* A bullet hangs in the gutter rather than indenting its text: a list item then starts on the same
   vertical as the paragraph above it, which is the edge a reader follows down the page. */
.bf-md ul,.bf-md ol{padding-left:0}
/* A paragraph that opens on a code span starts on the prose edge too, not 5px into it. */
.bf-md p>code:first-child{padding-left:0}
.bf-md li{margin:.25em 0}
.bf-md li>ul,.bf-md li>ol{margin:.25em 0 0}
.bf-md code{font-family:var(--font-mono);font-size:.9em;background:var(--md-code);padding:.1em .35em}
/* A fence's row folds at its spaces: a long command, a path, or a table drawn in a fence reads to
   the card's edge and continues on the next line, where before it left the reader scrolling a box
   with no visible end. The overflow stays for the row that has no space in it at all — it has
   nowhere to fold, so it is scrolled rather than cut — and overflow-wrap:normal is what keeps that
   promise, because the document's own overflow-wrap:anywhere is inherited into the fence and would
   otherwise break a token mid-way. */
/* The frame hangs into the gutter by its own inset — 2px of rule and 16px of padding — so its code
   starts on the column's left edge with the paragraph above it: the plane is what bleeds, not the
   ink. Its selector repeats the column's, because that rule's margin-inline:0 would otherwise win
   the inset back on a fence that is the column's direct child; the frame's own declarations are the
   rule below, untouched. The host must leave it the room (a 2rem article gutter or a 34px block one
   does); print has no gutter to hang into, so the reset keeps a printed fence on the paper's edge. */
.bf-md pre,.bf-pane__column .bf-md>pre{margin-left:calc(-2px - var(--space-4))}
@media print{.bf-md pre,.bf-pane__column .bf-md>pre{margin-left:0}}
.bf-md pre{border:0;border-left:2px solid var(--border);padding:var(--space-3) var(--space-4);overflow:auto;overflow-wrap:normal;white-space:pre-wrap;background:var(--md-code);font:var(--fs-code)/1.55 var(--font-mono);tab-size:4}
.bf-md pre code{background:none;padding:0}
.bf-md blockquote{margin-left:0;padding-left:1em;border-left:2px solid var(--dim);color:var(--muted)}
.bf-md a{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px;text-decoration-color:var(--border-strong)}
.bf-md a:hover{text-decoration-color:var(--accent)}
.bf-md li.task{list-style:none;margin-left:-1.2em}
/* The boxes are drawn rather than left native: a disabled native checkbox is UA
   gray in both themes, so the done state could not carry the success colour. */
.bf-md .md-check{appearance:none;-webkit-appearance:none;width:13px;height:13px;margin:0 6px 0 0;border:1px solid var(--border-strong);border-radius:1px;background:var(--canvas);vertical-align:-2px}
.bf-md .md-check:checked{border-color:var(--success);background:var(--success) var(--tick) center/11px 11px no-repeat}
.bf-md .md-check:disabled{opacity:1}
.bf-md table{margin:0;border-collapse:collapse;table-layout:auto;width:100%;font-size:var(--fs-sm)}
.bf-md .md-table-frame{position:relative;container-type:inline-size}
/* A table wider than the pane scrolls, and an overlay scrollbar is invisible until it moves: the
   frame fades both edges from its own plane until the last column is reached. Local covers with
   scroll-attached shadows is the whole mechanism — no client watches a scroll box, and --md-plane
   is the property a page sets to say what its document sits on. */
.bf-md .md-table-wrap{overflow-x:auto;margin:0 0 1em;background-image:linear-gradient(to right,var(--md-plane) 40%,transparent),linear-gradient(to left,var(--md-plane) 40%,transparent),radial-gradient(farthest-side at 0 50%,var(--border),transparent),radial-gradient(farthest-side at 100% 50%,var(--border),transparent);background-position:0 0,100% 0,0 0,100% 0;background-repeat:no-repeat;background-size:28px 100%,28px 100%,14px 100%,14px 100%;background-attachment:local,local,scroll,scroll}
/* Auto layout gives the prose cell whatever an unbreakable code span leaves, so in a narrow pane a
   ten-row table becomes a 2000px strip of one word per line. The floor makes the table wider than
   the pane instead, and the wrapper scrolls it; a table that still fits is left alone. */
@container (max-width:600px){.bf-md td{min-width:14em}}
.bf-md th,.bf-md td{border:0;border-bottom:1px solid var(--border);padding:5px 10px;text-align:left;vertical-align:top;overflow-wrap:break-word}
.bf-md thead th{border-bottom:2px solid var(--border);font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-md th{white-space:nowrap}
.bf-md th code,.bf-md td code{white-space:nowrap}
.bf-md .md-left{text-align:left}
.bf-md .md-center{text-align:center}
.bf-md .md-right{text-align:right}
.bf-md img{max-width:100%;height:auto;border-radius:var(--radius-sm)}
.bf-md hr{border:0;border-top:1px solid var(--border);margin:1.4em 0}
.bf-md details{margin:0 0 1em}
.bf-md summary{cursor:pointer;font-weight:var(--fw-medium)}
.bf-md figure{margin:0 0 1em}
.bf-md figcaption{color:var(--muted);font-size:var(--fs-sm)}
.bf-md kbd{display:inline-block;padding:0 5px;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--md-code);font:var(--fs-xs)/1.6 var(--font-mono);color:var(--text)}
/* A mark is the highlighter's paper, not the selection wash: --accent-soft already means "selected"
   on a nav row and on a card's face. */
.bf-md mark{background:var(--search-soft);color:inherit;padding:0 .1em}
.bf-md abbr[title]{text-decoration:underline dotted;cursor:help}
.bf-md sub,.bf-md sup{font-size:.75em;line-height:0}`;
