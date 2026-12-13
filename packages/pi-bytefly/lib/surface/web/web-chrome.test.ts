/**
 * The chrome the shell holds: the live line and its reload control, the key sheet's trigger,
 * the footer, and the grammar the kit speaks — a rail tag, a marker-free switch, a bracketed key,
 * a prompt line, a gauge of fixed cells — plus the painter that keeps the live word true.
 *
 * The shell's own rows, gutter and media answers live in `shell.test.ts`: this suite reached the
 * 400-line bar, and the shell is the half the next work extends, so the seam sits there.
 */

import { describe, expect, test } from "bun:test";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_TURN_CSS } from "./components/turn.ts";
import { WEB_PROSE_CSS } from "./components/prose.ts";
import { WEB_SHELL_CSS } from "./shell.ts";
import { WEB_THEME_CSS } from "./tokens.ts";
import { appHead, chip, keysButton, liveChip, pageFooter, reloadChip, themeToggle } from "../page/atoms.ts";
import { CLIENT_RUNTIME_JS } from "../page/client-script.ts";
import { paintLive } from "../page/client/status.ts";
import { rule } from "../../../../../test/helpers/web-classes.ts";
import { escaped, raw } from "../../base/html.ts";

describe("the chrome's atoms", () => {
	test("draws the mark's own two-tone rule, out of the flow of the identity row", () => {
		const brand = appHead({ product: "board", subject: { label: "a", title: "a" }, facts: raw("") });
		expect(brand).toContain('<span class="bf-brand__rule" aria-hidden="true"></span>');
		// Out of flow, or a wrapped header stretches the rule beside the path instead of
		// leaving it under the mark.
		const mark = rule(WEB_COMPONENTS_CSS, ".bf-brand__rule{");
		expect(mark).toContain("position:absolute");
		// Pinned with a logical side: the identity row is the one thing in the kit that handles rtl
		// (`bf-context--subject`), and a `left` under it would hang off the wrong end of the lockup.
		expect(mark).toContain("inset-inline-start:0");
		expect(mark).not.toContain("left:");
		// One size and one gap, both read from where they are stated: the rule was a second 18px and a
		// literal 4px, so a mark retuned by its token left a rule of the old width under a new mark.
		expect(mark).toContain("width:var(--brand-mark);height:2px");
		expect(mark).toContain("margin-top:var(--space-1)");
		// The rule wears the palette's own three inks, in the order the design draws its title: the brand's
		// blue, the signature, and the warm anchor that closes the line.
		expect(mark).toContain("var(--gradient-brand)");
		expect(WEB_THEME_CSS).toContain(
			"--gradient-brand:linear-gradient(135deg,var(--accent),var(--signature) 60%,var(--sand))",
		);
	});

	test("keeps the mark on whole pixels, and the wordmark in the page's ink", () => {
		// A 4x2 grid in a 32px box is an 8px unit and a 4px half-block — whole pixels at 1x, where the
		// 18px box gave a 4.5px unit and put every column edge and half-block on a half pixel. The box is
		// the grid's own 2:1 aspect, so the ink fills it instead of being letterboxed into 9px of an 18px
		// cell, which is what put the rule 8.5px under the ink where the CSS asked for 4.
		expect(WEB_THEME_CSS).toContain("--brand-mark:32px");
		const mark = rule(WEB_COMPONENTS_CSS, ".bf-mark{");
		expect(mark).toContain("width:var(--brand-mark);height:calc(var(--brand-mark)/2)");
		expect(mark).toContain("flex:0 0 var(--brand-mark)");
		// The wordmark is the page's ink and the gradient is the rule's. The clip it wore put --signature —
		// 3.75:1 on the dark canvas, the pair `tokens.ts` cites — through the middle of a 15px word. A
		// logotype is exempt from 1.4.3, so this is a legibility ruling rather than a floor, and the suite
		// asserts the paint that ships instead of a ratio it would have to bend to state.
		const wordmark = rule(WEB_COMPONENTS_CSS, ".bf-wordmark{");
		expect(wordmark).toContain("color:var(--text)");
		expect(wordmark).not.toContain("background");
		expect(wordmark).not.toContain("text-fill-color");
	});

	test("renders the live line with its state word, glyph, hooks, and start state", () => {
		const live = liveChip({
			id: "live-state",
			label: "connecting",
			title: "Live status from the browse server",
			hidden: true,
			attrs: { "data-interval": "3000", "data-rev": 'a"b' },
		});
		expect(live).toContain('class="bf-live bf-tone--accent"');
		expect(live).toContain('<span class="bf-live__glyph" aria-hidden="true">◉</span>');
		expect(live).toContain('<span class="bf-live__text">connecting</span>');
		expect(live).toContain('data-interval="3000"');
		expect(live).toContain('data-rev="a&quot;b"');
		expect(live).toContain(" hidden>");
		// Not a live region: the header is where a reader looks for the state, not a place to
		// announce every repaint of it.
		expect(live).not.toContain("aria-live");
		expect(liveChip({ id: "x", label: "<b>" })).not.toContain(" hidden>");
		expect(liveChip({ id: "x", label: "<b>" })).toContain("&lt;b&gt;");
	});

	test("renders the reload control hidden, borderless, in the warn tone", () => {
		const reload = reloadChip({ title: "Run /board again if this does not clear" });
		expect(reload).toContain('class="bf-reload bf-tone--warn"');
		expect(reload).toContain('id="reload-hint"');
		expect(reload).toContain('title="Run /board again if this does not clear"');
		expect(reload).toContain(" hidden>");
		// The glyph is decoration and the word is the label, so a screen reader says `reload`.
		expect(reload).toContain('<span aria-hidden="true">⟳</span>reload');
		// The live state and its one action are the same shape: the tone is the text's colour
		// and neither draws a box, so a new state never costs a new rule.
		expect(rule(WEB_COMPONENTS_CSS, ".bf-live,.bf-reload{")).not.toContain("border:1px solid");
	});

	test("carries a page's class after the kit's, and a page's attributes escaped", () => {
		// The class order is contract: `.browse-git` sits on the tag itself because the kit's own
		// `font:` shorthand would beat an ancestor's, and the page suites pin the string.
		const rendered = chip({ label: "main", className: "browse-git", attrs: { title: 'a"b', "aria-label": 'a"b' } });
		expect(rendered).toContain('<span class="bf-tag browse-git" title="a&quot;b" aria-label="a&quot;b">');
		expect(chip({ label: "x", tone: "warn", className: "browse-git" })).toContain(
			'class="bf-tag bf-tone--warn browse-git"',
		);
	});

	test("renders the key-sheet trigger both pages open the sheet from", () => {
		// The sheet finds its trigger by id, so the two pages cannot name it differently.
		const trigger = keysButton();
		expect(trigger).toContain('id="keys-open"');
		expect(trigger).toContain("bf-btn--icon");
		expect(trigger).toContain('aria-haspopup="dialog"');
		expect(trigger).toContain(">?</button>");
	});

	test("puts the app's chrome in its own quiet zone, last in the identity row", () => {
		const chrome = appHead({ product: "board", subject: { label: "a", title: "a" }, facts: raw("") });
		expect(chrome).toContain('<div class="bf-app__chrome">');
		expect(chrome).toContain(keysButton());
		expect(chrome).toContain(themeToggle());
		// Borderless at rest, and on all four edges: the hover rule brings back the colour alone.
		expect(rule(WEB_SHELL_CSS, ".bf-app__chrome .bf-btn{")).toBe(
			".bf-app__chrome .bf-btn{border-width:1px;border-color:transparent;color:var(--muted)",
		);
	});

	test("renders the footer as one line of where the page came from", () => {
		const footer = pageFooter({ facts: "store ~/.pi/agent/board/x · <7> cards", factsId: "board-where" });
		expect(footer).toContain('<footer class="bf-app__foot">');
		expect(footer).toContain('<span class="bf-footer__facts" id="board-where">');
		expect(footer).toContain("store ~/.pi/agent/board/x · &lt;7&gt; cards");
		// A page whose client keeps the line true says so with an id; a page whose line is
		// server text needs none.
		expect(pageFooter({ facts: "served from /tmp" })).not.toContain("id=");
		expect(pageFooter({ facts: "served from /tmp" })).toContain("served from /tmp</span></footer>");
		// Provenance only: the live state and the keys live in a header that never scrolls away,
		// so a footer that repeated them would be a second place for a fact already on screen.
		expect(footer).not.toContain("bf-live");
		expect(footer).not.toContain("bf-kbd");
		expect(footer).not.toContain("reload-hint");
	});

	test("wraps the footer's line rather than cutting a fact off it", () => {
		// A footer is one sentence carrying two facts. Truncating it hid one of them, and a cut
		// at the head left a stub of "served from" behind, which reads as damage rather than as
		// a fact; wrapping costs a line and keeps both.
		const facts = rule(WEB_COMPONENTS_CSS, ".bf-footer__facts{");
		expect(facts).toContain("overflow-wrap:anywhere");
		expect(facts).not.toContain("text-overflow");
		expect(facts).not.toContain("nowrap");
	});
});

