/**
 * The document: a Markdown body in the UI face, with rule-only structure and no width of its own.
 * A block is as wide as the box holding it — a page's column, or a card's dialog — and the number a
 * page sets for itself is the page's, not the document's.
 *
 * The ladder is six steps and one rule: every level changes size *and* weight, no level reads
 * quieter than the one beneath it, and nothing falls under `--fs-xs`. Before this, h1–h3 were set
 * and h4–h6 returned to the user agent's (1em bold, .83em, .67em), so a README's third heading was
 * louder than its second and its fifth was 10px.
 *
 * There were two widths here — a reading measure for a sentence and a wide one for a table — and card
 * 1522 removed both: the kit hands the document the box it was given, and a page that wants a
 * measure sets one on its own column.
 *
 * The task checkbox is drawn rather than left native: a disabled native checkbox is UA gray in both
 * themes, so the done state could not carry the success colour — and its tick is `--tick`, stroke in
 * the appearance's own canvas, because a literal white on dark's success green is 2.54:1.
 */
export const WEB_PROSE_CSS = `/* The document is prose in the UI face: sans headings with a weight step instead of a rail glyph
   and rule-only rows. Nothing here states a width: the box a page puts the document in is the width
   it has. */
.bf-md{min-width:0;min-height:0;overflow:auto;padding:6px var(--space-5) var(--space-5);line-height:var(--lh-relaxed);overflow-wrap:anywhere}
.bf-md>*:first-child{margin-top:0}
/* The document states no width of its own. A block is as wide as the box that holds it, and every
   width a reader feels is the page's: the column the page gives its document, or a token a page sets
   on that column. There used to be a pair of caps here — a reading measure for text and a wide one
   for data — and the corpus in markdown.test.ts holds the two hosts to the same *document*, not to
   the same width, so nothing replaces them. What keeps an unbounded row readable is the fence's fold
   below and the table's own container query, neither of which is a width on a block. (Card 1522
   supersedes card 1510, which had centred the text at a 36rem measure.) */
.bf-md h1,.bf-md h2,.bf-md h3,.bf-md h4,.bf-md h5,.bf-md h6{margin-block:1.2em .5em;font-family:var(--font-ui);letter-spacing:-.01em;line-height:var(--lh-tight)}
.bf-md h1{font-size:1.5em;font-weight:var(--fw-semibold)}
.bf-md h2{font-size:1.25em;font-weight:var(--fw-semibold)}
/* A section is closed by one rule under its caption: the brand gradient stays reserved for <hr>,
   so the hierarchy is a 2px hairline of the document's own border ink. */
.bf-md h1,.bf-md h2{padding-bottom:var(--space-1);box-shadow:inset 0 -2px 0 var(--border)}
.bf-md h3{font-size:1.1em;font-weight:var(--fw-semibold)}
.bf-md h4{font-size:1em;font-weight:var(--fw-semibold)}
.bf-md h5{font-size:.95em;font-weight:var(--fw-semibold);color:var(--muted)}
.bf-md h6{font-size:.9em;font-weight:var(--fw-medium);color:var(--muted)}
.bf-md p,.bf-md ul,.bf-md ol,.bf-md blockquote,.bf-md table,.bf-md pre{margin-block:0 1em}
/* A list indents its items instead of hanging the bullet in the gutter, so a run reads as a step
   under the paragraph that introduces it: the indent is the kit's own list step (1.4em), the one a
   nested item moves by, so a list in a document and a nested item in a step share one measure. */
.bf-md ul,.bf-md ol{padding-left:1.4em}
.bf-md li{margin:.25em 0}
.bf-md li>ul,.bf-md li>ol{margin:.25em 0 0}
/* Inline code is its ink and nothing else: no wash, no ring, no padding chip. */
.bf-md code{font-family:var(--font-mono);font-size:.9em;color:var(--md-code)}
/* A fence's row folds at its spaces: a long command, a path, or a table drawn in a fence reads to
   the card's edge and continues on the next line, where before it left the reader scrolling a box
   with no visible end. The overflow stays for the row that has no space in it at all — it has
   nowhere to fold, so it is scrolled rather than cut — and overflow-wrap:normal is what keeps that
   promise, because the document's own overflow-wrap:anywhere is inherited into the fence and would
   otherwise break a token mid-way. */
/* A fence is text on the canvas: no frame, no wash. Its row folds at its spaces, and the overflow
   stays for the row that has no space in it at all — overflow-wrap:normal keeps the document's
   inherited anywhere from breaking a token mid-way. */
.bf-md pre{margin-block:0 1em;padding:var(--space-1) 0;overflow:auto;overflow-wrap:normal;white-space:pre-wrap;font:var(--fs-code)/1.55 var(--font-mono);tab-size:4;box-shadow:inset 0 -2px 0 var(--border)}
.bf-md pre code{font-size:1em}
/* A fence that declared a language says which one above it, as a quiet caption closed by the same
   2px rule a section caption draws. The pre under a labelled caption drops its own closing rule so
   the pair draws one line; an unlabelled fence keeps the pre's own rule to close it. */
.bf-md .md-fence-label{margin:0;padding:0 0 var(--space-1);font:var(--fw-medium) var(--fs-xs)/1.7 var(--font-ui);color:var(--muted);letter-spacing:.02em;text-transform:uppercase;box-shadow:inset 0 -2px 0 var(--border)}
.bf-md .md-fence-label+pre{box-shadow:none}
.bf-md blockquote{margin-left:0;padding-left:0;padding-bottom:var(--space-1);color:var(--muted);box-shadow:inset 0 -2px 0 var(--border)}
.bf-md blockquote>:last-child{margin-bottom:0}
.bf-md a{text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px;text-decoration-color:var(--border-strong)}
.bf-md a:hover{text-decoration-color:var(--accent)}
.bf-md li.task{list-style:none;margin-left:-1.3em;padding-left:1.3em;text-indent:-1.3em}
/* The boxes are drawn rather than left native: a disabled native checkbox is UA
   gray in both themes, so the done state could not carry the success colour. */
.bf-md .md-check{appearance:none;-webkit-appearance:none;width:13px;height:13px;margin:0 6px 0 0;border:0;box-shadow:inset 0 0 0 1px var(--border-strong);border-radius:1px;background:var(--canvas);vertical-align:-2px}
.bf-md .md-check:checked{box-shadow:inset 0 0 0 1px var(--success);background:var(--success) var(--tick) center/11px 11px no-repeat}
.bf-md .md-check:disabled{opacity:1}
.bf-md table{margin:0;border-collapse:collapse;table-layout:auto;width:100%;font-size:var(--fs-sm)}
.bf-md .md-table-frame{position:relative;container-type:inline-size}
/* A table is rows on the canvas: no outer frame, no head wash, no cell grid. A wide table scrolls
   inside its wrapper without an edge fade — the fade painted a plane the table no longer sits on. */
.bf-md .md-table-wrap{overflow-x:auto;margin:0 0 1em}
/* Auto layout gives the prose cell whatever an unbreakable code span leaves, so in a narrow pane a
   ten-row table becomes a 2000px strip of one word per line. The floor makes the table wider than
   the pane instead, and the wrapper scrolls it; a table that still fits is left alone. */
@container (width <= 600px){.bf-md td{min-width:10em}}
.bf-md th,.bf-md td{border:0;box-shadow:inset 0 -1px 0 var(--border);padding:5px 10px;text-align:left;vertical-align:top;overflow-wrap:break-word}
/* The head is a caption closed by a 2px rule, and the last row ends the table without a trailing
   hairline. Rules are drawn with inset shadows, never a border. */
.bf-md thead th{box-shadow:inset 0 -2px 0 var(--border);font:var(--fw-semibold) var(--fs-xs) var(--font-ui);color:var(--muted);letter-spacing:.02em;text-transform:uppercase}
.bf-md tbody tr:last-child td{box-shadow:none}
.bf-md th{white-space:nowrap}
.bf-md th code,.bf-md td code{white-space:nowrap}
.bf-md .md-left{text-align:left}
.bf-md .md-center{text-align:center}
.bf-md .md-right{text-align:right}
.bf-md img{max-inline-size:100%;height:auto;border-radius:var(--radius-md)}
/* A rule between two movements of a document is the brand's own line at the pill's ends: the one
   place the gradient appears in a body rather than in chrome. */
.bf-md hr{border:0;height:2px;border-radius:var(--radius-pill);background:var(--gradient-brand);margin:1.4em 0}
.bf-md details{margin:0 0 1em}
.bf-md summary{cursor:pointer;font-weight:var(--fw-medium)}
.bf-md figure{margin:0 0 1em}
.bf-md figcaption{color:var(--muted);font-size:var(--fs-sm)}
/* A key is bracketed mono, like the kit's own .bf-kbd: no key-cap wash or ring. */
.bf-md kbd{display:inline;padding:0;background:none;box-shadow:none;font:var(--fs-xs)/1.6 var(--font-mono);color:var(--text)}
.bf-md kbd::before{content:"[";color:var(--dim)}
.bf-md kbd::after{content:"]";color:var(--dim)}
/* A mark is the highlighter's paper, not the selection wash: --accent-soft already means "selected"
   on a nav row and on a card's face. */
.bf-md mark{background:var(--search-soft);color:inherit;padding:0 .1em}
.bf-md abbr[title]{text-decoration:underline dotted;cursor:help}
.bf-md sub,.bf-md sup{font-size:.75em;line-height:0}`;
