/**
 * The kit's lists: the tree and its guide, crumbs, the table and its sort, and the record, row, lane
 * and section a card is drawn with.
 *
 * One list component, not four: a glyph marks a row, the tone agrees with the glyph, and the lifted
 * state is a surface that appears only where a reader points.
 */
import { coarsePointer } from "../media.ts";

export const WEB_LISTING_CSS = `.bf-tree{font-family:var(--font-mono);font-size:var(--fs-sm);overflow-x:auto}
.bf-tree ul{list-style:none;margin:0;padding-left:14px}
.bf-tree>ul{padding-left:0}
/* A nested level is its indent and nothing else: no guide edge runs beside the list. */
.bf-tree__row{display:flex;align-items:center;gap:6px;padding:3px 6px;border-radius:var(--radius-sm);white-space:nowrap}
${coarsePointer(".bf-tree__row{min-height:44px}")}
.bf-tree__row:hover,.bf-tree__row:focus-within{background:var(--accent-soft)}
.bf-tree__row[aria-current]{background:var(--accent-soft);color:var(--text);font-weight:var(--fw-semibold)}
.bf-tree__tw{position:relative;appearance:none;background:none;border:0;padding:0;margin:0;width:12px;height:16px;flex:0 0 12px;font:inherit;line-height:1;text-align:center;color:var(--muted);cursor:pointer}
.bf-tree__tw--toggle::after{content:"";position:absolute;inset:-6px -3px}
${coarsePointer(".bf-tree__tw--toggle::after{inset:-14px -16px}")}
.bf-tree__tw--spacer{cursor:default}
.bf-tree__icon{width:16px;height:16px;flex:0 0 16px}
.bf-tree li[data-loading] .bf-tree__tw{opacity:.5}
.bf-tree li[data-error]>.bf-tree__row{color:var(--danger)}
.bf-tree__broken{color:var(--muted);text-decoration:line-through}
.bf-tree__link-mark{color:var(--muted);font-size:var(--fs-xs)}
.bf-crumbs{font-family:var(--font-mono);font-size:var(--fs-sm);color:var(--muted);padding-bottom:var(--space-2);overflow-wrap:anywhere}
.bf-crumbs__sep{padding:0 6px}
.bf-crumbs [aria-current]{color:var(--text);font-weight:var(--fw-semibold)}
.bf-table{width:100%;border-collapse:collapse;table-layout:auto;font-size:var(--fs-md)}
.bf-table th{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--muted);text-align:left;padding:6px 10px;border-bottom:1px solid var(--border)}
.bf-table td{padding:6px 10px;border-bottom:1px solid var(--border);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bf-table tbody tr:hover,.bf-table tbody tr:focus-within{background:var(--accent-soft)}
.bf-table__size,.bf-table__when{color:var(--muted);text-align:right}
.bf-table__when{font-family:var(--font-mono);font-size:var(--fs-sm)}
.bf-table__name{display:flex;align-items:center;gap:10px;min-width:0}
.bf-table__name a,.bf-table__name span{flex:1 1 auto;min-width:0;font-family:var(--font-mono);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.bf-table__thumb{width:36px;height:36px;border-radius:var(--radius-sm);object-fit:cover;background:var(--canvas);box-shadow:inset 0 0 0 1px var(--inset-chip);flex:0 0 36px}
.bf-sort{appearance:none;border:0;background:none;color:inherit;font:inherit;min-height:24px;padding:0;cursor:pointer}
${coarsePointer(".bf-sort{min-height:44px;min-width:44px}")}
.bf-sort:hover{color:var(--accent)}
th[aria-sort] .bf-sort{color:var(--text);font-weight:var(--fw-semibold)}
th[aria-sort="ascending"] .bf-sort::after{content:" \\25B2";font-size:var(--fs-xs);color:var(--accent)}
th[aria-sort="descending"] .bf-sort::after{content:" \\25BC";font-size:var(--fs-xs);color:var(--accent)}
/* A record is a sheet on the raised plane: the container step of the inset ladder and no elevation,
   because nothing floats under it. v4 draws its card this way — a plane and a hairline, never a box
   — and the design page's 2px rule above it reads as a state, so the rule is opt-in, one attribute,
   and a dense list of records keeps the flush default it was written for. */
.bf-record{display:flex;flex-direction:column;min-width:0;box-shadow:inset 0 0 0 1px var(--inset-container);border-radius:var(--radius-card);background:var(--raised)}
.bf-record[data-rule="brand"]{position:relative;overflow:hidden}
.bf-record[data-rule="brand"]::before{content:"";position:absolute;inset:0 0 auto;height:2px;background:var(--gradient-brand)}
.bf-record__head{display:flex;align-items:center;gap:var(--space-3);padding:var(--space-3) var(--space-4);border-bottom:1px solid var(--border);flex-wrap:wrap}
.bf-record__title{margin:0;font:var(--fw-semibold) var(--fs-lg) var(--font-ui);letter-spacing:-.01em}
.bf-record__meta{color:var(--muted);font:var(--fs-sm) var(--font-ui)}
.bf-record__body{padding:var(--space-3) var(--space-4)}
/* The one list component: a glyph marks it, the tone agrees with the glyph, and the lifted
   state is a surface that appears only where a reader points. */
.bf-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:var(--space-2);align-items:start;padding:var(--space-2) 0;border-bottom:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer}
.bf-row:last-of-type{border-bottom:0}
.bf-row:hover,.bf-row:focus-visible{background:var(--surface)}
.bf-row__mark{font:var(--fs-xs) var(--font-mono);line-height:1.6;color:var(--lane-role,var(--dim))}
/* v4's third tier is not a card ink: --dim is the ornament and the canvas-plane label the design
   page draws it as, and it reaches 4.18 on a tinted card — under AA. So a card's id, kind and age
   wear --muted, which is the faintest ink a card may print, and --dim keeps the marks. */
.bf-row__id{font:var(--fs-xs) var(--font-mono);color:var(--muted);margin-right:6px}
.bf-row__title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font:var(--fs-sm)/var(--lh-snug) var(--font-ui);color:var(--text);overflow-wrap:anywhere}
.bf-row__meta{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-2);margin:3px 0 0;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-row__kind{color:var(--muted)}
.bf-row__breaking{color:var(--warn)}
.bf-row__ago{font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-row__reason{display:block;margin-top:3px;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.bf-row__reason[data-tone="accent"]{color:var(--accent)}
.bf-row__reason[data-tone="warn"]{color:var(--warn)}
.bf-row__reason[data-tone="danger"]{color:var(--danger)}
.bf-row[data-current="true"] .bf-row__mark{color:var(--accent)}
.bf-row[data-current="true"] .bf-row__title{font-weight:var(--fw-semibold)}
/* A lane is a head with a tone rule and rows under it — no tray, no fill, no inset edge. */
.bf-lane{display:flex;flex-direction:column;min-width:0}
.bf-lane__head{display:flex;align-items:center;gap:6px;margin:0 0 var(--space-2);padding-bottom:var(--space-1);border-bottom:2px solid var(--lane-role,var(--border));font:var(--fw-semibold) var(--fs-sm) var(--font-ui);color:var(--muted)}
.bf-lane__dot{font-size:var(--fs-xs);line-height:1;color:var(--lane-role,var(--muted))}
.bf-lane__count{margin-left:auto;color:var(--muted)}
.bf-lane__list{display:flex;flex-direction:column;margin:0;padding:0;list-style:none;min-width:0}
.bf-lane__empty{margin:0;padding:var(--space-2) 0;font:var(--fs-xs) var(--font-ui);color:var(--muted)}
/* A section states its tone in the rule it already draws, never in a box around the content. */
.bf-section{display:flex;flex-direction:column;min-width:0}
.bf-section__cap{display:flex;align-items:center;gap:var(--space-2);margin:0;padding:0 0 var(--space-2);border-bottom:1px solid var(--border);font:var(--fw-semibold) var(--fs-sm) var(--font-ui);color:var(--muted)}
.bf-section[data-tone] .bf-section__cap{color:var(--text);border-bottom-width:2px}
.bf-section[data-tone="accent"] .bf-section__cap{border-bottom-color:var(--accent)}
.bf-section[data-tone="warn"] .bf-section__cap{border-bottom-color:var(--warn)}
.bf-section[data-tone="danger"] .bf-section__cap{border-bottom-color:var(--danger)}
.bf-section[data-tone="success"] .bf-section__cap{border-bottom-color:var(--success)}
.bf-section__count{margin-left:auto;font-variant-numeric:tabular-nums}
/* A section row is a reference to a card that also sits in its lane, so it stays secondary. */
.bf-section[data-tone] .bf-row__title{color:var(--muted)}`;
