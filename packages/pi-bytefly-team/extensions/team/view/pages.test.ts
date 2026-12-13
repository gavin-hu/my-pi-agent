/**
 * The document and the client bundle.
 *
 * The document is checked for the property that matters most on a page whose store is
 * model-writable: **it carries no card text**, so no card file reaches the page's HTML. The
 * client is checked for the matching rule — every value goes through `textContent`, and
 * `innerHTML` appears nowhere — because no type checker sees a template string.
 */

import { describe, expect, test } from "bun:test";
import { raw } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { appHead, button, chip, keysSheet, themeToggle } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { WEB_RESET_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/reset.ts";
import { WEB_SHELL_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/shell.ts";
import { WEB_THEME_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/tokens.ts";
import { ownRules, boardDocument as pageOf } from "../../../../../test/helpers/board-document.ts";
import { duplicateDeclarations, unfilledPlaceholders, unreadPublications } from "../../../../../test/helpers/bundle.ts";
import { DECISION_KINDS, DECISION_TONE } from "../card/tone.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CLASS } from "./names.ts";
import { BOARD_CSS, PICKER_MQ } from "./styles.ts";

describe("the document", () => {
	test("is a complete page under the shared head", () => {
		const page = pageOf("works");
		expect(page.startsWith("<!doctype html>")).toBe(true);
		expect(page).toContain('<html lang="en" data-view="works">');
		expect(page).toContain("/app.js");
		expect(page.trimEnd().endsWith("</html>")).toBe(true);
	});

	test("names the team in the tab, and lets the count refine it", () => {
		const page = pageOf("works");
		// The head answers before a frame arrives; the count needs the store, so the client
		// paints the rest — one sentence, in the one place a browser reads it.
		expect(page).toContain("<title>team</title>");
		expect(page).toContain('rel="icon"');
		// The tab's shape is the kit's, spliced in as one body rather than rewritten here,
		// and the subject it is given is the repository's name: a store key is a hash.
		expect(BOARD_CLIENT_JS).toContain("var tabTitle = function tabTitle(");
		expect(BOARD_CLIENT_JS).toContain('tabTitle("team", view.repo');
	});

	test("carries no write surface at all", () => {
		// A form, a composer, a banner, or a footer of verbs would be a promise the server refuses.
		const page = pageOf("works");
		for (const gone of [
			"data-writes",
			'id="board-new"',
			'id="board-composer"',
			'id="board-new-dialog"',
			'id="board-confirm"',
			'id="board-banner"',
			'id="board-first-card"',
			'id="card-dialog-note"',
			'id="card-dialog-actions"',
		]) {
			expect(page, gone).not.toContain(gone);
		}
		expect(page).not.toContain("<form");
		// And the client asks nothing the document no longer answers.
		for (const gone of ["data-writes", "board.may =", "canWrite", "board.act(", "board.add(", "board.editCard"]) {
			expect(BOARD_CLIENT_JS, gone).not.toContain(gone);
		}
	});

	test("opens on the tab it was asked for, with the other hidden", () => {
		for (const shown of ["works", "mails"] as const)
			for (const panel of ["works", "mails"])
				expect(pageOf(shown)).toContain(
					`id="board-view-panel-${panel}" role="tabpanel" aria-labelledby="board-view-${panel}"${panel === shown ? "" : " hidden"}`,
				);
	});

	test("carries the regions the client fills", () => {
		const page = pageOf("works");
		for (const id of [
			"board-repo",
			"board-status",
			"board-progress",
			"board-progress-cells",
			"board-progress-text",
			"board-band",
			"board-filter",
			"keys-open",
			"board-picker",
			"board-lanes",
			"board-no-cards",
			"board-no-cards-title",
			"board-no-cards-sub",
			"board-no-cards-hint",
			"board-no-match-clear",
			"board-desk",
			"board-desk-list",
			"board-desk-read",
			"board-where",
			"keys-dialog",
			"keys-close",
		]) {
			expect(page, id).toContain(`id="${id}"`);
		}
		// A host per panel, and neither moves: the band opens the works, the desk fills the mails (#1689).
		expect(page).toMatch(/id="board-band"[\s\S]*id="board-view-panel-mails"[\s\S]*id="board-desk"/);
	});

	test("an empty board says how a card is made, in the terminal's words", () => {
		const page = pageOf("works");
		// The page cannot add a card, so the empty state names the command that can; a filter that
		// matches nothing reuses the block with its own sentence and one way back.
		expect(page).toContain("<code>board add</code>");
		expect(page).toContain('id="board-no-match-clear" hidden>Clear filter</button>');
		// The sheet says what a dialog keeps, so a key that does nothing is not read as broken.
		expect(page).toContain("In a dialog, /, t and ? wait; Esc closes it, and j and k still walk the cards inside it.");
	});

	test("carries no card text at all", () => {
		// Card text arrives only as a JSON frame, so no model-written text reaches the markup.
		const page = pageOf("works");
		expect(page).not.toContain("Billing webhook");
		expect(page).not.toContain("waiting on the gateway");
	});

	test("names both tabs in a tablist, and the page's own landmarks", () => {
		const page = pageOf("works");
		expect(page).toContain('role="tablist"');
		expect(page).toContain('aria-controls="board-view-panel-works"');
		// The narrow lane switch is a group of pressed buttons: no tabpanel stands behind it.
		expect(page).toContain('id="board-picker" role="group" aria-label="Lane"');
		// A tab says which one shows through `aria-selected`, and the strip has one tab in the Tab
		// order; the stylesheet still names `aria-current` for the rows other pages use.
		expect(page).toContain(
			'id="board-view-works" data-value="works" role="tab" aria-controls="board-view-panel-works" aria-selected="true" tabindex="0"',
		);
		expect(page).toContain(
			'id="board-view-mails" data-value="mails" role="tab" aria-controls="board-view-panel-mails" aria-selected="false" tabindex="-1"',
		);
		// Two nouns, in the strip's order: the round, then the bus.
		expect(page).toMatch(/>Works<\/button>[\s\S]*>Mails<\/button>/);
		expect(page).toContain("Skip to the board");
		expect(page).toContain('<h1 class="sr-only">');
		expect(page).toContain('aria-live="polite"');
	});

	test("ships each shared stylesheet block once, and the page's own rules once", () => {
		for (const block of [WEB_RESET_CSS, WEB_THEME_CSS, WEB_SHELL_CSS, WEB_COMPONENTS_CSS]) {
			expect(BOARD_CSS.split(block)).toHaveLength(2);
		}
		expect(BOARD_CSS.split(".board-dialog__facts{display:grid")).toHaveLength(2);
	});

	test("keeps its own text above AA and its targets at 24px", () => {
		// The empty word is body text on a lane's paper, so it reads `--muted`: `--dim` is an ornament
		// and a canvas-plane label in v4, and it reaches 4.18 on a tinted card.
		expect(BOARD_CSS).toContain(
			".bf-lane__empty{margin:0;padding:var(--space-2) 0;font:var(--fs-xs) var(--font-ui);color:var(--muted)}",
		);
		expect(BOARD_CSS).toContain(".board-dialog__note-at{font:var(--fs-xs) var(--font-ui);color:var(--muted)}");
		// The controls a row makes small keep a 24px target without growing the caption.
		expect(BOARD_CSS).toMatch(/\.board-fold\{[^}]*min-height:24px/);
	});

	test("wraps the lane switch on a phone instead of hiding a lane", () => {
		// Five labels do not fit 320px, so the narrowest layout wraps the same buttons in space: the gap, and the pressed lane's accent fill, with no box round an item.
		expect(BOARD_CSS).toContain(".board-picker{flex-wrap:wrap;gap:var(--space-1)}");
	});

	test("wears its priority as a word and its paths as code", () => {
		expect(BOARD_CLIENT_JS).toContain("PRIORITY_CLASS[card.priority]");
		expect(BOARD_CSS).toContain(".board-row__priority--high{color:var(--warn)}");
		// A path hint is something a reader types, so it is mono.
		expect(BOARD_CSS).toContain(".board-row__paths .bf-tag{");
		// A hint line is one line: a lane narrower than its paths clips them rather than growing
		// the face, and the separation is still the only thing saying where one path ends.
		expect(BOARD_CSS).toContain(
			".board-row__paths{display:flex;flex-wrap:nowrap;gap:var(--space-1) var(--space-2);margin:2px 0 0;padding:0;list-style:none;max-height:var(--face-hints);overflow:hidden}",
		);
	});

	test("keeps a card's text inside its border", () => {
		// A chip is one line and nowrap by design, so an owner label or a path longer than the
		// card used to spill past its border and across the lane beside it. The list item is
		// what shrinks, the chip is what clips, and the whole value is on the hover title.
		expect(BOARD_CSS).toContain(".board-row__paths li{min-width:0;max-width:100%}");
		expect(BOARD_CSS).toContain(
			".board-row__paths .bf-tag{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis",
		);
		expect(BOARD_CLIENT_JS).toContain("hint.title = shown[i]");
		// A title with no spaces in it wraps to the two-line clamp instead of being cut mid-word.
		expect(ownRules()).toMatch(/\.board-row__head \.bf-row__title\{[^}]*overflow-wrap:anywhere/);
		expect(BOARD_CLIENT_JS).toContain("node.scrollHeight > node.clientHeight + 1");
		expect(BOARD_CLIENT_JS).toContain('node.removeAttribute("title")');
	});

	test("draws every colour through a kit token", () => {
		// A literal colour survives both the toggle and the print theme, so only the page's own rules are
		// checked — comments cut, since a card number in prose (`#1689`) is four hex digits to a scan.
		const drawn = ownRules().replace(/\/\*[\s\S]*?\*\//g, "");
		expect(drawn).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		expect(drawn).not.toMatch(/\brgba?\(/);
		expect(drawn).not.toMatch(/\bhsla?\(/);
	});

	test("names no custom property the kit does not define", () => {
		const defined = new Set([...BOARD_CSS.matchAll(/--[a-z0-9-]+(?=\s*:)/g)].map((match) => match[0]));
		const used = [...BOARD_CSS.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1] ?? "");
		const unknown = used.filter((token) => !defined.has(token));
		expect(unknown).toEqual([]);
	});

	test("states the page's breakpoints, and the picker's own number once", () => {
		// The picker's width is the stylesheet's, and the client reads it rather than holding a copy.
		for (const width of [PICKER_MQ, 860, 420]) expect(BOARD_CSS).toContain(`@media (max-width:${width}px)`);
		expect(BOARD_CLIENT_JS).toContain(`"(max-width: " + ${PICKER_MQ} + "px)"`);
	});
});

describe("the client bundle", () => {
	test("carries the paint, the round, the card dialog, the keys, and the entry point", () => {
		expect(BOARD_CLIENT_JS).toContain("board.render = function");
		expect(BOARD_CLIENT_JS).toContain("board.openCard = function");
		expect(BOARD_CLIENT_JS).toContain("board.start = function");
		expect(BOARD_CLIENT_JS).toContain("board.start();");
	});

	test("says how many files the board could not read, and names them on the hover", () => {
		// A footer counting only what it read reports "2 cards" over a folder of three, which a
		// reader cannot tell from an empty board: the line carries the count, the hover the tool's
		// own sentence, so the page and `board list` name the same files.
		expect(BOARD_CLIENT_JS).toContain("view.skipped.length");
		expect(BOARD_CLIENT_JS).toContain('" could not be read"');
		expect(BOARD_CLIENT_JS).toContain("skippedText(view.skipped)");
		expect(BOARD_CLIENT_JS).toContain("function skippedText(skipped)");
		expect(BOARD_CLIENT_JS).not.toContain("__SKIPPED__");
	});

	test("keeps the header and the footer on the facts each owns", () => {
		// The header carries the subject and the path that tells two clones apart; the foot the
		// store, the counts, and the size. No surface paints the seat this page is served as.
		expect(BOARD_CLIENT_JS).toContain('getElementById("board-repo")');
		expect(BOARD_CLIENT_JS).toContain("repo.title = view.root;");
		expect(BOARD_CLIENT_JS).toContain('"store " + view.where');
		expect(BOARD_CLIENT_JS).not.toContain('view.repo + " · store "');
		expect(BOARD_CLIENT_JS).not.toContain("view.me");
	});

	test("keeps ages honest, which is the one thing a quiet board must still do", () => {
		expect(BOARD_CLIENT_JS).toContain("data-at");
		expect(BOARD_CLIENT_JS).toContain("board.refreshAges()");
	});

	test("filters the works, lands on the lane with work, and tooltips what it clamps", () => {
		// One control for the window and one subject: the cards' own query rule, which `list` reads too
		// — the mails are a desk, not a narrowed list. A narrow reader should not open on an empty
		// lane, and a clipped line should still be readable on hover.
		expect(BOARD_CLIENT_JS).toContain("board.rank(card, query) !== undefined");
		expect(BOARD_CLIENT_JS).not.toContain("function mailMatches");
		expect(BOARD_CLIENT_JS).toContain("laneWithWork(view)");
		expect(BOARD_CLIENT_JS).toContain("title.title = card.title");
		expect(BOARD_CLIENT_JS).toContain("pill.title = entry.why");
	});

	test("draws a card's face from the snapshot, and never from its own reading", () => {
		// The waits and the dependents arrive already named: the snapshot owns which cards
		// block and what each is called, so the face draws them rather than looking them up.
		expect(BOARD_CLIENT_JS).toContain("card.dependents");
		expect(BOARD_CLIENT_JS).toContain('"holds up " + card.dependents');
		// The hints past the third are on the chip's hover and in the list, never dropped.
		expect(BOARD_CLIENT_JS).toContain("more.title = beyond.join");
		expect(BOARD_CLIENT_JS).toContain('el("li", "sr-only", listed)');
		// The note count and its age, through the same plural the rest of the page counts with;
		// the age only when it is not the moment the stamp beside it already prints.
		expect(BOARD_CLIENT_JS).toContain('plural(card.notes.length, "note")');
		expect(BOARD_CLIENT_JS).toContain("ago(last.at) !== ago(drawnAt)");
		expect(BOARD_CLIENT_JS).toContain('"last note {age} by " + last.by');
		// What the eye gets on a hover, the keyboard gets described: j/k only ever focuses.
		expect(BOARD_CLIENT_JS).toContain('title.setAttribute("aria-describedby"');
		// Where the reader is and has been: two marks the client owns alone.
		expect(BOARD_CLIENT_JS).toContain("board.markCards = function");
		expect(BOARD_CLIENT_JS).toContain('"data-current"');
	});

	test("keeps a stamp's own wording, so two ages on one card read as two facts", () => {
		// The face's age is the lane's, and a pre-log card keeps the write's own age and wording: two wordings.
		expect(BOARD_CLIENT_JS).toContain('board.stamp(drawnAt, "in this lane {age}")');
		expect(BOARD_CLIENT_JS).toContain('board.stamp(drawnAt, "updated {age}")');
		expect(BOARD_CLIENT_JS).toContain('node.setAttribute("data-at-title", wording)');
		expect(BOARD_CLIENT_JS).toContain("sentence(wording, age)");
	});

	test("marks the read card and the current one through tokens, not literals", () => {
		// Both marks are edges on the card a reader has read and the one they are on.
		expect(BOARD_CSS).toContain('.board-row[data-visited="true"] .bf-row__title{color:var(--muted)}');
		expect(BOARD_CSS).toContain('.board-row[data-current="true"] .bf-row__title{color:var(--text)}');
		// The other half of a link rides the reason line after a middot, in the reason's tone.
		expect(BOARD_CLIENT_JS).toContain('reason.text + " \\u00b7 " + holds');
	});

	test("folds a long lane and finished work once, and gives an empty lane a rail", () => {
		// Finished work is history and a 64-card pool is a 10,000px wall: both fold on first paint,
		// at their own thresholds, and the default is written only while unset.
		expect(BOARD_CLIENT_JS).toContain('lane.key === "done" ? FOLD_AT.done : FOLD_AT.lane');
		expect(BOARD_CLIENT_JS).toContain("lane: 24");
		expect(BOARD_CLIENT_JS).toContain("board.foldAt");
		expect(BOARD_CLIENT_JS).toContain("board.collapsed[lane.key] === undefined");
		// The rail is about what the lane is showing, never about the filter: filtering is a
		// view of the cards, not a statement that the lane holds none. A folded lane shows
		// nothing either, so it takes the same width and hands the rest to the lanes a
		// reader is reading.
		expect(BOARD_CLIENT_JS).toContain('setAttribute("data-empty", lane.cards.length === 0');
		expect(BOARD_CLIENT_JS).toContain('section.setAttribute("data-folded"');
	});

	test("sizes a lane by the work it holds, up to three shares", () => {
		// Two cards earn more width than one, and a 64-card pool earns three shares rather than
		// 65: uncapped, it took the row and left Plan on its floor with every path elided.
		expect(BOARD_CSS).toContain("flex-grow:calc(1 + min(3, var(--lane-count)))");
		expect(BOARD_CSS).toContain('.board-lane[data-empty="false"][data-folded="false"]{min-width:14rem}');
	});

	test("pins a lane head to the pane's own edge", () => {
		// A sticky head pins to the scroll box's padding edge, so a gutter left on the pane is a
		// 20px strip along the top where the card above scrolls through unheaded. The gutter is
		// the panel's, which scrolls with the lanes.
		expect(BOARD_CSS).toContain(".board-main{flex:1 1 auto;padding-top:0}");
		expect(BOARD_CSS).toContain(
			".board-panel{display:flex;flex-direction:column;min-width:0;padding-top:var(--space-5)}",
		);
		expect(BOARD_CSS).toContain(".board-lane .bf-lane__head{position:sticky;top:0");
	});

	test("says why in one voice, and lets the reason carry it", () => {
		// Three grammars in one slot read as three different kinds of fact: a status
		// prefix that repeated the lane, an em-dash clause, and a tick.
		expect(BOARD_CLIENT_JS).not.toContain('"blocked: "');
		expect(BOARD_CLIENT_JS).not.toContain("unplanned — no plan recorded");
		expect(BOARD_CLIENT_JS).not.toContain("✓ planned");
		expect(BOARD_CLIENT_JS).toContain('"no plan recorded"');
	});

	test("says what a block waits on", () => {
		// The reason slot carries the recorded reason rather than the last note somebody
		// happened to write. One body answers it, spliced in from lib/record/workflow/reason.ts.
		expect(BOARD_CLIENT_JS).toContain('"blocked, with nothing recorded"');
		// The park is one record now, and the line is its own sentence: there is no kind to invent.
		expect(BOARD_CLIENT_JS).toContain("card.waiting.why");
		// The Team tab's queue asks the same rule rather than re-deriving a sentence.
		expect(BOARD_CLIENT_JS).toContain("board.reasonFor(card, ago)");
	});

	test("says an offer went unanswered, on the card and in the lead's queue", () => {
		// One record, one body: the card face says how long the broadcast has stood, and the
		// Team tab's row reads the same sentence about the same fact, because the rule is
		// spliced into the bundle once.
		expect(BOARD_CLIENT_JS).toContain("offered ");
		expect(BOARD_CLIENT_JS).toContain("nobody took it");
		// The age itself is not a second copy: the bundle is handed `lib/format.ts`'s body.
		expect(BOARD_CLIENT_JS).toContain("var ageText = function formatAge(");
	});

	test("reads a note with the kit's one Markdown walk, not a parser of its own", () => {
		// A note is the one stored field that may become more than text: the walk is the review's,
		// and the inline half inside it is the shared renderer. Both append nodes.
		expect(BOARD_CLIENT_JS).toContain("function renderInline(container, text)");
		expect(BOARD_CLIENT_JS).toContain("function safeHref(url, base)");
		expect(BOARD_CLIENT_JS).toContain("renderProse(text, note.text, notePolicy)");
		// One body each: the walk and the grammar, not a copy of either.
		expect(BOARD_CLIENT_JS.split("function renderInline(container, text)")).toHaveLength(2);
	});

	test("never parses a stored field", () => {
		// `innerHTML` is the whole injection surface of a page like this one.
		expect(BOARD_CLIENT_JS).not.toContain("innerHTML");
		expect(BOARD_CLIENT_JS).not.toContain("outerHTML");
		expect(BOARD_CLIENT_JS).not.toContain("insertAdjacentHTML");
		expect(BOARD_CLIENT_JS).not.toContain("document.write");
	});

	test("sets every field as text", () => {
		expect(BOARD_CLIENT_JS).toContain("textContent");
		expect(BOARD_CLIENT_JS).toContain("createTextNode");
	});

	test("opens one stream, with the token it was served with", () => {
		// The page is mounted under the session's one origin, so its own stream is named from the
		// base the document carries — and the client appends the token, so no page can drop it.
		expect(BOARD_CLIENT_JS).toContain('url: pageBase() + "/events",');
		expect(BOARD_CLIENT_JS).toContain('new URLSearchParams(window.location.search).get("token")');
	});

	test("prints counts through the module's one plural, spliced in", () => {
		// The bundle has no import graph: the source crosses the boundary, so the page and
		// the tool say `1 card` the same way.
		expect(BOARD_CLIENT_JS).toContain('count + " " + noun + (count === 1 ? "" : "s")');
		expect(BOARD_CLIENT_JS).not.toContain("__PLURAL__");
		expect(BOARD_CLIENT_JS).toContain("board.plural = plural;");
	});

	test("filters through the module's one rank, spliced in", () => {
		// Same reason as the plural: the palette's list, the lanes and `board list query:` must
		// find the same cards, and a copy in the bundle is how they stopped doing that.
		expect(BOARD_CLIENT_JS).toContain("card.planPath.toLowerCase().includes(needle)");
		expect(BOARD_CLIENT_JS).toContain("card.notes.some");
		expect(BOARD_CLIENT_JS).not.toContain("__MATCH_RANK__");
		expect(BOARD_CLIENT_JS).toContain("board.rank = rank;");
	});

	test("reads what the snapshot decided instead of deciding it again", () => {
		// A dependency graph, a priority default, and a reason sentence each live once.
		expect(BOARD_CLIENT_JS).toContain("card.waits");
		expect(BOARD_CLIENT_JS).toContain('card.priority !== "normal"');
		for (const gone of ["blockersOf", "waitingText", "priorityOf", "dependsOn"]) {
			expect(BOARD_CLIENT_JS, gone).not.toContain(gone);
		}
	});

	test("keeps no permission table, no request, and no dialog but the card's", () => {
		// One rule lives in `lib/record/workflow/rules.ts`, and the page asks it nothing because the
		// page asks for nothing: a second table here is how the two drifted apart.
		for (const gone of ["board.may =", "canWrite", "function request(", "bfConfirm", "bfNew", "board.banner"]) {
			expect(BOARD_CLIENT_JS, gone).not.toContain(gone);
		}
		expect(BOARD_CLIENT_JS).not.toContain("alert(");
		expect(BOARD_CLIENT_JS).toContain("window.bfCard.open()");
	});

	test("fills every template rule it splices", () => {
		// The renderer's bodies are spliced by `bundle()` at the tokens its source spells, its
		// five values beside them; a hole refuses in `bun`, or reaches the page as a name nothing
		// declares — a ReferenceError on the first paint that nothing else sees.
		expect(unfilledPlaceholders(BOARD_CLIENT_JS)).toEqual([]);
	});

	test("is one self-contained script", () => {
		// Balanced braces are a cheap proof the concatenation did not cut a module
		// short, which is the failure mode a template string has.
		const opens = (BOARD_CLIENT_JS.match(/\{/g) ?? []).length;
		const closes = (BOARD_CLIENT_JS.match(/\}/g) ?? []).length;
		expect(opens).toBe(closes);
		expect(BOARD_CLIENT_JS.length).toBeGreaterThan(4_000);
	});

	test("declares no lane table of its own", () => {
		// The words are the snapshot's now: a label, an empty word, a colour, and a limit arrive
		// per lane, so the client cannot spell one lane two ways — the table it used to ship
		// (`LANE_LABEL`) is gone, and this is the case that keeps it gone.
		expect(BOARD_CLIENT_JS).not.toContain("LANE_LABEL");
		expect(BOARD_CLIENT_JS).not.toContain("LANE_EMPTY");
		expect(BOARD_CLIENT_JS).toContain("lane.label");
		expect(BOARD_CLIENT_JS).toContain("lane.empty");
		// The fragments still have no import graph, so a constant two of them need is either
		// declared once and published, or declared twice and free to drift.
		expect(duplicateDeclarations(BOARD_CLIENT_JS)).toEqual([]);
	});

	test("publishes nothing nobody reads", () => {
		// A helper published for a caller that stopped calling it stays forever in a string no compiler reads: `board.laneLabel` outlived the dialog's move buttons.
		expect(unreadPublications(BOARD_CLIENT_JS)).toEqual([]);
	});
});

/**
 * The class contract: the page may only wear classes that exist.
 *
 * A `bf-…` name is the kit's vocabulary — its stylesheet plus what its own atoms
 * emit — and a `board-…` name comes from {@link BOARD_CLASS}, the table the document
 * and the bundle both read. A name either side invents renders as an unstyled element,
 * which is exactly how the tab groups shipped as browser-default buttons: the markup
 * said `role="tab"` and never said `bf-segmented__item`.
 *
 * The page's own half is compared as two sets, not as spellings: the table against the
 * stylesheet's selectors, both directions. A name assembled at runtime used to make that
 * impossible — `"board-card__reason" + kind` reads as a prefix to any scan — so the table
 * is what lets a missing rule fail here instead of in a screenshot.
 */
describe("the class contract", () => {
	/** Every `.name` a stylesheet defines. */
	function defined(css: string, prefix: string): Set<string> {
		return new Set(
			[...css.matchAll(new RegExp(String.raw`\.(${prefix}[a-z0-9_-]+)`, "g"))].map((match) => match[1] ?? ""),
		);
	}

	/** Every `prefix…` token in a piece of markup or script. */
	function used(source: string, prefix: string): Set<string> {
		const found = [...source.matchAll(new RegExp(String.raw`\b(${prefix}[a-z0-9_-]+)\b`, "g"))].map(
			(match) => match[1] ?? "",
		);
		// `"bf-tone--" + tone` is the kit's tone vocabulary, not a class of its own.
		const names = [...new Set(found)];
		return new Set(names.filter((name) => !names.some((other) => other !== name && other.startsWith(name))));
	}

	/** The kit's vocabulary: its stylesheets, plus the class names its atoms emit. */
	const KIT = defined([WEB_RESET_CSS, WEB_THEME_CSS, WEB_SHELL_CSS, WEB_COMPONENTS_CSS].join("\n"), "bf-");
	for (const atom of [
		appHead({ product: "board", subject: { label: "board", title: "board" }, facts: raw("") }),
		themeToggle(),
		chip({ label: "board-core", tone: "accent" }),
		button({ label: "Add card", variant: "primary" }),
		keysSheet([{ keys: "?", label: "this sheet" }]),
	]) {
		for (const name of used(atom, "bf-")) KIT.add(name);
	}
	const DOCUMENTS = [pageOf("works"), pageOf("mails")];
	const SOURCES = [...DOCUMENTS, BOARD_CLIENT_JS];
	/** The page's own vocabulary: what its table declares, the kit's names aside. */
	const PAGE = new Set<string>(Object.values(BOARD_CLASS).filter((name) => !name.startsWith("bf-")));
	const DRAWN = defined(DOCUMENTS.join("\n"), "board-");
	/** Every id, which the client finds an element by and no stylesheet dresses. */
	const IDS = new Set<string>(
		DOCUMENTS.flatMap((document) => [...document.matchAll(/\bid="([a-z0-9_-]+)"/g)].map((match) => match[1] ?? "")),
	);
	/** Attributes whose only reader is the client: an element hook, or a stamp for the age ticker. */
	const HOOKS: Readonly<Record<string, string>> = {
		"data-at": "the age ticker rewrites the text from it",
		"data-at-sentence": "a sentence stamp's own wording, which the ticker fills from it",
		"data-base": "the prefix the page was served under, read by the client",
		"data-pane": "a column's panes are found by the name they hold",
		"data-at-title": "a stamp's own wording, which the ticker fills from the same stamp",
		"data-at-label": "a group's own wording, which the ticker fills with the age its stamp draws",
		"data-card": "the open card is found by its id",
		"data-thread": "the row a reader pressed, which a frame re-selects by its key",
		"data-mail": "the row a reader pressed, which a frame re-opens by its id",
		"data-fold": "a fold control names its key, so focus finds it again after the repaint it caused",
		"data-host": "a machine's row carries the machine it is about, which a rendered case reads",
		"data-lane": "a lane section and a card carry the lane they are in",
		"data-value": "a strip's item names the place it selects, which the picker and its filter read",
		"data-rev": "the revision a lane's signature carries, so a face is drawn once per move",
		"data-sig": "a column remembers the faces it last drew, so an unchanged one is not drawn again",
		"data-key": "a drawn node names the inputs it was built from, which is what a frame keeps it by",
		"data-skeleton": "the placeholders are removed once the first frame lands",
		"data-view": "the tab switch writes which panel is current",
		"data-you": "a teammate row marks the reader",
	};

	test("finds the vocabulary it claims to check", () => {
		// A parser that stopped matching would make the checks below vacuous.
		expect(KIT.size).toBeGreaterThan(40);
		expect(PAGE.size).toBeGreaterThan(5);
	});

	test("names no kit class the kit does not define", () => {
		const named = [...new Set(SOURCES.flatMap((source) => [...used(source, "bf-")]))];
		// A name the kit only ever spells as the head of a longer one — `"bf-tone--"` before its
		// tone — is that longer vocabulary, not a class of its own.
		const heads = new Set(
			[...KIT].flatMap((name) => named.filter((other) => other !== name && name.startsWith(other))),
		);
		const unknown = named.filter((name) => !KIT.has(name) && !heads.has(name)).sort();
		expect(unknown).toEqual([]);
	});

	test("wears only what its table declares, ids aside", () => {
		// A class literal that bypassed the table is the failure this exists for: it can be
		// a name with no rule, which renders as an unstyled element and nothing fails.
		const worn = [...new Set(SOURCES.flatMap((source) => [...used(source, "board-")]))];
		const unknown = worn.filter((name) => !PAGE.has(name) && !IDS.has(name)).sort();
		expect(unknown).toEqual([]);
	});

	test("draws every name its table declares, and declares every name it draws", () => {
		// Both directions, so a dead rule and a missing rule are the same failure.
		expect([...PAGE].filter((name) => !DRAWN.has(name)).sort(), "declared, never drawn").toEqual([]);
		expect([...DRAWN].filter((name) => !PAGE.has(name)).sort(), "drawn, never declared").toEqual([]);
	});

	test("tones an ask from the table, in the pill it wears and the one sentence coloured", () => {
		expect(DECISION_TONE.gone).toBe("danger");
		// The pill reads the table the terminal reads, spliced into the bundle: the stylesheet has
		// one sentence rule, not one per kind, which is how `gone` came to be drawn quieter than
		// `untouched` while being ranked above it.
		expect(BOARD_CLIENT_JS).toContain("var tone = decisionTone(entry.kind);");
		expect(BOARD_CLIENT_JS).toContain("chipNode({ label: DECISION_LABEL[entry.kind] || entry.kind");
		for (const kind of DECISION_KINDS) {
			expect(BOARD_CSS, kind).not.toContain(`.board-queue__row[data-tone="${DECISION_TONE[kind]}"]{`);
		}
		// A refusal or a loss colours its sentence too; a warn row keeps its colour on the pill. And
		// the line every other row prints stays quiet, or the reasons read as loudly as the titles.
		expect(BOARD_CSS).toContain('.board-queue__row[data-tone="danger"] .board-queue__why{color:var(--danger)}');
		expect(BOARD_CSS).toContain(".board-queue__facts{display:flex;");
	});

	test("tones a reason line by its tone, never by a class named after a kind", () => {
		// The three gates a card can owe — a contract, an approval, a spot-check — are three
		// kinds and one tone, and none of them is called "unplanned" any more.
		expect(WEB_COMPONENTS_CSS).toContain('.bf-row__reason[data-tone="warn"]{color:var(--warn)}');
		expect(BOARD_CSS).not.toContain("board-card__reason--unplanned");
		expect(BOARD_CSS).not.toContain("board-card__reason--blocked");
		expect(BOARD_CSS).not.toContain("board-team__why--blocked");
		// And it comes after the base rule, which is what makes it win: a tone class and the
		// base class are one class each, so source order decides between them. Generated
		// The base is muted; the three tones a reason can carry are the kit's own.
		for (const tone of ["accent", "warn", "danger"]) {
			expect(WEB_COMPONENTS_CSS.indexOf(`.bf-row__reason[data-tone="${tone}"]{`), tone).toBeGreaterThan(
				WEB_COMPONENTS_CSS.indexOf(".bf-row__reason{"),
			);
		}
	});

	test("styles no attribute the page does not wear, and hooks every one it does", () => {
		const styled = new Set([...ownRules().matchAll(/\[(data-[a-z-]+)/g)].map((match) => match[1] ?? ""));
		// The kit styles some attributes of its own — `data-theme` is the theme layer's — so
		// "is it drawn at all" is asked of the whole stylesheet a page ships.
		const drawn = new Set([...BOARD_CSS.matchAll(/\[(data-[a-z-]+)/g)].map((match) => match[1] ?? ""));
		const worn = new Set(
			SOURCES.flatMap((source) => [...source.matchAll(/\b(data-[a-z-]+)(?=\s*=|\s*")/g)].map((m) => m[1] ?? "")),
		);
		expect([...styled].filter((name) => !worn.has(name)).sort(), "styled, never worn").toEqual([]);
		const unsaid = [...worn].filter((name) => !drawn.has(name) && HOOKS[name] === undefined).sort();
		expect(unsaid, "worn, unstyled, and not declared a hook").toEqual([]);
	});
});
