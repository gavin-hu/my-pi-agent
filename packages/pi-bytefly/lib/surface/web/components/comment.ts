/**
 * A comment and what writes one: the record with its rail, the composer, and the quote chip an
 * answer carries.
 *
 * The rail is the comment's state — a resolved thread wears `--success` — and the label is a glyph
 * in the dim role, because warn is a verdict the comment carries and not the colour of its author.
 */
export const WEB_COMMENT_CSS = `/* A comment is a record with a rail: the label is a glyph in the dim role, because warn is a
   verdict the comment carries and not the colour of its author. */
.bf-comment{padding:var(--space-2) var(--space-3);box-shadow:inset 0 0 0 1px var(--inset-container);border-left:2px solid var(--border);border-radius:0;background:none}
.bf-comment--resolved{border-left-color:var(--success)}
.bf-comment__label{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--dim)}
.bf-comment__quote{margin-bottom:var(--space-1);color:var(--muted);font-size:var(--fs-xs);overflow-wrap:anywhere}
.bf-comment__body{white-space:pre-wrap;overflow-wrap:anywhere}
.bf-comment__row{display:flex;gap:6px;justify-content:flex-end;margin-top:var(--space-2)}
.bf-composer{padding:var(--space-3);background:var(--raised);box-shadow:inset 0 0 0 1px var(--inset-container);border-radius:var(--radius-card)}
.bf-composer__row{display:flex;gap:var(--space-2);justify-content:flex-end;margin-top:6px}
.bf-quote-chip{display:inline-block;max-width:100%;margin-bottom:6px;padding:1px 6px;background:var(--accent-soft);border-radius:var(--radius-sm);color:var(--muted);font-size:var(--fs-xs);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`;
