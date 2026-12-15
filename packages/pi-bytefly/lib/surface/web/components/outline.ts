/**
 * The outline: the sections of a document, as a list of links beside it.
 *
 * One family for every page that lists a document's sections: the title, the list, the link and its
 * label on the settled 32px row rhythm. The page keeps only its own slots — the size, count and
 * removed marks beside a link, the changed dot, the level indents, and the folded-band layout —
 * because those are what its rail says and not what an outline is.
 *
 * The current row wears `--accent-soft` with `--text` on it — the pairing the plan review's rail
 * already carries — because an accent glyph on that wash measured 4.27:1 and the selected row's own
 * paper is the one that reads as "you are here" rather than as a hover.
 */
export const WEB_OUTLINE_CSS = `.bf-outline{min-width:0}
.bf-outline__title{display:flex;align-items:center;min-height:32px;margin:0;font:var(--fw-semibold) var(--fs-sm)/var(--lh-snug) var(--font-ui);color:var(--muted)}
.bf-outline__list{list-style:none;margin:0;padding:0}
.bf-outline__link{display:flex;align-items:center;gap:var(--space-2);min-height:32px;padding:0 8px;border-radius:var(--radius-sm);color:var(--muted);font:var(--fs-sm)/var(--lh-snug) var(--font-ui);text-decoration:none}
.bf-outline__link:hover{background:var(--surface);color:var(--text)}
.bf-outline__link[aria-current="true"]{background:var(--accent-soft);color:var(--text);font-weight:var(--fw-semibold)}
/* One line per entry: an outline is scanned, and a wrapped heading breaks the column it is read in.
   The label takes the room a part of a page may take; a count beside it keeps its own width. */
.bf-outline__label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
