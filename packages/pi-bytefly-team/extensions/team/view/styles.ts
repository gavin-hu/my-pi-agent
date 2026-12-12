/**
 * The board page's stylesheet: the shared Bytefly shell and components, then the
 * page-only `board-*` layout rules.
 *
 * Layout only — every colour, size step, and radius is a kit token, so the page
 * follows the theme and `lib/surface/web/web.test.ts`'s "draws every colour through a token"
 * rule holds without an exception here. Colour is a role: a lane states it once in
 * `--lane-role`, and the kit's row mark, lane head and lane dot read that property
 * rather than a rule per shape. The board draws no tray and no card: a lane is a head
 * with rows under it, and the only box on the page is the record in its dialog.
 */

import { LANES } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { BOARD_TONES, LANE_WORDS, type LaneRole } from "../card/tone.ts";
import { motionAllowed, reducedMotion } from "@gavin-hu/pi-bytefly/lib/surface/web/media.ts";
import { pageSheet } from "@gavin-hu/pi-bytefly/lib/surface/web/sheet.ts";

/**
 * The width below which the board shows one lane at a time, with the lane tab rail.
 *
 * Exported, because the CSS media query and the client's two `matchMedia` calls are one
 * question: at 1180 five lanes stop fitting beside each other, and the lanes below the
 * first would be pushed under an 11,000px column.
 */
export const PICKER_MQ = 1180;

/**
 * A lane's colour, from the lane table: one role per lane, held in one custom property
 * and read by the kit's `.bf-lane__head`, `.bf-lane__dot`, the Team tab's swimlane and its
 * rows' marks, and the card dialog's state dot.
 *
 * The lane also owns the card's paper — the soft tone its role names — so a note's colour is
 * the lane it is in and never a decoration of its own: five lanes, five papers, and a card
 * that moves changes colour with the column it lands in. `muted` has no soft tone of its own,
 * and the pool is the quietest lane, so it keeps the raised plane for paper. Exported because a
 * card's paper is what the text on it is measured against, and the suite that measures it reads
 * this table rather than spelling the five tokens again.
 */
export const LANE_PAPER: Record<LaneRole, string> = {
	muted: "--raised",
	warn: "--search-soft",
	accent: "--accent-soft",
	danger: "--danger-soft",
	success: "--success-soft",
};

const LANE_ROLE_CSS = LANES.map((lane) => {
	const role = LANE_WORDS[lane].role;
	return (
		`.bf-lane[data-lane="${lane}"],.bf-row[data-lane="${lane}"],.board-dialog__state[data-lane="${lane}"],.board-dot[data-lane="${lane}"],.board-match[data-lane="${lane}"],.board-lane-word[data-lane="${lane}"]{--lane-role:var(--${role})}` +
		`.bf-row[data-lane="${lane}"]{--note-paper:var(${LANE_PAPER[role]})}`
	);
}).join("\n");

/**
 * The one tone whose sentence is coloured too.
 *
 * A danger row is a refusal or a loss, and that is the row's whole point; a warn row is
 * somebody to ask, where the pill already carries the colour and colouring the sentence as well
 * would spend the reader's attention on the words.
 */
const DECISION_WHY_CSS = `.board-queue__row[data-tone="danger"] .board-queue__why{color:var(--danger)}`;

/**
 * A dialog line's colour, one rule per tone the tone table names.
 *
 * The reason line takes its tone from the reason's kind, the way the card face's does, and the
 * signature takes the tone the table gives an approval: a sign is the card's, not the page's,
 * so it is coloured by the same table rather than by a word chosen here.
 */
const DIALOG_TONE_CSS = BOARD_TONES.map(
	(tone) => `.board-dialog__reason[data-tone="${tone}"],.board-dialog__sign[data-tone="${tone}"]{color:var(--${tone})}`,
).join("\n");

