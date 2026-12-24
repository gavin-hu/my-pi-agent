/**
 * The controls a reader acts with: the one boxed button and its variants, the theme glyph, the
 * bracket a key wears, the tab strip and its page switch, and the field a page types into.
 *
 * A button's 2px bottom edge is the click, so a label can never be mistaken for a tag; the field is
 * a prompt line rather than a box, because a row of them is a form and this kit has no forms.
 */
import { coarsePointer } from "../media.ts";

export const WEB_CONTROL_CSS = `/* A button is an action, and v4 gives it an inset frame rather than a box: the hairline is the
   interactive step of the ladder, so the shape reads as something a reader can press without a
   border box being drawn around a word. The face is the UI's, and the label is a word — not a
   terminal key. */
.bf-btn{appearance:none;border:0;border-radius:var(--radius-control);background:var(--surface);color:var(--text);box-shadow:inset 0 0 0 1px var(--inset-interactive);font:var(--fw-medium) var(--fs-sm) var(--font-ui);line-height:16px;padding:4px 10px;cursor:pointer;transition:transform var(--motion-fast) var(--motion-ease),background var(--motion-fast) var(--motion-ease)}
/* The wash is the accent at 6% (light) and 8% (dark), so a label on it is measured against the plane
   beneath: the accent itself read 4.77 on the canvas, 4.48 on a surface and 4.27 on a raised panel,
   and AA owes a 13px word 4.5 wherever it sits. The label is the text colour and the accent draws
   the border, which is the pairing a current tree row has used all along —
   .bf-tree__row[aria-current]. */
.bf-btn:hover{color:var(--text);background:var(--accent-soft);text-decoration:none}
.bf-btn:active{transform:translateY(1px)}
.bf-btn[aria-pressed="true"]{color:var(--text);background:var(--accent-soft)}
/* A primary action is the accent fill and the ink its palette states for it: AA on both canvases, and
   the mark's violet stays on the fly and the brand line rather than behind a word. */
.bf-btn--primary{background:var(--accent);box-shadow:none;color:var(--on-accent);font-weight:var(--fw-bold)}
.bf-btn--primary:hover{background:var(--accent);filter:brightness(1.08);color:var(--on-accent)}
.bf-btn--danger{box-shadow:inset 0 0 0 1px var(--inset-interactive);color:var(--danger)}
.bf-btn--danger:hover{background:var(--danger);color:var(--on-accent)}
.bf-btn--ghost{border:0;box-shadow:none;background:none;padding:0;font:inherit;letter-spacing:normal;text-transform:none;color:inherit}
.bf-btn--ghost:hover{color:var(--accent);background:none}
/* The theme toggle is the design page's one control that is a shape as well as a word: a pill in a
   rounded track, not a boxed button. One glyph, so the pill is the button's own ends rather than a
   segment of two — the ids and the pressed state the shared script reads are untouched. */
.bf-theme-toggle{border-radius:var(--radius-pill);padding:0 10px;background:var(--surface)}
.bf-theme-toggle:hover{background:var(--accent-soft)}
.bf-btn--icon{min-width:30px;text-align:center;line-height:1}
/* A finger's target is stated here rather than in a page's sheet, and that placement is the whole
   of card 1691: .bf-btn--icon sits in the components layer, a cascade layer outranks specificity, so
   no shell or page rule can widen this box — card 1678 had to restate 44 in the plan page's own block
   for that reason, and every other page that draws an icon button (browse's disclosure, the team
   card's closes, the chrome's key sheet and theme toggle) kept the mouse's 30px target. The query
   is media.ts's, so the wording has one home and no family spells it. */
${coarsePointer(".bf-btn--icon{min-width:44px;min-height:44px}")}
/* The target is the family's, not one variant's. Measured from the tokens, an icon button is 21 (13px
   of glyph at the pinned line-height 1, plus 4+4), a prompt line 21, and the reload 14 — so the
   shortest controls in a header were the ones a reader presses. The floor is a pointer's 24 wherever
   the reader points, and a finger's 44 through the same query above. The two inline variants stay
   out, and for one reason: their box is the row's own line height, so a floor would lift a Copy, a
   reply or a Delete out of the row it acts on. */
.bf-btn:not(.bf-btn--sm,.bf-btn--ghost),.bf-tabs__item,.bf-field--button{min-height:24px}
${coarsePointer(".bf-btn:not(.bf-btn--sm,.bf-btn--ghost),.bf-tabs__item,.bf-field--button{min-height:44px}")}
/* The inline action: a row's Copy, Resolve or Delete sits inside the row's own line height, so
   it is the button at the size of the text it acts on rather than the page's control size. */
.bf-btn--sm{padding:1px 8px;font-size:var(--fs-xs);line-height:normal}
.bf-btn:disabled{opacity:.5;cursor:default}
.theme-glyph{font-size:var(--fs-md)}
/* A key is a bracket, not a key cap: [j] reads as one in mono and needs no drawn box. */
.bf-kbd{font:var(--fs-xs) var(--font-mono);color:var(--text);white-space:nowrap}
.bf-kbd::before{content:"[";color:var(--dim)}
.bf-kbd::after{content:"]";color:var(--dim)}
/* A view switch with no box, no underline and no marker: the current place is the accent and the
   weight, its neighbours muted, and the space of each item's own padding is what keeps two of them
   apart — no edge is drawn beside a word (the house rule: no border-left, no border-top; an edge
   becomes a rule under a thing, ink, a paper tone, an outline, or space). The three ways a strip can
   be current — a tab's aria-selected, a filter's aria-pressed, a route's aria-current — meet in one
   zero-specificity hook, so no component paints one of them and forgets the others, and a page
   still overrides at equal weight. */
.bf-tabs{display:inline-flex;flex-wrap:wrap}
.bf-tabs__item{appearance:none;border:0;background:none;color:var(--ink,var(--muted));font:var(--weight,var(--fw-medium)) var(--fs-sm) var(--font-ui);padding:5px 12px;cursor:pointer;border-radius:var(--radius-sm)}
.bf-tabs__item:where([aria-current="page"],[aria-selected="true"],[aria-pressed="true"]){--ink:var(--accent);--weight:var(--fw-semibold)}
.bf-tabs__item:hover{color:var(--ink,var(--text))}
.bf-tabs__item:disabled{opacity:.5;cursor:default}
/* The count travels with the item's own ink — one ink per cell — and is told apart by size and by
   tabular figures rather than by a second colour. */
.bf-tabs__count{margin-left:2px;font-size:var(--fs-xs);font-variant-numeric:tabular-nums}
/* The caption a page shows above a strip, which is also what names the group. */
.bf-tabs__label{margin:0;font:var(--fw-semibold) var(--fs-sm) var(--font-ui);color:var(--muted)}
/* A filter fills: it answers a question the pane below it asks, so the pressed place is the answer
   rather than one word in a row, and the segments stretch to fill the band they sit in.
   --on-accent on --accent is the pair the label owes AA on; the weight carries the state where a
   background cannot, which is what forced colours is. */
.bf-tabs--fill{display:flex}
.bf-tabs--fill .bf-tabs__item{flex:1 1 auto;justify-content:center}
.bf-tabs--fill .bf-tabs__item:where([aria-pressed="true"],[aria-selected="true"]){--ink:var(--on-accent);background:var(--accent);color:var(--on-accent)}
/* The field is a prompt line: at rest it is text, and the rule arrives on hover or focus, which
   is the focus affordance the boxed field drew with its border. */
.bf-field{display:flex;align-items:baseline;gap:6px;padding:0 0 2px;border-bottom:1px solid transparent;cursor:text}
.bf-field:hover{border-bottom-color:var(--border)}
.bf-field:focus-within{border-bottom-color:var(--accent)}
/* The filter's width is the field's; the push to the row's right end is the control row's, in
   layout.ts. A filter outside a control row is a field at its own width, not a control at the row's
   end, which is why a page with a search in its panel wears the plain field. */
.bf-field--filter{width:15rem}
.bf-field__prompt{color:var(--muted);font-family:var(--font-mono)}
/* The prompt glyph is the kit's own, so a page writes the slot empty and no page spells it. */
.bf-field__prompt::before{content:"❯"}
.bf-field:focus-within .bf-field__prompt{color:var(--accent)}
/* The prompt line as a button: a side panel's "type to jump" control is the field it stands for,
   not an action beside the filter. It keeps the base rule and gains only a button's own facts —
   the label and its key on one line, a pointer, and no user-agent chrome. */
.bf-field--button{width:100%;align-items:center;justify-content:space-between;padding:3px 0 2px;border:0;border-bottom:1px solid transparent;background:none;color:var(--muted);font:var(--fs-sm) var(--font-ui);text-align:left;cursor:pointer}
.bf-field--button:hover,.bf-field--button:focus-visible{border-bottom-color:var(--accent);color:var(--accent)}
.bf-input{border:0;background:transparent;color:var(--text);font:var(--fs-sm) var(--font-ui);width:100%}
.bf-input::placeholder{color:var(--dim)}
/* The field's rule is the ring: a second outline inside it drew a border within a border. */
.bf-field .bf-input:focus-visible{outline:none}
.bf-textarea{width:100%;min-height:72px;padding:var(--space-2);font:inherit;color:var(--text);background:var(--canvas);box-shadow:inset 0 0 0 1px var(--inset-interactive);border:0;border-radius:var(--radius-control);resize:vertical}`;
