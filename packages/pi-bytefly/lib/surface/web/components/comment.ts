/**
 * A comment and what writes one: the record with its rail, the composer, and the quote chip an
 * answer carries.
 *
 * The state is a rule under a resolved comment — it wears `--success` there — and the label is a
 * glyph in the dim role, because warn is a verdict the comment carries and not the colour of its
 * author. No left rail: the house form is a rule under the item, never an edge beside it.
 */
export const WEB_COMMENT_CSS = `/* A comment is a record with a rule under it when resolved: the label is a glyph in the dim role,
   because warn is a verdict the comment carries and not the colour of its author. */
.bf-comment{padding:var(--space-2) var(--space-3);box-shadow:inset 0 0 0 1px var(--inset-container);border-radius:var(--radius-card);background:none}
.bf-comment--resolved{box-shadow:inset 0 0 0 1px var(--inset-container),inset 0 -2px 0 var(--success)}
.bf-comment,.bf-comment__label,.bf-comment__quote,.bf-comment__body{display:block}
.bf-comment__label{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-comment__quote{margin-bottom:var(--space-1);color:var(--muted);font-size:var(--fs-xs);overflow-wrap:anywhere}
.bf-comment__body{white-space:pre-wrap;overflow-wrap:anywhere}
.bf-comment__row{display:flex;gap:6px;justify-content:flex-end;margin-top:var(--space-2)}
.bf-composer{padding:var(--space-3);background:var(--raised);box-shadow:inset 0 0 0 1px var(--inset-container);border-radius:var(--radius-card)}
/* The composer's head is a full-bleed caption: it runs to the padded box's own edge, with a rule
   under it rather than a border on top. */
.bf-composer__head{display:flex;align-items:baseline;gap:var(--space-2);margin:calc(var(--space-3)*-1) calc(var(--space-3)*-1) var(--space-2);padding:var(--space-2) var(--space-3);border-bottom:1px solid var(--border);color:var(--muted);font-size:var(--fs-xs)}
.bf-composer__note{margin-left:auto;color:var(--warn);font:var(--fs-xs)/1.4 var(--font-ui)}
/* A card whose words scrolled out of the pane says which way they went: pinned to that edge it is
   still the reader's, and it does not read as a comment on the lines under it. */
.bf-composer__pin{margin:6px 0 0;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-composer__row{display:flex;align-items:center;gap:var(--space-2);justify-content:flex-end;margin-top:6px}
.bf-quote-chip{display:inline-block;max-width:100%;margin-bottom:6px;padding:1px 6px;background:var(--accent-soft);border-radius:var(--radius-sm);color:var(--muted);font-size:var(--fs-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
