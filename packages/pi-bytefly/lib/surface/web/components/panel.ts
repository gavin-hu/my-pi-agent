/**
 * The frames a page puts things in: the gauge, the badge, the panel, the status line, the footer's
 * one fact, a note, the empty state, the dialog and the shortcut sheet.
 *
 * A dialog is the only thing in the kit that floats: elevation is `--shadow-2`, the second step, so
 * a page cannot fork the depth into a third. Everything else here is a hairline and a tint on the
 * page's own plane.
 */
import { coarsePointer } from "../media.ts";

export const WEB_PANEL_CSS = `/* A quantity is literal: ten fixed cells, then the count itself, so a reader reads without
   counting glyphs. The number lives in the text and the cells are decoration. The fill is the
   page's cyan and the unfilled cells are the track it runs in, which is how the design page draws
   its progress: one bar, filled by the value, rounded at both ends. */
.bf-gauge{display:inline-flex;align-items:baseline;gap:6px;font:var(--fs-sm) var(--font-ui);white-space:nowrap}
.bf-gauge__cells{color:var(--accent);font-variant-numeric:tabular-nums}
.bf-gauge__empty{color:var(--border);border-radius:var(--radius-pill)}
.bf-gauge__text{color:var(--muted);font:var(--fs-xs) var(--font-ui);font-variant-numeric:tabular-nums}
/* The chip a count sits in: the badge step of the ladder (4px), not the pill — a pill is a state
   scale's shape (bf-thinking), so a label and a level can never be mistaken for one another. The
   tone wash is the one a status already states, and the ring is currentColor: an ink and its glyph,
   never a hue carrying a meaning on its own. */
.bf-badge{display:inline-block;min-width:1.4em;padding:0 5px;border-radius:var(--radius-badge);background:var(--canvas);color:var(--muted);box-shadow:inset 0 0 0 1px var(--inset-chip);font:var(--fs-xs) var(--font-ui);text-align:center}
/* The four tones: a status reads as a small caps word in its own ink on its own wash, which is the
   design page's badge and the one place a wash may carry a meaning — because the word is there. */
.bf-badge--success{background:var(--success-soft);color:var(--success);font-weight:var(--fw-extrabold);letter-spacing:.04em;text-transform:uppercase}
.bf-badge--warn{background:var(--search-soft);color:var(--warn);font-weight:var(--fw-extrabold);letter-spacing:.04em;text-transform:uppercase}
.bf-badge--danger{background:var(--danger-soft);color:var(--danger);font-weight:var(--fw-extrabold);letter-spacing:.04em;text-transform:uppercase}
.bf-badge--sand{background:var(--surface);color:var(--sand);font-weight:var(--fw-extrabold);letter-spacing:.04em;text-transform:uppercase}
.bf-panel{min-width:0;overflow:auto;overscroll-behavior:contain}
/* The panel's summary is the shell's disclosure, so its default lives with the shell rather than
   with the panel's box: the collapse that turns it into a row is a shell rule in the same layer, and
   a rule in the components layer — laid down later — used to beat it whatever the specificity, which
   left the band with no handle to open (card 1494). shell.ts states the default beside its collapse. */
/* A disclosure menu: a button that opens a list of actions over the page. The trigger hides its
   disclosure marker and paints the accent ring while open; the list is the kit's one floating
   panel — the second elevation step — and its fields are the rows it holds. A page names only the
   anchor it hangs from (--left, --right, --up) and the list's width. */
.bf-menu{position:relative;display:inline-flex}
.bf-menu__trigger{list-style:none;cursor:pointer;display:inline-flex;align-items:baseline;gap:var(--space-2);text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}
.bf-menu__trigger::-webkit-details-marker{display:none}
.bf-menu[open] .bf-menu__trigger{box-shadow:inset 0 0 0 1px var(--accent);background:var(--accent-soft);color:var(--text)}
.bf-menu__list{position:absolute;top:100%;z-index:5;display:flex;flex-direction:column;gap:2px;max-width:calc(100vw - 2*var(--space-4));max-height:min(320px,40vh);overflow-y:auto;margin-top:6px;padding:var(--space-1);border:0;border-radius:var(--radius-md);background:var(--raised);box-shadow:inset 0 0 0 1px var(--border),var(--shadow-2)}
/* Explicit: a display on the panel out-ranks the way a closed disclosure hides its own contents
   wherever the browser does not clip them through ::details-content. */
.bf-menu:not([open]) .bf-menu__list{display:none}
.bf-menu__item{display:flex;align-items:baseline;gap:var(--space-2);width:100%;text-align:left;justify-content:flex-start}
.bf-menu__item[aria-current="page"],.bf-menu__item[aria-current="true"]{border-color:var(--accent);background:var(--accent-soft);color:var(--text)}
.bf-menu__meta{margin-left:auto;color:var(--muted);font-family:var(--font-mono);font-size:var(--fs-xs)}
.bf-menu--left .bf-menu__list{left:0}
.bf-menu--right .bf-menu__list{right:0}
.bf-menu--up .bf-menu__list{top:auto;bottom:calc(100% + 6px);margin-top:0}
.bf-status{color:var(--muted);font-size:var(--fs-sm)}
.bf-status--saved{color:var(--success)}
.bf-status--error{color:var(--danger)}
/* The footer's one line: where the content came from, and what it holds. It wraps rather than
   truncating — a footer is one sentence carrying two facts, and cutting it hides one of them. */
.bf-footer__facts{display:block;min-width:0;overflow-wrap:anywhere}
.bf-note{margin-top:var(--space-3);font-size:var(--fs-sm);color:var(--muted)}
/* A callout: a paper wash, a bold caption closed by a 2px tone rule, a muted sentence and an
   optional action at the row's end. No border-left and no border-top — the edge is the paper
   tone and the rule under the caption, the house form the team page settled. */
.bf-notice{display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--search-soft);color:var(--muted);font:var(--fs-sm)/1.5 var(--font-ui)}
.bf-notice__row{display:flex;align-items:baseline;gap:var(--space-2);margin:0;min-width:0}
.bf-notice__cap{padding-bottom:var(--space-1);border-bottom:2px solid var(--warn);color:var(--text);font-weight:var(--fw-semibold)}
.bf-notice__cap:empty,.bf-notice__text:empty{display:none}
.bf-notice__text{min-width:0;overflow-wrap:anywhere}
.bf-notice__action{margin-left:auto}
.bf-notice--accent{background:var(--accent-soft)}
.bf-notice--accent .bf-notice__cap{border-bottom-color:var(--accent)}
.bf-notice--danger{background:var(--danger-soft)}
.bf-notice--danger .bf-notice__cap{border-bottom-color:var(--danger)}
.bf-empty{padding:64px var(--space-6);text-align:center}
.bf-empty__title{font-size:var(--fs-base);margin:0 0 6px}
.bf-empty__sub{color:var(--muted);font-size:var(--fs-sm);margin:0 0 var(--space-4)}
/* A missing page is a glyph a terminal would print, not a red banner. */
.bf-empty__code{font:var(--fw-normal) 48px/1 var(--font-mono);color:var(--dim)}
/* A dialog floats: the second elevation step is what says so, and the accent rail keeps the
   kit's signature. A native dialog is its own top layer, so its wrapper is the scrim and the
   backdrop the browser paints behind it is left transparent; the legacy div keeps the same box
   for browse's hand-rolled palette. */
.bf-dialog{position:fixed;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;padding:var(--space-4);background:var(--scrim)}
dialog.bf-dialog{width:auto;height:auto;max-width:none;max-height:none;margin:0;border:0;color:var(--text)}
dialog.bf-dialog::backdrop{background:transparent}
.bf-dialog__panel{width:min(560px,100%);max-height:70vh;display:flex;flex-direction:column;overflow:hidden;background:var(--raised);box-shadow:inset 0 0 0 1px var(--inset-interactive),var(--shadow-2);border-radius:var(--radius-lg)}
.bf-dialog__status{margin:0;padding:var(--space-2) var(--space-4);color:var(--muted);font-size:var(--fs-xs)}
.bf-dialog__input{appearance:none;border:0;border-bottom:1px solid var(--border);background:transparent;color:var(--text);font:var(--fs-md) var(--font-ui);padding:var(--space-3) var(--space-4)}
.bf-dialog__list{list-style:none;margin:0;padding:var(--space-1) 0;overflow:auto;min-height:0}
.bf-dialog__option{min-height:24px;padding:var(--space-1) var(--space-4);font:var(--fs-sm) var(--font-mono);cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bf-dialog__option[aria-selected="true"]{background:var(--accent-soft);color:var(--text)}
.bf-dialog mark{background:transparent;color:var(--warn);font-weight:var(--fw-semibold)}
/* A selectable option row: the dialog's multi-slot form. It is a compact baseline row — number,
   lane, text, meta — with the selected wash and the matched letters inheriting the row's ink, so
   the mark survives the selected band. The stacked variant is the review send list's path over
   comment. Rows are separated by space, never by an edge. */
.bf-option{display:flex;align-items:baseline;gap:var(--space-2);min-width:0;min-height:24px;padding:var(--space-2) var(--space-4);cursor:pointer;font:var(--fs-sm) var(--font-ui);color:var(--text)}
.bf-option[aria-selected="true"]{background:var(--accent-soft);color:var(--text)}
.bf-option__ref{flex:0 0 auto;margin:0;color:var(--muted);font-family:var(--font-mono)}
.bf-option__lane{flex:0 0 auto;color:var(--lane-role,var(--muted))}
.bf-option__text{flex:1 1 auto;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
.bf-option__meta{flex:0 0 auto;margin-left:auto;color:var(--muted)}
.bf-option mark{background:none;color:inherit;font-weight:var(--fw-semibold);text-decoration:underline;text-underline-offset:2px}
.bf-option--stack{flex-direction:column;align-items:stretch;gap:0}
.bf-option--stack .bf-option__ref{margin:0 0 2px;font:var(--fs-xs)/1.5 var(--font-mono);color:var(--muted)}
.bf-option--stack .bf-option__text{white-space:pre-wrap;overflow-wrap:anywhere}
${coarsePointer(".bf-option,.bf-dialog__option{min-height:44px}")}
.bf-dialog__head{display:flex;align-items:center;gap:var(--space-3);padding:var(--space-2) var(--space-4);border-bottom:1px solid var(--border)}
.bf-dialog__head h2{margin:0;font:var(--fw-semibold) var(--fs-md) var(--font-ui)}
.bf-dialog__body{padding:var(--space-3) var(--space-4);font-size:var(--fs-sm);line-height:var(--lh-relaxed);overflow:auto;min-height:0}
.bf-dialog__body p{margin:0 0 var(--space-2)}
.bf-dialog__body p:last-child{margin:0}
.bf-dialog__hint{color:var(--muted)}
.bf-dialog__list:has(+.bf-dialog__actions),.bf-dialog__body:has(+.bf-dialog__actions),.bf-dialog__list:has(+.bf-dialog__status){border-bottom:1px solid var(--border)}
.bf-dialog__actions{display:flex;justify-content:flex-end;gap:var(--space-2);padding:var(--space-2) var(--space-4)}
.bf-keys{display:grid;grid-template-columns:auto 1fr;gap:8px var(--space-4);margin:0;padding:var(--space-4)}
.bf-keys dt{white-space:nowrap}
.bf-keys dd{margin:0;color:var(--muted);font-size:var(--fs-sm)}
/* One line under the table, for a rule that is not a key: what an open dialog keeps. */
.bf-keys__note{margin:0;padding:0 var(--space-4) var(--space-4);color:var(--muted);font-size:var(--fs-xs)}`;
