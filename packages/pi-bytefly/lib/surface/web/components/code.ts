/**
 * Code and media: the numbered, wrapping panel a file or a diff is read in, and the plane an image
 * sits on.
 *
 * {@link CODE_WRAP_MAX_PX} is one number for both sides of the wrap rule — the media query here and
 * the two page controls that have to know what the page is already doing: `file-browse`'s, which
 * seeds from it, and the review file route's, which seeds from it too.
 *
 * `--code-gutter` is the number column's one lever: the counter's box, and the room a wrapped row
 * resumes in, so widening the numbers moves the continuation with them.
 */

/**
 * Viewport width, in px, at and below which a code panel wraps its lines.
 *
 * A phone's answer, not the shell's floor: `SIDEBAR_COLLAPSE_MAX` decides when the rail becomes a
 * band and the page stops being the page it was drawn as, and this decides when a path or a command
 * would scroll out of sight inside the panel that is left. The query is on the viewport because a
 * media query cannot read a pane, which is why the two numbers read as one and are not (#1496).
 */
export const CODE_WRAP_MAX_PX = 720;

export const WEB_CODE_CSS = `.bf-code{margin:0;padding:var(--space-3) 0 var(--space-4);flex:1 1 auto;min-height:0;overflow:auto;font:var(--fs-code)/1.55 var(--font-mono);counter-reset:line;tab-size:4;background:var(--canvas)}
.bf-code__line{display:block;padding:0 var(--space-4) 0 0;white-space:pre;min-height:1.55em}
/* The number column is one lever, --code-gutter (declared in tokens.ts): the counter's box and the
   room a wrapped row resumes in. The width used to be a literal in the counter alone, so a wrapped
   row's continuation started at the panel's edge — under the number — and one long line read as two,
   the second unnumbered. The indent is the gutter's own arithmetic: padding-left is where a
   continuation starts, and the negative text-indent puts the first line, number and text, back on the
   panel's edge. */
.bf-code--numbered .bf-code__line{padding-left:calc(var(--code-gutter) + var(--space-4));text-indent:calc(-1 * (var(--code-gutter) + var(--space-4)))}
.bf-code--numbered .bf-code__line::before{counter-increment:line;content:counter(line);display:inline-block;width:var(--code-gutter);padding-right:var(--space-4);text-align:right;color:var(--dim);user-select:none}
.bf-code--wrap .bf-code__line{white-space:pre-wrap;overflow-wrap:anywhere}
/* Below a phone's width a line wraps rather than scrolling out of sight: a path or a
   command is a fact the reader came for, and an overlay scrollbar is no way to reach it.
   The same declaration the opt-in class states, so a page that asks for wrap and a phone
   that does not cannot break a line differently. */
@media (max-width:${CODE_WRAP_MAX_PX}px){
  /* The panel only — .bf-code, which the file body is (page/file.ts). A document's fence is not a
     panel: prose.ts already folds it at its spaces at every width, and never breaks a run with no
     space in it. This query is the panel's own switch, at the width a phone gets. */
  .bf-code .bf-code__line,.bf-code>code{white-space:pre-wrap;overflow-wrap:anywhere}
}
/* The other answer, for a page with its own control: its "no wrap" has to mean no on a
   narrow screen too, and it is more specific than the media rule above so it wins there. */
.bf-code--nowrap .bf-code__line,.bf-code--nowrap>code{white-space:pre}
.bf-media{display:flex;flex:1 1 auto;align-items:center;justify-content:center;padding:var(--space-6);min-height:240px;background-image:linear-gradient(45deg,var(--border) 25%,transparent 25%),linear-gradient(-45deg,var(--border) 25%,transparent 25%),linear-gradient(45deg,transparent 75%,var(--border) 75%),linear-gradient(-45deg,transparent 75%,var(--border) 75%);background-size:20px 20px;background-position:0 0,0 10px,10px -10px,-10px 0}
.bf-media img{max-width:100%;max-height:70vh;border-radius:var(--radius-sm)}`;
