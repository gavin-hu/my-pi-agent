/**
 * A diff: the two number columns, the sign, and the four tints a line's kind wears.
 *
 * `lib/surface/diff/render.ts` emits these classes and says its page supplies the rules; this is
 * that supply, beside the markup the way every component here is, so a second page that draws a
 * diff inherits them instead of copying nineteen rules. The names are the markup's own —
 * `bf-diff-hunk`, `bf-diff-line`, `browse-diff-no`, `browse-diff-sign` — and the review's page
 * class is not among the selectors: what a line looks like is the comparison's, not one page's.
 *
 * Three things a page still owns, because they are about its own geometry rather than a diff's:
 * the width of the two columns (`--diff-no`, `--diff-gutter`, moved by the page that draws a
 * narrower bar), where a hunk head clears a sticky bar (`--diff-head-h`), and the fold below which
 * the page wraps without being asked. That last one stays a page rule on purpose: the kit's own
 * fold is a phone's, and a page whose reading column collapses earlier sets its own.
 */
export const WEB_DIFF_CSS = `/* A diff is a table without rows: each line is positioned so its gutter can be a column, and the
   code starts past it so a wrapped line hangs under the code it continues rather than at the edge. */
.bf-diff{display:block;tab-size:4}
.bf-diff-hunk{display:block}
.bf-diff-line{position:relative;display:block;white-space:pre;padding:0 var(--space-4) 0 var(--diff-gutter);min-height:1.55em}
.bf-diff-line--hunk,.bf-diff-line--meta,.bf-diff-line--note{padding-left:var(--space-4)}
.bf-diff .browse-diff-no{position:absolute;top:0;display:inline-block;width:var(--diff-no);padding-right:var(--space-2);text-align:right;color:var(--dim);user-select:none;cursor:pointer}
.bf-diff .browse-diff-no:nth-of-type(1){left:0}
.bf-diff .browse-diff-no:nth-of-type(2){left:var(--diff-no)}
.bf-diff .browse-diff-no:hover{color:var(--text);background:var(--accent-soft)}
/* The number the bar names is the one marked: a row that survives anchors to its new number, so a
   click on the old column still selects the row and the ref names the column the comment will use. */
.bf-diff .browse-diff-no[data-anchor="true"]{color:var(--accent);font-weight:var(--fw-semibold);background:var(--accent-soft)}
.bf-diff .browse-diff-sign{position:absolute;top:0;left:calc(var(--diff-no) * 2);display:inline-block;width:16px;text-align:center;color:var(--muted);user-select:none}
.bf-diff .bf-diff-line--add{background:var(--success-soft)}
.bf-diff .bf-diff-line--add .browse-diff-sign{color:var(--success)}
.bf-diff .bf-diff-line--del{background:var(--danger-soft)}
.bf-diff .bf-diff-line--del .browse-diff-sign{color:var(--danger)}
.bf-diff .bf-diff-line--hunk{color:var(--accent);background:var(--surface);scroll-margin-top:var(--diff-head-h)}
.bf-diff .bf-diff-line--meta{color:var(--muted)}
.bf-diff .bf-diff-line--note{color:var(--muted);font-style:italic}`;
