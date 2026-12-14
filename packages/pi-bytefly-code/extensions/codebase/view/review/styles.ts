/**
 * The review page's own stylesheet, appended after the kit's four layers.
 *
 * The diff body is `lib/diff`'s markup, so its rules live here: this is the one page that draws
 * `renderDiffLines`, so it supplies the `.bf-diff-line*` and `.browse-diff-*` rules. Everything
 * else is `rv-` — this page's sidebar, file section, thread and composer placement — or a kit
 * class the kit already rules.
 */

import { collapsedShell } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { RAIL_CSS } from "../../shell/rail.ts";

/**
 * The breakpoint the rail folds at, in px.
 *
 * Read by the sheet and by the page's own capture, so a shot at the fold and a
 * rule in the CSS cannot disagree about where it is.
 */
export const REVIEW_NARROW_PX = 900;

export const REVIEW_CSS = `${RAIL_CSS}
/* The rail's head and list are the shell's; this page owns only what sits inside them: the
   count's alignment, and the list's own padding. */
.rv-side-scroll{min-height:0;padding:var(--space-2)}
.rv-side__back{margin:0 0 var(--space-2)}
.rv-side-head{display:flex;align-items:center;gap:var(--space-2);padding:var(--space-1) var(--space-2) var(--space-2);color:var(--dim);font:var(--fw-medium) var(--fs-xs) var(--font-ui);text-transform:uppercase;letter-spacing:.06em}
.rv-side-head span:last-child{margin-left:auto;font-family:var(--font-mono);text-transform:none;letter-spacing:0}
/* How far the review has got, beside the totals and before them in the row: the same case the
   totals use, because it is a count and not a label. */
/* The head's count and progress are the shell's; the line under it is the review's own. */
.rv-side-head #rv-totals{font-family:var(--font-mono);text-transform:none;letter-spacing:0}
.rv-files{display:flex;flex-direction:column;gap:var(--space-1)}
/* The comparison is one control, not six tabs beside the view switch: the row states the comparison
   being drawn, and a reader who wants another opens the list. A panel of links, so nothing here needs
   a script, and the panel hangs from the row rather than the trigger because the row wraps on a
   phone. */
.rv-compare{position:relative;display:inline-flex}
.rv-compare__trigger{display:inline-flex;align-items:baseline;gap:var(--space-2);list-style:none;text-align:left;font-variant-numeric:tabular-nums}
.rv-compare__trigger::-webkit-details-marker{display:none}
.rv-compare[open] .rv-compare__trigger{border-color:var(--accent);background:var(--accent-soft);color:var(--text)}
.rv-compare__label{color:var(--muted)}
.rv-compare__caret{color:var(--muted);font-size:var(--fs-xs)}
.rv-compare__list{position:absolute;top:100%;left:0;z-index:10;display:flex;flex-direction:column;gap:2px;min-width:15rem;max-width:calc(100vw - 2*var(--space-4));margin-top:6px;padding:var(--space-1);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--raised);box-shadow:var(--shadow-2)}
/* Explicit: a display on the panel out-ranks the way a closed disclosure hides its own contents
   wherever the browser does not clip them through ::details-content. */
.rv-compare:not([open]) .rv-compare__list{display:none}
.rv-compare__list>.bf-btn{display:flex;align-items:baseline;gap:var(--space-2);width:100%;text-align:left}
.rv-compare__list>.bf-btn[aria-current="page"]{border-color:var(--accent);background:var(--accent-soft);color:var(--text)}
.rv-compare__word{margin-left:auto;color:var(--dim);font-family:var(--font-mono);font-size:var(--fs-xs)}
/* The rows are shell/rail.ts's — one shape, two fillings — so their rules travel with RAIL_CSS
   and this page keeps only what sits beside them. */

/* The file view and a refusal: the pane is one document with the page's own gutter. */
.rv-document{padding:var(--space-5) var(--space-6)}
/* The line the address named, in the diff's own picked paper: one visual for "this is the line", so
   the two pages do not grow two. A row of the kit's panel is a block, so the mark is the same inset
   left bar and soft fill the diff gives a picked row. */
.rv-document .bf-code__line[data-at="true"]{box-shadow:inset 2px 0 0 var(--accent);background:var(--accent-soft)}
/* The bar floats over the diff's bottom edge, so the last section carries the bar's height as room.
   Not the scrolling box itself: it is a flex child whose height is the line's, and padding-bottom
   on a flex child is spent inside that height, so the box would give back nothing to scroll. On
   the content it is room the diff can move through, and its last row clears the bar (#930). */
.rv-file:last-child{padding-bottom:var(--rv-bar-inset,0)}
.rv-banner{display:flex;align-items:center;gap:var(--space-2);margin:var(--space-3) var(--space-5) 0;padding:var(--space-2) var(--space-3);border-left:2px solid var(--warn);background:var(--search-soft);border-radius:var(--radius-sm);color:var(--muted);font-size:var(--fs-sm)}
.rv-banner b{color:var(--text)}
/* A refused switch keeps the page it refused to leave: the band is the refusal's, not a warning's. */
.rv-banner--refused{border-left-color:var(--danger)}
/* A comment this render has no row for: the diff moved under the line it named, so its thread
   cannot be drawn. The list is the only way to read it and the only way to delete it — and an
   undeletable draft is what keeps the page from closing. */
.rv-orphans{margin:var(--space-3) var(--space-5) 0;padding:var(--space-2) var(--space-3);border-left:2px solid var(--warn);background:var(--search-soft);border-radius:var(--radius-sm);font-size:var(--fs-sm)}
.rv-orphans__head{margin:0;color:var(--muted)}
.rv-orphans__list{display:flex;flex-direction:column;gap:var(--space-1);margin:var(--space-1) 0 0}
.rv-orphans__item{display:flex;align-items:baseline;gap:var(--space-2)}
.rv-orphans__ref{font-family:var(--font-mono);color:var(--muted)}
.rv-orphans__body{min-width:0;overflow-wrap:anywhere;color:var(--text)}
.rv-orphans__item .bf-btn{margin-left:auto}
.rv-file{margin-top:var(--space-4)}
/* The head is outside the diff's own scroll box, so the page is its scrollport: it pins while
   the reader scrolls the file, and a hunk jump lands below it (scroll-margin-top, measured). */
.rv-file__head{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;padding:var(--space-2) var(--space-5);background:var(--paper,var(--raised));border-bottom:1px solid var(--border)}
.rv-file[data-state="commented"] .rv-file__head{--paper:var(--search-soft);--role:var(--warn)}
.rv-file[data-state="reviewed"] .rv-file__head{--paper:var(--success-soft);--role:var(--success)}
.rv-file__mark{font:var(--fw-semibold) var(--fs-xs)/1.6 var(--font-mono);color:var(--role,var(--accent));border:1px solid currentColor;border-radius:var(--radius-sm);padding:0 4px}
.rv-file__path{margin:0;font:var(--fw-semibold) var(--fs-sm)/1.5 var(--font-mono);min-width:0;overflow:hidden;text-overflow:ellipsis}
.rv-file__dir{color:var(--dim);font-weight:var(--fw-normal)}
.rv-file__stats{display:flex;gap:6px;font:var(--fs-xs)/1.5 var(--font-mono);font-variant-numeric:tabular-nums}
.rv-file__acts{display:flex;align-items:center;gap:var(--space-2);margin-left:auto;flex-wrap:wrap}
.rv-file__check{display:inline-flex;align-items:center;gap:5px;color:var(--muted);font-size:var(--fs-xs);cursor:pointer;white-space:nowrap}
.rv-file__note{margin:0;padding:var(--space-2) var(--space-5);color:var(--muted);font-size:var(--fs-sm);border-bottom:1px solid var(--border)}
.bf-tag--mono{font-family:var(--font-mono);font-size:var(--fs-xs)}
/* The comparison's box, its fold, and the reader's own selection: three things that are this page's
   rather than a diff's. Every rule about what a line looks like is the kit's, in
   lib/surface/web/components/diff.ts, which is where render.ts's classes are ruled. */
.rv-diff{margin:0;padding:0;background:var(--canvas)}
.rv-diff .bf-diff-line[data-picked="true"]{box-shadow:inset 2px 0 0 var(--accent);background:var(--accent-soft);z-index:1}
.rv-diff.bf-code--wrap .bf-diff-line{white-space:pre-wrap;overflow-wrap:anywhere}
/* A thread is the page's width, not the diff's: it ends the row it follows, and starts one
   --space-6 in from the code's edge — the diff's own --diff-gutter lever plus --space-6, so moving
   the gutter moves the thread with it. It names its own face because it sits inside that row's
   <code>, whose browser rule is a generic monospace — prose in a thread has to read like the
   composer it was typed in. */
.rv-thread{display:block;margin:0 var(--space-4) var(--space-1) calc(var(--diff-gutter) + var(--space-6));max-width:820px;background:var(--raised);border-left:2px solid var(--accent);border-radius:var(--radius-md);font-family:var(--font-ui);white-space:normal}
.rv-thread .bf-comment{display:block;border:0;background:none;padding:var(--space-2) var(--space-3)}
.rv-thread .bf-comment__label{display:block;margin-bottom:2px}
.rv-thread .bf-comment__quote,.rv-thread .bf-comment__body{display:block}
/* The one thing in a thread that is code: the lines it quotes, in the face a diff line wears. */
.rv-thread .bf-comment__quote{font-family:var(--font-mono)}
.rv-thread[data-state="sent"]{border-left-color:var(--success);opacity:.86}
.rv-thread[data-parent]{margin-left:calc(var(--diff-gutter) + var(--space-6) + var(--space-5))}
.rv-compose{display:block;margin:0 var(--space-4) var(--space-1) calc(var(--diff-gutter) + var(--space-6));max-width:820px;background:var(--raised);border:1px solid var(--accent);border-radius:var(--radius-md);overflow:hidden}
.rv-compose__area{display:block;width:100%;min-height:74px;resize:vertical;border:0;outline:0;background:transparent;color:var(--text);padding:var(--space-3);font:var(--fs-sm)/1.6 var(--font-ui);box-sizing:border-box}
.rv-compose__head{display:flex;align-items:baseline;gap:var(--space-2);padding:var(--space-2) var(--space-3);border-bottom:1px solid var(--border);color:var(--muted);font-size:var(--fs-xs)}
.rv-compose__acts{display:flex;align-items:center;gap:var(--space-2);padding:var(--space-2) var(--space-3);border-top:1px solid var(--border)}
/* A draft carried across a moved diff says so on the composer it lands in. */
.rv-compose__note{margin-left:auto;color:var(--warn);font:var(--fs-xs)/1.4 var(--font-ui)}
.rv-selbar{position:fixed;left:50%;bottom:64px;transform:translateX(-50%);display:none;align-items:center;gap:var(--space-2);padding:var(--space-2);background:var(--raised);border:1px solid var(--border-strong);border-radius:var(--radius-lg);box-shadow:var(--shadow-2);z-index:60}
.rv-selbar[data-open="true"]{display:flex}
.rv-selbar__ref{font:var(--fs-sm)/1.5 var(--font-mono);color:var(--text);padding:0 var(--space-2);max-width:48vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rv-toast{position:fixed;left:50%;bottom:64px;transform:translateX(-50%);max-width:min(560px,calc(100vw - 32px));padding:var(--space-2) var(--space-4);background:var(--raised);border:1px solid var(--border-strong);border-left:2px solid var(--success);border-radius:var(--radius-md);box-shadow:var(--shadow-2);z-index:70;font-size:var(--fs-sm);opacity:0;pointer-events:none;transition:opacity var(--motion-base) var(--motion-ease)}
.rv-toast[data-open="true"]{opacity:1}
/* The rail's own empty state and the pane's filter line: both say what a narrowed view hides. */
.rv-filter-note{margin:var(--space-3) var(--space-5) 0;padding:var(--space-2) var(--space-3);border-left:2px solid var(--accent);background:var(--accent-soft);border-radius:var(--radius-sm);color:var(--muted);font:var(--fs-sm)/1.5 var(--font-ui)}
.rv-filter-note .bf-btn{margin-left:var(--space-2)}
.rv-dialog-list{display:flex;flex-direction:column;gap:var(--space-2);max-height:52vh;overflow:auto}
.rv-dialog-item{border-top:1px solid var(--border);padding-top:var(--space-2)}
.rv-dialog-item:first-child{border-top:0;padding-top:0}
.rv-dialog-path{margin:0 0 2px;font:var(--fs-xs)/1.5 var(--font-mono);color:var(--dim)}
.rv-dialog-line{margin:0;font-size:var(--fs-sm);white-space:pre-wrap;overflow-wrap:anywhere}
/* The page rules the diff's line as one row, which is more specific than the kit's narrow
   wrap; below the fold a line wraps here too, because a path or a call is a fact the reader
   came for and an overlay scrollbar is no way to reach it. The attribute is the only owner of
   the fact (#814): absent or true wraps here, and only a reader's own "no" unwraps. */
${collapsedShell(
	REVIEW_NARROW_PX,
	`/* A comment and its reply keep their inset inside the band too, and a line wraps there as it
   does at the desk. */
.rv-thread,.rv-compose{margin-left:var(--space-4);max-width:100%}
/* A reply sits one step in from the comment it answers. It is the only mark of depth, because one
   level is all the store holds: a reply to a reply is refused, not drawn deeper. */
.rv-thread[data-parent]{margin-left:calc(var(--space-4) + var(--space-5))}
.rv-diff:not(.bf-code--nowrap) .bf-diff-line{white-space:pre-wrap;overflow-wrap:anywhere}`,
)}
`;
