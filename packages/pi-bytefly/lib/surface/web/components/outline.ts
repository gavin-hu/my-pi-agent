/**
 * The outline: the sections of a document, as a list of links beside it.
 *
 * Taken from the plan review's own rail rather than written again for the file browser — the object
 * is identical (a title, one link per section, the current one marked) and a second copy is how two
 * pages that list the same thing stop matching. What a page keeps for itself is everything about its
 * own rail: the width, the fold, the count beside a link, the band a collapsed rail becomes.
 *
 * The current row wears `--accent-soft` with `--text` on it — the pairing the plan review's rail
 * already carries — because an accent glyph on that wash measured 4.27:1 and the selected row's own
 * paper is the one that reads as "you are here" rather than as a hover.
 */
export const WEB_OUTLINE_CSS = `.bf-outline{min-width:0}
.bf-outline__title{margin:0 0 var(--space-2);font:var(--fw-semibold) var(--fs-xs)/var(--lh-snug) var(--font-ui);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.bf-outline__list{list-style:none;margin:0;padding:0}
.bf-outline__link{display:flex;align-items:baseline;gap:var(--space-2);padding:4px 8px;border-radius:var(--radius-sm);color:var(--muted);font:var(--fs-sm)/var(--lh-snug) var(--font-ui);text-decoration:none}
.bf-outline__link:hover{background:var(--surface);color:var(--text)}
.bf-outline__link[aria-current="true"]{background:var(--accent-soft);color:var(--text);font-weight:var(--fw-semibold)}
/* One line per entry: an outline is scanned, and a wrapped heading breaks the column it is read in.
   The label takes the room a part of a page may take; a count beside it keeps its own width. */
.bf-outline__label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