/** The kit's four layers, then the board's own rules. */
export const BOARD_CSS = pageSheet(`
/* The control row: the view switch, the done meter and the quick open, on the kit's rhythm. */
.board-bar{gap:var(--space-3)}
/* The filter is a quick open: the bar wears the kit's prompt line, so the board and the browse
   page offer one control, and the × beside it is the only part of the pair that comes and goes —
   a narrowed board has to say so with the palette shut. */
.board-filter{width:15rem}
/* The toolbar's two ends: the tabs and the gauge are the page's navigation and its progress, and the
   quick open is its one action. Both groups packed left, which left the row's right half a hole and put
   the search where a reader does not look for one. The page's own class only: the shell's zones are the
   kit's, so the page says where its two groups sit and never how a row is built. */
.board-bar{justify-content:space-between}
/* A query is the one thing here that grows: the label elides rather than pushing the tabs off the row. */
.board-filter > span{max-width:12rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.board-filter-clear{color:var(--muted)}
.board-filter-clear:hover,.board-filter-clear:focus-visible{color:var(--accent)}
/* The palette: a prompt line, the ranked list, and the line that counts it. A column narrow
   enough that the title, the lane and the owner stay one line each. */
.board-filter-dialog__panel{width:min(560px,100%)}
/* One match, on one line: the number a transcript prints, the lane in its own colour, what it
   says, and whose it is at the far edge. The whole row is the control, so it keeps a 24px target. */
.board-match{display:flex;align-items:baseline;gap:var(--space-2);min-width:0;min-height:24px;padding:var(--space-2) var(--space-4);cursor:pointer;font:var(--fs-sm) var(--font-ui)}
.board-match[aria-selected="true"]{background:var(--accent-soft)}
.board-match__ref{flex:0 0 auto;color:var(--muted);font-family:var(--font-mono)}
.board-match__lane{flex:0 0 auto;color:var(--lane-role,var(--muted))}
.board-match__title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
/* The matched letters, not the whole title: the needle is why the row is here. Weight and an
   underline rather than an accent of their own, so they read on the selected row's accent-soft
   band as well as on the panel behind the others — the mark has to survive both. */
.board-match__title mark{background:none;color:inherit;font-weight:var(--fw-semibold);text-decoration:underline;text-underline-offset:2px}
.board-match__owner{flex:0 0 auto;margin-left:auto;color:var(--muted)}
.board-progress{margin:0}
.board-picker{display:none}

/* The main pane is this page's only child of the shell, so it grows to fill the
   column and the footer stays at the bottom however short the board is. */
.board-main{flex:1 1 auto;padding-top:0}
/* One panel per tab; the shell's main pane is the only scroll box. */
.board-panel{display:flex;flex-direction:column;min-width:0;padding-top:var(--space-5)}
.board-panel[hidden]{display:none}
.board-no-cards{max-width:32rem;margin:auto;padding:var(--space-8) var(--space-6)}
/* One way back out of a filter that matched nothing, under the sentence that says so. */
.board-no-cards .bf-btn{margin-top:var(--space-2)}

/* Lanes: a head with a tone rule and boxes under it, spaced rather than ruled. A lane is
   sized by the work it holds rather than by its share of the row, so one holding nothing
   narrows to a rail and hands the width to the lanes carrying rows. The row stretches its
   lanes rather than starting them: a head pins inside its own lane's box, so a lane holding
   two cards would otherwise carry its head off the top of the screen while the reader walks
   a long one — the four quiet lanes' names and counts gone with it. */
.board-lanes{display:flex;flex-wrap:nowrap;gap:var(--space-4);align-items:stretch}
/* The face is the note's index, not its record: what it is, what it says, where it is, what it
   owes, and whose it is. A card is as tall as it draws — a one-line title makes a shorter note
   than a two-line one — and the line every card shares is the state row. */
.board-lane{--lane-count:0}
/* The face's boxes are the lane's: every lane that holds a card draws the note from them. The status
   box is the one that is not optional — the row is on every card, blank when the card owes nothing —
   while the others follow the content. The face height variable is the skeleton's estimate now, not
   a height: the row is as tall as the boxes it draws. */
.board-lane,.board-team .bf-lane{--face-top:calc(var(--fs-xs) * var(--lh-normal));--face-title:calc(var(--fs-base) * var(--lh-snug) * 2);--face-hints:calc(var(--fs-xs) * var(--lh-normal));--face-status:calc(var(--fs-xs) * var(--lh-normal));--face-meta:calc(var(--fs-xs) * var(--lh-normal));--face-h:calc(var(--face-top) + var(--face-title) + var(--face-hints) + var(--face-status) + var(--face-meta) + var(--space-1) * 4);display:flex;flex:1 1 0;flex-grow:calc(1 + min(3, var(--lane-count)));flex-direction:column;min-width:0;transition:flex-grow 200ms ease}
/* A lane head pins to the pane: one scroll box, and every lane is as tall as the board, so
   its heads are the landmarks in it for the whole scroll. The lane's tone is the 2px rule under the
   word and nothing else: a rail beside the head was tried and dropped — it drew the lane's role as a
   margin and made a dense board read as a stack of tabs. */
/* One caption spec — gap 8, padding-bottom 4, the 2px role rule, 8 to the first row — and one
   spine: the head's text sits on the cards' text edge, so the paper may bleed to the lane's left
   edge while every word in the lane lines up. */
.board-lane .bf-lane__head{position:sticky;top:0;z-index:1;background:var(--canvas);gap:var(--space-2);padding-inline:var(--space-3)}
.board-lane .bf-lane__empty{padding-inline:var(--space-3)}
/* The lane count is a count, not a design token: the client sets it from the snapshot and
   declares its default here, so a lane whose count never arrived is an ordinary lane
   rather than a variable nobody defines. */
.board-lane[data-empty="false"][data-folded="false"]{min-width:14rem}
/* The rail: a dot, a word, and a count — the fact that the lane is showing nothing, not a
   tray. A lane is a rail when it holds no rows and when it is folded, because both say the
   same thing: there is nothing here to read. */
.board-lane[data-empty="true"],.board-lane[data-folded="true"]{flex:0 0 8.5rem}
/* The fold control is the only thing in the head that acts, and a 16px line is a poor target:
   the padding gives it 24px without growing the row it sits in. */
.board-lane__toggle{appearance:none;display:flex;align-items:center;gap:var(--space-2);border:0;background:none;padding:0;margin:0;min-height:24px;font:inherit;color:inherit;cursor:pointer}
.board-lane__toggle:hover{color:var(--accent)}
.board-lane__toggle::after{content:"▾";margin-left:2px;font-size:var(--fs-sm);color:var(--muted)}
.board-lane__toggle:hover::after{color:var(--accent)}
.board-lane__toggle[aria-expanded="false"]::after{content:"▸"}
/* A pulled lane's count, the pens it waits on, and the cap: three facts in the head's own line. The
   count leads, so the debt is quiet beside it; a lane at its limit says so in the count's own colour,
   because "3/3" read exactly like "1/3" until it did. */
.board-lane__signs{flex:0 0 auto;color:var(--muted);font-variant-numeric:tabular-nums}
.board-lane__signs[hidden]{display:none}
/* The pool's split and what a sweep can take: counts on the head they judge, nowrap and ellipsised
   so a long clause cannot grow the sticky 30px line a caption is measured against. */
.board-lane__split,.board-lane__sweep{flex:0 1 auto;min-width:0;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.board-lane__split[hidden],.board-lane__sweep[hidden]{display:none}
.board-lane__foot{margin:var(--space-2) 0 0;padding-inline:var(--space-3);color:var(--muted);font:var(--fs-xs) var(--font-ui);line-height:var(--lh-normal)}
.board-lane__foot[hidden]{display:none}
.board-lane__foot-count{color:var(--warn);font-variant-numeric:tabular-nums}
/* The lane a card is in, in the board's colour: the lane head's word, so the column points into
   the board. Ink, not an edge — no chip, no border, no control. */
.board-lane-word{color:var(--lane-role,var(--muted));font:var(--fs-xs) var(--font-ui);white-space:nowrap}
.bf-lane__count[data-tone="warn"]{color:var(--warn)}

/* A card is a note: a tinted rectangle with no edge drawn round it, set off from its
   neighbours by the gap alone, so the lane shows paper and space rather than a grid of lines.
   Its height is its content's — the boxes it draws plus the padding — so a lane of notes is as
   ragged as the cards are, and the state row is the line they all share. */
.bf-lane .bf-lane__list{gap:var(--space-2)}
.bf-lane .board-row{grid-template-columns:minmax(0,1fr);overflow:hidden;padding:var(--space-2) var(--space-3);background:var(--note-paper);border:0;border-radius:var(--radius-md)}
/* The card the reader walked to wears the accent outside its edge; a card a peer's write just
   moved wears it inside, so the two never read as one state. */
.bf-lane .board-row[data-current="true"]{outline:2px solid var(--accent)}
/* A card whose file moved since the last frame is marked for a breath: a peer's write is news,
   and where it landed is the whole of what a live board owes a reader. A ring rather than a
   fill, because the face is now the lane's paper — a fill would repaint the paper this card is
   identified by, and on Execute's own accent-soft paper it would paint nothing at all. A ring
   also cannot be swallowed by a background rule at equal specificity, whatever order the two
   land in. The mark leaves with its attribute, so the rule states a colour and no timing. */
.bf-lane .board-row[data-changed="true"]{outline:2px solid var(--accent);outline-offset:-2px}
/* A card lifts toward the pointer — two pixels and the kit's first elevation, the design page's own
   card hover. A lift is a movement that answers a pointer, so it is stated under motionAllowed:
   a reader who asked for less motion keeps the card still, which is why the elevation is not on the
   card's own rule above either. */
${motionAllowed(
	".bf-lane .board-row{transition:transform var(--motion-base) var(--motion-ease),box-shadow var(--motion-base) var(--motion-ease)}\n.bf-lane .board-row:hover{transform:translateY(-2px);box-shadow:var(--shadow-1)}",
)}
/* A card that is its own sheet wears the lane's ink on its number — a plan card, whose contract is
   being written. It used to wear a 2px stripe above itself, and a rule belongs under a thing, never
   over one: the ink says the same fact without an edge. The record's opt-in attribute is unchanged,
   so the mail row that took it keeps its accent paper and loses the stripe with the plan card. */
.bf-lane .board-row[data-rule="brand"] .bf-row__id{color:var(--lane-role,var(--accent))}
/* A card's body is the note's column: what it is, what it says, where it is, what it owes, whose
   it is — in that order, and the card ends where the last line ends. */
.board-row__body{display:flex;flex-direction:column;gap:var(--space-1);min-width:0}
/* The note's head: what it is, in the order a reader sorts a lane by — its number, the kind of
   work with its breaking marker, and the order it is in. */
.board-row__top{display:flex;align-items:baseline;gap:var(--space-2);margin:0;min-width:0;font:var(--fs-xs) var(--font-ui);white-space:nowrap;overflow:hidden}
/* The number is never dropped; the kind and the order are what give way in a narrow lane. */
.board-row__top > :not(.bf-row__id){flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
.board-row__top > .bf-row__id{flex:0 0 auto}
.board-row__head{display:flex;align-items:baseline;gap:var(--space-2);margin:0;min-width:0}
/* The title is the one line a note is about, so it takes the largest and heaviest ink on the
   face: the rank beside the number is an index, and a card read by its order tells a lane of
   twenty-five nothing about what any of them says. */
.board-row__head .bf-row__title{appearance:none;border:0;background:none;padding:0;text-align:left;cursor:pointer;font-size:var(--fs-base);font-weight:var(--fw-medium)}
.board-row__head .bf-row__title:hover{color:var(--accent)}
.board-row[data-lane="done"] .bf-row__title{color:var(--muted)}
.board-row[data-visited="true"] .bf-row__title{color:var(--muted)}
.board-row[data-current="true"] .bf-row__title{color:var(--text)}
/* How much history the row carries and how recent it is: a count and a stamp, in the
   meta line's own voice, so a row with ten notes cannot look like one with none. */
.board-row__notes{display:inline-flex;align-items:baseline;gap:var(--space-1);font-variant-numeric:tabular-nums}
/* An order is a word beside the name rather than a second tag, so who holds a row and
   how urgent it is are two shapes a reader tells apart at a glance. It wears its colour and
   keeps the number's weight: the title carries the face, and a rank at the title's own heft
   would be the loudest ink on a card that is about what the card says. */
.board-row__priority{font:var(--fw-normal) var(--fs-xs) var(--font-ui)}
.board-row__priority--high{color:var(--warn)}
.board-row__priority--low{color:var(--dim)}
/* A path has no spaces to break at, so the title breaks inside a word rather than overflowing. */
.board-row__head .bf-row__title{overflow-wrap:anywhere}
/* A hint line is one line: a lane narrower than its paths clips them rather than growing the
   face, and each hint's whole path is on its own hover and in the plus-N list beside it. */
.board-row__paths{display:flex;flex-wrap:nowrap;gap:var(--space-1) var(--space-2);margin:2px 0 0;padding:0;list-style:none;max-height:var(--face-hints);overflow:hidden}
/* A tag is one line and nowrap by design, so an owner label or a path longer than the row
   would spill past it: clipped to the row instead, with the whole of it on the hover title. */
.board-row__paths li{min-width:0;max-width:100%}
.board-row__paths .bf-tag{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;font-family:var(--font-mono)}
/* The +N marker is the row's trailing element, not another hint: pushed to the end, so a
   wrap never leaves it alone under the paths it counts. */
.board-row__more{margin-left:auto}
/* The meta line is the note's footer: whose it is at one end, when it was last written with the
   history beside it at the other. One line, clipped rather than wrapped, so a narrow lane never
   grows the note. The holder wears no chip: a leading bar is what a path wears. */
.bf-lane .bf-row__meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);margin:0;line-height:var(--lh-normal);max-height:var(--face-meta);overflow:hidden;white-space:nowrap}
.board-lane .bf-row__meta > .board-row__owner{flex:0 0 auto;color:var(--text)}
.board-lane .bf-row__meta > [data-at]{margin-left:auto}
.board-lane .bf-row__meta .board-row__notes{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}
/* The state row is on every card: what the card owes somebody, or the blank line where it would go.
   It wraps rather than clips (card 1327): the sentence is the record's own and the record bounds it —
   a park is one line of 200 characters — so a card that owes somebody finishes the sentence, while
   the row keeps the line a card that owes nothing reserves. The face height variable stays the
   skeleton's estimate: a placeholder draws no sentence. A note is prose, so a note-kind reason lives
   in this row for the description and is never drawn. Layout only — the kit's data-tone rules are one
   class less specific than this rule, so a colour stated here would mute every warn and danger line
   without a test failing. */
.bf-lane .bf-row__reason{display:block;min-height:var(--face-status);margin:0;overflow-wrap:anywhere}

/* One lane role per lane, set once and read by the kit's mark, head and dot — and by the word a
   needs-you row prints, which is why its selector is in the generated list rather than a table. */
${LANE_ROLE_CSS}
/* A danger row's sentence wears the tone the table gives its kind. */
${DECISION_WHY_CSS}

/* The Team tab: the board's columns seen from the other side.
   One card, five papers, one head. A card is the board's lane block — a tinted ground with no
   edge, told from the next by the gap alone, its facts in the same order: what it is, what it
   says, whose it is and when. The only line the page draws is a deck's head, and it is drawn
   as the board's lane head: a role dot, the word, the count, and the role's rule. */
.board-team{--paper:var(--raised);--team-pad:var(--space-2) var(--space-3);--team-row-h:calc(var(--fs-xs) * var(--lh-normal) + var(--space-2) * 2);min-width:0}
/* Each column's role, which its head and its cards read: people are the quiet plane, the queue
   is the warning colour, and what arrived is the accent. A pane inherits its own tone. */
.board-team__column[data-column="agents"]{--lane-role:var(--muted)}
.board-team__column[data-column="active"]{--lane-role:var(--warn)}
.board-team__column[data-column="activity"]{--lane-role:var(--accent)}
.board-team .bf-section[data-tone="warn"]{--lane-role:var(--warn)}
.board-team .bf-section[data-tone="accent"]{--lane-role:var(--accent)}
.board-team .bf-section[data-tone="danger"]{--lane-role:var(--danger)}
/* A deck's head is the board's lane head — its line, its ink and its mark, with no rail: a caption
   is a caption, and the lane's tone lives in the rule under the word. The height is the lane head's,
   written as its three parts rather than as 30: the fold target the board's head carries (24) + the
   pad under the word (4) + the 2px rule. A caption has nothing to press, so without it the two heads
   would move 8px apart on a tab switch — as a sum, it moves with either part instead of drifting. */
.board-team .bf-section__cap{position:sticky;top:0;z-index:1;min-height:calc(var(--space-6) + var(--space-1) + 2px);align-items:center;gap:var(--space-2);padding:0 var(--space-3) var(--space-1);border-bottom:2px solid var(--lane-role,var(--border));background:var(--canvas);color:var(--muted)}
/* The word is muted inside a toned pane too: a head's tone is the rule's and never the word's, so a
   pane's caption cannot be darker than the column it sits in. */
.board-team .bf-section[data-tone] .bf-section__cap{color:var(--muted)}
/* A head counts the board's way: the number is the same ink as the lane head's count it answers to,
   because a tab switch must not move a colour. v4's faintest card ink is --muted. */
.board-team .bf-section__cap .bf-section__count{color:var(--muted)}
/* A head's dot: the lane's own glyph, in the lane's role — the one mark on the page. */
.board-team .bf-section__cap .bf-lane__dot{font-size:9px;line-height:1;color:var(--lane-role,var(--muted))}
/* A card. Not the board's note — that one is a lane's, below — but the same block: paper,
   corners, padding, and the gap as the only thing between two of them. */
.board-team .bf-row:not(.board-row):not(.board-agent){display:flex;flex-wrap:wrap;align-content:center;align-items:center;gap:var(--space-1) var(--space-2);min-width:0;padding:var(--team-pad);background:var(--paper);border:0;border-radius:var(--radius-md);cursor:pointer}
.board-team .bf-row:not(.board-row):focus-visible{outline:2px solid var(--accent)}
/* The machines, as one line after the roster: a machine is where a session is, never a member, so it
   wears no card, no monogram and no pill — the line, its word and its ages are the whole of the fact.
   No rule above it: a reader sees the sessions end because the line says "elsewhere", and a rule
   there would be an edge over a thing. */
.board-team__elsewhere{display:block;margin-top:var(--space-4);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
/* A person is two columns — the monogram, then everything else — so it keeps its own grid. */
.board-team .bf-row.board-agent{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start}
/* A lane head inside a swimlane is a deck head one level down: the same dot, no rule of its
   own, because the deck above it already carries the line. */
.board-team .bf-lane__head{border-bottom:0;margin:0;font:var(--fw-semibold) var(--fs-xs) var(--font-ui);color:var(--muted)}
.board-team__grid{display:grid;grid-template-columns:minmax(0,18rem) minmax(0,1fr) minmax(0,20rem);gap:var(--space-5);align-items:start;min-width:0}
/* The Mails tab draws one column, so it takes the grid's whole width: with the agents and the queue hidden,
   grid auto-placement puts the activity column in the first 18rem track and leaves the rest of a desktop
   window empty - the tab was never seen at a desk wide enough to show it (card 1655). Stated here, against the
   grid's own tracks, and keyed off the document's data-view attribute, which live.ts writes and page.ts
   renders: two attributes and a class against the queries' one class, so one rule holds at every width
   instead of a second query that the next tab would have to be added to. */
html[data-view="mail"] .board-team__grid{grid-template-columns:minmax(0,1fr)}
/* The Members tab draws two columns, so the third track is a rail nothing stands in: the queue would stop
   20rem short of the window's edge with a blank band beside it. The width the queue gets is the whole of
   what is left, which is what the column asks for anyway - it is the queue's measure, not a cap. */
html[data-view="roster"] .board-team__grid{grid-template-columns:minmax(0,18rem) minmax(0,1fr)}
/* A column's first child is its caption, and a caption is a head: it owns the 8px under its rule,
   the step a lane head gives its rows. Every box under it is a section at the tab's own 12px, and
   the first one sits on the caption's margin rather than on a step of its own. */
.board-team__column{display:flex;flex-direction:column;min-width:0}
.board-team__column > :first-child{margin-bottom:var(--space-2)}
.board-team__column > * + *{margin-top:var(--space-3)}
.board-team__column > :first-child + *{margin-top:0}
.board-team__empty{margin:0;font:var(--fs-sm)/var(--lh-relaxed) var(--font-ui);color:var(--muted)}
.board-team__skeleton{height:4.5rem;border-radius:var(--radius-md);background:var(--raised)}

/* PEOPLE — one card per session: who it is, what it holds, and what it owes. The paper is the
   session's presence, so a column of people reads before a word is: the quiet plane for a session
   that is here, the refusal for one that is gone. A turn is the ring a landed write wears and never
   the paper: a busier session is not a worse one, and the accent wash a turn would take is the colour
   the monogram is already measured against — tone on tone, a mark with no ground to sit on. */
.board-team__agents{display:flex;flex-direction:column;gap:var(--space-2);margin:0;padding:0;list-style:none}
.board-agent{--paper:var(--raised);display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;border:0;border-radius:var(--radius-md);padding:var(--team-pad);background:var(--paper)}
.board-agent[data-state="gone"]{--paper:var(--danger-soft)}
/* The turn, as the card's own edge: the ring this page draws around a card a peer's write just moved
   (the data-changed rule a lane's note wears above), held for the whole turn rather than for the
   breath that mark lasts, because a turn is a state where an arriving write is news. Inside the edge
   and not outside it, which is the distinction the two rings already draw: the card the reader
   walked to wears its ring outside, and what happened to a card wears it inside. A ring and never a
   ground, for the reason the paper is presence — gone is the one judgement a card's ground carries.
   Its own attribute, because data-state carries presence and is never working. */
.board-agent[data-working="1"]{outline:2px solid var(--accent);outline-offset:-2px}
.board-agent[data-state="quiet"] .board-agent__name{color:var(--muted)}
.board-agent[data-lead="1"] .board-agent__monogram{background:var(--accent);color:var(--on-accent)}
.board-agent__body{display:flex;flex-direction:column;gap:var(--space-2);min-width:0}
.board-agent__head{display:flex;align-items:center;gap:var(--space-2);min-width:0}
/* Two letters, in the mono face: a monogram is identity, the note's number in the place a
   name lives, so it stays where the board's card keeps its id. A label on the accent wash is the
   text colour — the accent on it read 4.27 on this raised paper — and the lead's own monogram is
   the one that fills instead, --on-accent on --accent, which is a different mark for a different
   reason. */
.board-agent__monogram{display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;min-width:1.5rem;height:1.5rem;padding:0 var(--space-1);background:var(--accent-soft);color:var(--text);font:var(--fw-semibold) var(--fs-xs) var(--font-ui);text-transform:uppercase}
.board-agent__name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text);font:var(--fw-semibold) var(--fs-sm) var(--font-ui)}
/* The state is the card's foot's opposite end: a word beside a dot, never a colour alone. */
.board-agent__head .board-agent__state{margin-left:auto;flex:0 0 auto}
.board-agent__chips{display:flex;flex-wrap:wrap;align-items:center;gap:var(--space-1) var(--space-2);font:var(--fs-xs) var(--font-ui)}
.board-agent__state{display:inline-flex;align-items:center;gap:var(--space-1);color:var(--muted);font-variant-numeric:tabular-nums}
.board-agent__mail{color:var(--accent);font-variant-numeric:tabular-nums}
/* What the session holds is the card's body: one line per card, the lane as a mark beside it. */
.board-team__missions{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.board-team__mission,.board-team__none{display:flex;align-items:center;gap:var(--space-2);min-width:0;color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-team__mission-ref{color:var(--text)}
.board-team__mission-age{margin-left:auto;color:var(--dim);font-variant-numeric:tabular-nums}
/* An age is a duration, not a phrase: tabular figures, so two rows' minutes line up. */
.board-stamp{margin-left:auto;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}
/* A session holding nothing still draws the line its cards would — the same first-child edge a
   mission line's number sits on, since no bar stands in front of one now. */
.board-team__none{color:var(--dim)}
/* The one "there is more" control: the folded history card, a deck's tail, a queue's end. */
.board-fold{appearance:none;display:inline-flex;align-items:center;gap:var(--space-2);width:auto;margin:0;padding:0;min-height:24px;border:0;background:none;color:var(--muted);font:var(--fs-xs) var(--font-ui);text-align:left;cursor:pointer}
.board-fold:hover{color:var(--text)}

/* The seat with nobody in it: an office, not a session, so it wears no agent card — and its mark is a
   plain plane rather than the wash a person's monogram takes, because the ring beside it is the whole
   of the claim that nothing is there. */
.board-seat[data-seat="vacant"] .board-agent__monogram{background:var(--surface);color:var(--muted)}

/* One dot for one state, wherever it is drawn: an agent's pill, a recipient, an owner. A record
   that is not there is a hollow ring, never a colour. */
.board-dot{flex:0 0 auto;width:8px;height:8px;background:var(--muted)}
.board-owner{display:inline-flex;align-items:center;gap:var(--space-1);min-width:0;color:var(--muted)}
.board-dot[data-state="live"]{background:var(--success)}
.board-dot[data-state="quiet"]{background:var(--warn)}
.board-dot[data-state="gone"]{background:var(--danger)}
.board-dot[data-state="absent"],.board-dot[data-state="unknown"]{background:transparent;box-shadow:inset 0 0 0 1px var(--border-strong)}
/* A lane dot is a glyph in the lane's role, not a filled square. */
.board-dot[data-lane]{background:none;color:var(--lane-role,var(--muted))}

/* NEEDS YOU — the seat's own queue as one column of asks: one list, and every row two lines — the
   id and the title, then the facts the queue exists for: the ask's pill, the kind, the reason
   printed rather than hovered, the owner and one age. An ask is not a card and wears none: the row
   sits on the column's own ground, space is what separates it from the next, and the tone is left
   to the pill and a danger row's sentence. The list is homogeneous — every row is a move only the
   seat can finish — so it carries no head of its own: the column's caption counts it, and the
   swimlanes under it keep their own count under a plain label. */
/* One column, always: one list, so its shape does not depend on which kinds the board holds. */
.board-queue{display:flex;flex-direction:column;gap:var(--space-3);min-width:0;padding-inline:var(--space-3)}
/* The control that carries the list's tail sits under the rows it left out, one step off them. */
.board-queue > .board-fold{margin-top:var(--space-1)}
/* The disclosure draws its own mark, so the control's text stays its words (and the state the
   tests read). An open list points down; a folded one points right at what it hides. */
.board-queue > .board-fold::before{content:"▸";font-size:9px}
.board-queue > .board-fold[aria-expanded="true"]::before{content:"▾"}
.board-queue .bf-lane__list{gap:var(--space-2)}
/* A label over the swimlanes: the column's second group — cards rather than asks — so its count is
   not read as another head for the queue. */
.board-team__board{margin:var(--space-3) 0 0;color:var(--muted);font:var(--fw-semibold) var(--fs-xs) var(--font-ui)}
/* Nothing to say still says it: the sentence is the queue's own paragraph. */
.board-queue > .board-team__empty{margin:0}
/* Two lines, two blocks: the title's, and the facts'. The six columns before this spent 330 px of
   a 704 px row before the title could have a pixel, so every desktop title was elided; a title on
   its own line reads whole, and the facts it was competing with — the id, the pill, the kind, the
   reason, the owner, the age — have the line the reason already ran on. The row spans the column:
   card 784 capped it at a readable measure at 2K, which left the age 800 px from the column's edge
   on a short ask, and gavin lifted the cap — the column is the queue's measure, and the row is the
   column's. */
.board-queue__row{display:flex;flex-direction:column;gap:var(--space-1);min-width:0}
/* The title's line: the id, then the row's one control, which is 24 px tall even where its text is
   21 because the row's only target was 18 — smaller than the kit's own fold. */
.board-queue__head{display:flex;align-items:center;gap:var(--space-2);min-width:0}
.board-queue__ref{display:inline-flex;align-items:baseline;gap:var(--space-1);flex:0 0 auto;color:var(--muted);font:var(--fs-xs) var(--font-mono)}
.board-queue__head .bf-row__title{display:block;flex:1 1 auto;min-width:0;min-height:24px;line-height:24px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;appearance:none;border:0;background:none;padding:0;text-align:left;cursor:pointer;color:var(--text);font-weight:var(--fw-medium)}
.board-queue__head .bf-row__title:hover{color:var(--accent)}
/* The facts line: the pill, the kind, the sentence, the owner, the age. The age takes the row's
   right edge, so a column of ages survives a one-line reason. */
/* The facts line is one size: the pill, the kind, the reason, the owner and the age are all 12px,
   because the kind and the owner used to inherit the column's 15px and put three things on one row
   at title size — while the sentence the queue exists for was the smallest. 16px is the line, so a
   one-line row is the same height whatever optional parts a card carries. */
.board-queue__facts{display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-1) var(--space-2);min-width:0;font:var(--fs-xs) var(--font-ui);line-height:16px}
/* The labels are the row's scan key and its left column: a track the width of the widest pair this
   queue produces at 12px ("needs approval" + "feature · breaking" is about 191px), so the reason
   starts at one x on every row instead of following whatever the pill and kind happen to measure. A
   pair wider than the track shrinks it rather than being cut. */
.board-queue__labels{display:flex;align-items:baseline;gap:var(--space-1) var(--space-2);flex:0 1 13rem;min-width:0}
/* The pill and the reason set their own font shorthand, which resets line-height to normal; the
   facts line's 16px has to reach them too, or a row with no owner is 15 instead of 16 and the
   rhythm splits again. */
.board-queue__facts .bf-tag,.board-queue__facts .board-queue__why{line-height:16px}
.board-queue__facts > .board-stamp{margin-left:auto;font:var(--fs-xs) var(--font-ui)}
/* The sentence is bounded to two lines: it is the row's reason, not its content, and one 400-char
   chain of blockers drew five. The whole of it is on the hover and in the description the title
   points at; a browser without the clamp prints it whole — height lost, never words. */
.board-queue__why{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;flex:1 1 0;min-width:0;margin:0;color:var(--muted);font:var(--fs-xs) var(--font-ui)}
/* MOVING — the board's own card, in a lane one column narrower: the shape, the paper and the
   order come from the lane rules above, so this column is the board at a glance. */
.board-team__lanes{display:flex;flex-direction:column;gap:var(--space-3);min-width:0}

/* MAIL and WHAT HAPPENED — one line each, one height, the age at the foot's edge. */
.board-team__pane-body{display:flex;flex-direction:column;gap:var(--space-1);min-width:0}
/* A pane's caption owns the same step a deck's does, which is what makes the two read as one kind of
   head: the deck gives its rows 8px (the space-2 step under the caption above), so the pane's own 4px
   gap plus this margin is the same 8px — a head a row sits no closer to than the row below it. */
.board-team__pane-body > .bf-section__cap{margin-bottom:var(--space-1)}
.board-team__waiting,.board-team__recent{display:flex;flex-direction:column;gap:var(--space-2);margin:0;padding:0;list-style:none}
.board-mail__body{min-width:0}
/* A pressed row opens the message under itself: whole, wrapped, and at the row's own size, so the
   reader stays where they pressed and a narrow window reads it in place rather than in a dialog. */
.board-mail__open{margin:var(--space-1) 0 0;color:var(--text);font:var(--fs-xs)/var(--lh-relaxed) var(--font-ui);white-space:pre-wrap;overflow-wrap:anywhere;flex:1 0 100%}
.board-mail,.board-event{flex-wrap:nowrap;align-items:baseline;min-height:var(--team-row-h);color:var(--muted);font:var(--fs-xs) var(--font-ui)}
.board-mail{--paper:var(--accent-soft)}
.board-event{--paper:var(--raised)}
.board-mail__from{max-width:9ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}
.board-mail__arrow{color:var(--dim)}
.board-mail__to{display:inline-flex;align-items:center;gap:var(--space-1);min-width:0}
.board-event__ref{color:var(--muted);font-family:var(--font-mono)}
.board-event__what{min-width:0;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* The row's own line is the fact: an event or a message is one line, so it never wraps. */
.board-mail > .bf-row__meta,.board-event > .bf-row__meta{display:flex;flex-wrap:nowrap;align-items:baseline;gap:var(--space-2);min-width:0}

/* The card dialog: the record of one card, as the questions a reader asks of it — what it
   promises, where to start, what it is tied to, what has happened, and what was said.
   Nothing here scrolls on its own — the kit's body is the one scrollbar. */
/* A little taller than the kit's default: this dialog is the only place a whole card —
   its facts, its plan, and every note it kept — can be read. */
.board-dialog__panel{position:relative;width:min(720px,100%);max-height:84vh;background:var(--raised);box-shadow:var(--shadow-2)}
/* The title takes the row's slack and keeps half of it whatever the meta asks for: the meta is
   nowrap text with no floor of its own, so the font that draws it is the one that decided how much
   of the row the title got — the same page on Linux lost the title's half to a wider family. Half
   is the floor now, and the meta wraps beneath the title when it needs the width, which is what a
   fixed spacer in the head used to prevent: it grew first, so a long title wrapped in the column
   that was left over. The close sits out of the flow in the panel's corner — pinned rather than
   last in the line, so a meta that wraps cannot carry it mid-header — and the right padding keeps
   the title clear of it: the kit's icon button is 30px wide, drawn from its own corner. */
.board-dialog__head{flex-wrap:wrap;align-items:baseline;row-gap:var(--space-1);padding-right:calc(var(--space-4) + 30px + var(--space-2))}
.board-dialog__head h2{flex:1 1 22ch;min-width:50%;font-size:var(--fs-lg);line-height:var(--lh-tight);overflow-wrap:anywhere}
.board-dialog__head #card-dialog-close{position:absolute;top:var(--space-2);right:var(--space-4)}
.board-dialog__id{font:var(--fs-sm) var(--font-mono);color:var(--muted)}
.board-dialog__body{display:flex;flex-direction:column;gap:var(--space-4);padding-bottom:var(--space-4)}
.board-dialog__section{display:flex;flex-direction:column;gap:var(--space-2);min-width:0}
/* The heading is a label, not a headline: the title above it is the only headline here. */
.board-dialog__heading{display:flex;align-items:baseline;gap:var(--space-1);margin:0;padding-bottom:var(--space-1);border-bottom:1px solid var(--border);font:var(--fw-semibold) var(--fs-xs) var(--font-ui);color:var(--text)}
.board-dialog__count{font:var(--fs-xs) var(--font-ui);color:var(--dim)}
/* The ladder: labels size to the longest one in the section they belong to, values take the
   width that is left, and every row starts at the same column. */
.board-dialog__facts{display:grid;grid-template-columns:minmax(6.5rem,max-content) minmax(0,1fr);gap:var(--space-1) var(--space-3);margin:0;align-items:baseline}
.board-dialog__facts dt{font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.board-dialog__facts dd{margin:0;min-width:0;font:var(--fs-sm) var(--font-ui);color:var(--text)}
/* A path is a value like any other, but a long one elides on its single line and keeps the
   whole of itself on the hover title. */
.board-dialog__value{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* The card face's reason sentence, whole: the one fact that says what happens next. */
.board-dialog__reason{margin:0;max-width:68ch;font:var(--fs-base)/var(--lh-relaxed) var(--font-ui);color:var(--text);overflow-wrap:anywhere}
/* The contract is the promise, so its three lines read at body size and wrap inside their
   column: a promise clipped to one line is a promise a reader cannot check. */
.board-dialog__contract dd{font:var(--fs-base)/var(--lh-relaxed) var(--font-ui);overflow-wrap:anywhere}
/* Who signed it, under what they signed: quiet until a tone says otherwise. */
.board-dialog__sign{margin:0;max-width:68ch;font:var(--fw-medium) var(--fs-sm) var(--font-ui);color:var(--muted)}
/* The tone rules come after the base rules, which is what makes them win. */
${DIALOG_TONE_CSS}
/* A plan path and the ids a card waits for are code, and a reader copies them. */
.board-dialog__plan{font-family:var(--font-mono)}
.board-dialog__paths{display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-2);margin:0;padding:0;list-style:none;min-width:0}
.board-dialog__paths li{min-width:0;max-width:100%}
/* A path is code, not a label: the owner is a tag of prose, a path is something you type. */
.board-dialog__path{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom;font-family:var(--font-mono)}
.board-dialog__notes{display:flex;flex-direction:column;gap:var(--space-3);margin:0;padding:0;list-style:none}
/* One rule between notes, under the note above it: wrapped prose used to run one note into the
   next, and a rule between two things belongs under the first. Bottom edge, so the last note keeps
   none and the first keeps no reset. */
.board-dialog__note{padding-bottom:var(--space-3)}
.board-dialog__note:not(:last-child){border-bottom:1px solid var(--border)}
/* The sentence is the record, so it reads at body size on a measure, not the full 720px. */
.board-dialog__note-text{margin:0 0 var(--space-1);max-width:68ch;font:var(--fs-base)/var(--lh-relaxed) var(--font-ui);color:var(--text);overflow-wrap:anywhere;white-space:pre-wrap}
/* Who and when is the footnote of the note above it. */
.board-dialog__note-foot{display:flex;align-items:baseline;gap:var(--space-2);margin:0;max-width:68ch}
.board-dialog__note-by{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--muted)}
.board-dialog__note-at{font:var(--fs-xs) var(--font-ui);color:var(--muted)}
.board-dialog__state{display:inline-flex;align-items:center;gap:var(--space-2);font:var(--fs-xs) var(--font-ui);color:var(--muted)}
/* A mission's lane is the one quiet word in its line: the label is the sentence's own case now,
   so the rule keeps only the colour that sets it back from the mission's text. */
.board-team__mission-lane{color:var(--dim)}
/* A park, on the mission's one line: clipped rather than wrapped, because a roster row is a scan and
   the whole sentence is the line's hover. */
.board-team__mission-why{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted)}
.board-dialog__state::before{content:"";width:var(--space-2);height:var(--space-2);background:var(--lane-role,var(--muted))}
/* The age beside the lane word is a duration, not a label: the lane is lowercase, its age is
   a number in the face the rest of the page's ages wear. */
.board-dialog__age{font-variant-numeric:tabular-nums;color:var(--muted)}

.board-skeleton{height:calc(var(--face-h) + var(--space-2) * 2);margin-bottom:var(--space-2);border-radius:var(--radius-md);background:var(--surface)}

/* One lane at a time, from the width where five lanes stop fitting beside each other. */
@media (max-width:${PICKER_MQ}px){
  .board-lanes{flex-direction:column;align-items:stretch}
  .board-lane{flex:1 1 auto}
  /* One lane at a time, so a rail buys nothing: the shown lane takes the column. */
  .board-lane[data-empty="true"],.board-lane[data-folded="true"]{flex:1 1 auto}
  .board-lane[hidden]{display:none}
  .board-picker{display:flex}
  /* Three columns need a wide window: below this the agents and the moving work share the
     row, and the activity rail drops beneath both. */
  .board-team__grid{grid-template-columns:minmax(0,18rem) minmax(0,1fr)}
  .board-team__column[data-column="activity"]{grid-column:1 / -1}
}
@media (max-width:860px){
  .board-team__grid{grid-template-columns:minmax(0,1fr)}
  /* One column is the whole ladder's answer at this width, whatever tab is showing: the two rules under
     the grid above are the wide layout, and a view's own tracks are the last thing a phone needs. */
  html[data-view="mail"] .board-team__grid,html[data-view="roster"] .board-team__grid{grid-template-columns:minmax(0,1fr)}
  .board-team__column[data-column="activity"]{grid-column:auto}
  /* A state can no longer sit on the row's line on a phone, so it wraps under the name. */
  .board-agent__head{flex-wrap:wrap}
}
/* A phone has no use for an elided title, so the head wraps and the title takes the row's whole
   width. The holder's dot is the one fact this width drops — the Agents column above names who
   holds what, and a reason names the owner whenever the name is the point ("bob is not running —
   the card is free"). */
@media (max-width:560px){
  /* The id keeps its line and the title keeps its whole text: the head does not wrap, so a short
     name sits beside the number and a long one wraps inside its own box. */
  .board-queue__head{align-items:baseline}
  /* A phone has no room for a track: the labels and the age keep the first facts line, and the
     reason takes the width beneath it — a 29-character sentence reads instead of clamping into the
     strip the labels would leave it. */
  .board-queue__labels{flex:1 1 auto}
  .board-queue__why{flex:1 1 100%}
  .board-queue__head .bf-row__title{white-space:normal}
  .board-queue__facts > .board-owner{display:none}
}
/* Five lane names do not fit a phone: the tab rail wraps rather than a horizontal scroller
   that can hide the lane a reader is on. */
@media (max-width:420px){
  .board-picker{flex-wrap:wrap;gap:var(--space-1)}
  .board-picker .bf-tabs__item{border:1px solid var(--border);padding:var(--space-1) var(--space-2)}
}
${reducedMotion(".board-row,.board-queue__row,.board-lane{transition:none}")}
@media print{
  .board-lanes,.board-team__grid{grid-template-columns:minmax(0,1fr)}
  .board-row,.board-queue__row{break-inside:avoid}
  /* The disclosure affordance goes; the lane's name stays with its count. */
  .board-picker{display:none!important}
  .board-lane__toggle::after{content:""}
}
`);