describe("the live line's painter", () => {
	/** The line's word is a child, so the fake node answers the one selector. */
	function chipNode() {
		const text = { className: "", textContent: "connecting", title: "", hidden: false };
		const node = {
			className: "bf-live bf-tone--accent",
			textContent: null as string | null,
			title: "Live status from the browse server",
			hidden: true,
			querySelector: (selector: string) => (selector === ".bf-live__text" ? text : null),
		};
		return { node, text };
	}

	test("paints the tone, the word, and the tooltip in place", () => {
		const { node, text } = chipNode();
		paintLive(node as unknown as Parameters<typeof paintLive>[0], "danger", "offline", "restart /browse");
		expect(node.className).toBe("bf-live bf-tone--danger");
		expect(node.hidden).toBe(false);
		expect(node.title).toBe("restart /browse");
		expect(text.textContent).toBe("offline");
	});

	test("leaves a tooltip it was not given, so a page may keep a fixed one", () => {
		const { node, text } = chipNode();
		paintLive(node as unknown as Parameters<typeof paintLive>[0], "success", "live");
		expect(node.title).toBe("Live status from the browse server");
		expect(text.textContent).toBe("live");
		expect(node.className).toBe("bf-live bf-tone--success");
	});

	test("carries one body, safe to splice, and answers the same once spliced", () => {
		expect(CLIENT_RUNTIME_JS.split(String(paintLive)).length).toBe(2);
		const bundle = new Function(`${CLIENT_RUNTIME_JS}\nreturn { paintLive: paintLive };`)() as {
			paintLive: typeof paintLive;
		};
		const { node, text } = chipNode();
		bundle.paintLive(node as unknown as Parameters<typeof paintLive>[0], "warn", "stale");
		expect(node.className).toBe("bf-live bf-tone--warn");
		expect(text.textContent).toBe("stale");
		// The line answers one modifier set per tone, and no tone is no modifier at all.
		bundle.paintLive(node as unknown as Parameters<typeof paintLive>[0], "", "connecting");
		expect(node.className).toBe("bf-live");
	});
});

describe("the kit's grammar", () => {
	test("keeps the pill, the key cap and one tone set, and lifts only through a shadow token", () => {
		// One tone set replaces a class per chip colour; elevation is a token, and a literal blur in
		// a component is the fork this holds. The pill is a token too — a page names the shape, never a
		// number — so what this refuses is the per-chip class and the literal radius, not the token.
		expect(WEB_COMPONENTS_CSS).not.toContain("999px");
		expect(WEB_COMPONENTS_CSS).toMatch(/box-shadow:(?:inset 0 0 0 1px var\(--inset-[a-z]+\),)?var\(--shadow-(?:1|2)\)/);
		// Every shadow in the sheet names a token, never a colour and a blur — and since v4 that includes
		// the inset ladder, which is how a container draws a hairline without a border box, and the one
		// float that carries an elevation beside its frame.
		for (const shadow of WEB_COMPONENTS_CSS.matchAll(/box-shadow:([^;}]+)/g)) {
			expect(shadow[1], shadow[1]).toMatch(
				/^(?:none|var\(--shadow-[12]\)|inset 0 0 0 1px var\(--inset-[a-z]+\),var\(--shadow-2\)|inset 0 0 0 1px var\(--inset-[a-z]+\))$/,
			);
		}
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-chip");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-segmented");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-progress");
		// The count is the ladder's badge step now, and the pill belongs to the thinking scale: a label
		// and a level can never be mistaken for one another.
		expect(rule(WEB_COMPONENTS_CSS, ".bf-badge{")).toContain("border-radius:var(--radius-badge)");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-badge--pill");
	});

	test("draws a tag as a glyph and a word, with no rail and no box around them", () => {
		const tag = rule(WEB_COMPONENTS_CSS, ".bf-tag{");
		expect(tag).not.toMatch(/border-left|padding-left/);
		// A tag's word is a label, so it is the UI's face: mono is kept for a path or a command.
		expect(tag).toContain("var(--font-ui)");
		expect(tag).not.toContain("var(--font-mono)");
		expect(tag).not.toContain("border-radius");
		expect(tag).not.toContain("border:1px solid");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-tag__glyph{");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-tag--trunc{");
		// The markup half: a tone is one modifier and the glyph is decoration.
		const rendered = chip({ label: "read-only", tone: "warn", icon: escaped("⊘") });
		expect(rendered).toContain('class="bf-tag bf-tone--warn"');
		expect(rendered).toContain('<span class="bf-tag__glyph" aria-hidden="true">⊘</span>');
		expect(rendered).toContain("read-only");
	});

	test("keeps one tone set for every state the kit draws", () => {
		for (const tone of ["accent", "success", "warn", "danger", "dim", "muted"]) {
			expect(WEB_COMPONENTS_CSS, tone).toContain(`.bf-tone--${tone}{color:var(--`);
		}
		// A tone is the text's colour: a state that also drew its own border would be the
		// second shape the modifier set exists to remove.
		for (const tone of ["accent", "success", "warn", "danger", "dim", "muted"]) {
			expect(rule(WEB_COMPONENTS_CSS, `.bf-tone--${tone}{`), tone).not.toContain("border");
		}
	});

	test("draws the theme toggle as the page's pill, over the ladder's three steps", () => {
		// The toggle is the design page's one control that is a shape as well as a word: a pill in a
		// rounded track. Its id, glyph and pressed state are the element contract and do not move.
		const toggle = themeToggle();
		expect(toggle).toContain('id="theme-toggle"');
		expect(toggle).toContain('class="theme-glyph"');
		expect(toggle).toContain("bf-theme-toggle");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-theme-toggle{")).toContain("border-radius:var(--radius-pill)");
		// The ladder keeps its names and takes the page's sizes, and the pill is stated once.
		expect(WEB_THEME_CSS).toContain(
			"--radius-xs:3px;--radius-badge:4px;--radius-control:6px;--radius-sm:8px;--radius-card:10px;--radius-md:12px;--radius-lg:20px;--radius-pill:999px",
		);
		expect(WEB_THEME_CSS).toContain("--radius-pill:999px");
	});

	test("opens the field with a prompt line whose rule arrives on hover or focus", () => {
		// At rest the filter is text; the rule is the affordance, so it cannot be a permanent
		// box around a control that has none.
		expect(rule(WEB_COMPONENTS_CSS, ".bf-field{")).toContain("border-bottom:1px solid transparent");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-field:hover{")).toContain("border-bottom-color:var(--border)");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-field:focus-within{")).toContain("border-bottom-color:var(--accent)");
		expect(WEB_COMPONENTS_CSS).toContain('.bf-field__prompt::before{content:"❯"}');
	});

	test("draws tabs with no box, no underline, and no marker", () => {
		const tabs = rule(WEB_COMPONENTS_CSS, ".bf-tabs{");
		expect(tabs).not.toContain("border");
		expect(tabs).not.toContain("background");
		const item = rule(WEB_COMPONENTS_CSS, ".bf-tabs__item{");
		expect(item).toContain("border:0");
		expect(item).toContain("background:none");
		// One ink hook, and the three ways a strip can be current set it: a tab's aria-selected, a
		// filter's aria-pressed, a route's aria-current. The weight is the non-colour cue that keeps
		// the current view off hue alone, and it travels with the ink rather than beside it.
		expect(item).toContain("color:var(--ink,var(--muted))");
		expect(WEB_COMPONENTS_CSS).toContain(
			'.bf-tabs__item:where([aria-current="page"],[aria-selected="true"],[aria-pressed="true"]){--ink:var(--accent);--weight:var(--fw-semibold)}',
		);
		// A separator is the seam this case used to pin: the space of each item's own padding
		// is what tells two of them apart, and an edge drawn beside a word is the one form the
		// house rule bans — no border-left, no border-top — so the paint refuses it here.
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-tabs__item+.bf-tabs__item");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-tabs__count{");
	});

	test("draws the record as a raised sheet, named by its head, and a rule above it only on request", () => {
		// A record sits on the raised plane with the container step of the inset ladder: v4 draws its
		// card as a plane and a hairline, never as a box, and nothing floats under it, so it takes no
		// elevation. The head names the record; a stripe above it would read as a state, so the design
		// page's brand rule arrives as one opt-in attribute and the flat default stands.
		expect(rule(WEB_COMPONENTS_CSS, ".bf-record{")).toContain("box-shadow:inset 0 0 0 1px var(--inset-container)");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-record{")).toContain("background:var(--raised)");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-record{")).not.toContain("border:1px solid");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-record::before");
		// The opt-in: one attribute, the brand gradient, and no rule on a record that did not ask.
		expect(rule(WEB_COMPONENTS_CSS, '.bf-record[data-rule="brand"]::before{')).toContain(
			"background:var(--gradient-brand)",
		);
		// A comment's label is a glyph in the dim role: warn is the verdict it carries, not the
		// colour of the label itself.
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-comment__label{font:var(--fw-medium) var(--fs-xs) var(--font-ui);color:var(--dim)}",
		);
	});

	test("draws a lane as a head with a tone rule and rows under it", () => {
		// No tray, no fill, no inset edge: the lane's tone is in the rule it already draws, and a
		// row is a list item until a reader points at it.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-lane__head{display:flex;align-items:center;gap:6px;");
		expect(WEB_COMPONENTS_CSS).toContain(
			"border-bottom:2px solid var(--lane-role,var(--border));font:var(--fw-semibold) var(--fs-sm)",
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-lane__dot{font-size:9px;line-height:1;color:var(--lane-role,var(--muted))}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-row__mark{font:var(--fs-xs) var(--font-mono);line-height:1.6;color:var(--lane-role,var(--dim))}",
		);
		expect(rule(WEB_COMPONENTS_CSS, ".bf-row:hover,.bf-row:focus-visible{")).toContain("background:var(--surface)");
		expect(WEB_COMPONENTS_CSS).toContain('.bf-row[data-current="true"] .bf-row__title{font-weight:var(--fw-semibold)}');
		expect(WEB_COMPONENTS_CSS).toContain(
			'.bf-section[data-tone="warn"] .bf-section__cap{border-bottom-color:var(--warn)}',
		);
	});

	test("draws the gauge as fixed cells in the page's two roles", () => {
		// Ten cells and a literal count: the bar is decoration and the number is the fact. The fill is
		// the page's cyan and the unfilled cells are the track, which is the design page's one progress
		// bar without borrowing its six-pixel height: a cell is a glyph, and a height is still not a fact.
		expect(rule(WEB_COMPONENTS_CSS, ".bf-gauge{")).toContain("white-space:nowrap");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-gauge__cells{")).toContain("color:var(--signature)");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-gauge__empty{")).toContain("color:var(--border)");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-gauge__text{")).toContain("tabular-nums");
		// The six-pixel track and its fill carried the quantity in a width a reader had to
		// estimate; nothing writes a width now.
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-progress__fill");
		expect(WEB_COMPONENTS_CSS).not.toContain("width:72px;height:6px");
	});

	test("brackets a key rather than drawing a key cap", () => {
		expect(WEB_COMPONENTS_CSS).toContain('.bf-kbd::before{content:"[";color:var(--dim)}');
		expect(WEB_COMPONENTS_CSS).toContain('.bf-kbd::after{content:"]";color:var(--dim)}');
		const kbd = rule(WEB_COMPONENTS_CSS, ".bf-kbd{");
		expect(kbd).not.toContain("border");
		expect(kbd).not.toContain("background");
	});

	test("de-GitHubs the Markdown block", () => {
		// No underline under a heading: the rule under one was GitHub's, and a heading that
		// carries a rail reads as a section without a second line across the page.
		// A heading's weight step is its section mark: the rail glyph is gone, and the face is the UI's.
		expect(WEB_COMPONENTS_CSS).not.toContain('::before{content:"▏"');
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md h1,.bf-md h2,.bf-md h3,.bf-md h4,.bf-md h5,.bf-md h6{");
		expect(rule(WEB_COMPONENTS_CSS, ".bf-md h1,.bf-md h2,.bf-md h3,.bf-md h4,.bf-md h5,.bf-md h6{")).toContain(
			"var(--font-ui)",
		);
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-md h1,.bf-md h2{padding-bottom");
		// Rule-only rows and a head on the document's own wash, not a full cell grid with a grey band.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md thead th{background:var(--code-plane)");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-md thead th{background:var(--surface)");
		// The design page's framed code block: an inset hairline at the ladder's control corner, not a bleed.
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-md pre{box-shadow:inset 0 0 0 1px var(--inset-container);border-radius:var(--radius-control)",
		);
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-md pre{border:0;border-left");
		expect(WEB_PROSE_CSS).not.toContain("max-width");
	});

	test("draws the document's code on a wash the page cannot lose", () => {
		// A fence, a code span and a kbd each sat on `--surface`, which is the record's own plane: the
		// block had no plane on the page it was written for, and the span stepped up to `--raised` and
		// read louder than the block holding it. One wash, translucent so it contrasts against
		// whichever plane a page chose, stated once beside `--md-plane`; and one ink, because the code
		// span's colour is a fact the palette states (`--md-code`) rather than the document's own text.
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-md code{font-family:var(--font-mono);font-size:.9em;color:var(--md-code);background:var(--code-plane)",
		);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md pre{box-shadow:inset 0 0 0 1px var(--inset-container);");
		expect(WEB_COMPONENTS_CSS).toContain("background:var(--code-plane);font:var(--fs-code)/1.55 var(--font-mono)");
		expect(WEB_COMPONENTS_CSS).toContain("background:var(--code-plane);font:var(--fs-xs)/1.6 var(--font-mono)");
		// The wash is derived from the palette now, not a literal: a neutral mid-grey at a share, which
		// lands on the design page's `#EEF2F6`/`#1A1A1A` over the canvas and still steps off a record.
		expect(WEB_THEME_CSS).toMatch(/--code-plane:rgba\(\d+,\d+,\d+,0\.1\)/);
	});

	test("turns the kit's ring, and states the fact without moving where a reader asked it to", () => {
		// One mark for two pages (#1738): the team card and the plan review's live chip both wear it, so
		// the box, the ink, the cadence, the reduced-motion answer and the print answer are stated once.
		expect(WEB_TURN_CSS).toContain(
			".bf-spin{flex:0 0 auto;align-self:center;inline-size:8px;block-size:8px;border-radius:50%;border:1.5px solid transparent;border-top-color:currentColor;visibility:hidden}",
		);
		expect(WEB_TURN_CSS).toContain(".bf-spin--on{visibility:visible;animation:turn-rotate var(--motion-turn) linear infinite}");
		expect(WEB_TURN_CSS).toContain("@keyframes turn-rotate{to{transform:rotate(360deg)}}");
		// The cadence is the kit's, not a page's literal: one step beside the transitions.
		expect(WEB_COMPONENTS_CSS).toContain("var(--motion-turn)");
		// A reader who asked for less motion keeps the fact and loses the movement.
		expect(WEB_TURN_CSS).toContain("@media (prefers-reduced-motion: reduce){\n.bf-spin--on{animation:none;border-color:currentColor}\n}");
		// A frame is a snapshot, so a turn's motion says nothing on paper.
		expect(WEB_TURN_CSS).toContain("@media print{.bf-spin{display:none}}");
	});
});
