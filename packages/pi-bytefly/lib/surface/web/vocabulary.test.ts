/**
 * The vocabulary half of the kit's contract: the README's own sentence, held to the sheet.
 *
 * `test/web-classes.test.ts` holds a *page's* classes to the sheets it ships; this holds the kit's
 * *prose* to the sheet the kit ships, because nothing else reads `lib/surface/web/README.md`. `ef01313c`
 * renamed four components — chip to tag, a segmented control to a tab, progress to a gauge, a card
 * to a record — and the sentence went on naming the old ones for two rounds of card work while every
 * suite stayed green. A table alone would hold the sheet to itself, so each row is also checked
 * against the sentence: a rename reddens on the row, and a sentence that drops a word reddens on the
 * same row.
 *
 * What the table covers is a *root*: a rule in the sheet whose selector is one bare class, with no
 * `__part` and no `--modifier`. Parts and modifiers are named in the sentence where they matter
 * ("buttons (`--primary`, …)") and enumerating them here would be noise nobody maintains. The shell's
 * `.bf-app*` is excluded below with its reason rather than silently; `bf-footer` needs no exclusion
 * because the sheet rules no root of that name at all — only `.bf-footer__facts`, a part of the shell's
 * footer — which is why a root-only read never sees it.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { raw } from "../../base/html.ts";
import { rulesClass } from "../../../../../test/helpers/web-classes.ts";
import { menu, notice, outline } from "../page/atoms.ts";
import { WEB_COMPONENTS_CSS } from "./components.ts";
import { WEB_PROSE_CSS } from "./components/prose.ts";
import { WEB_SHELL_CSS } from "./shell.ts";
import { WEB_THEME_TOKENS } from "./tokens.ts";
const OPTION_RULES = `.bf-option{display:flex;align-items:baseline;gap:var(--space-2);min-width:0;min-height:24px;padding:var(--space-2) var(--space-4);cursor:pointer;font:var(--fs-sm) var(--font-ui);color:var(--text)}\n.bf-option[aria-selected="true"]{background:var(--accent-soft);color:var(--text)}\n.bf-option__ref{flex:0 0 auto;margin:0;color:var(--muted);font-family:var(--font-mono)}\n.bf-option__lane{flex:0 0 auto;color:var(--lane-role,var(--muted))}\n.bf-option__text{flex:1 1 auto;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text)}\n.bf-option__meta{flex:0 0 auto;margin-left:auto;color:var(--muted)}\n.bf-option mark{background:none;color:inherit;font-weight:var(--fw-semibold);text-decoration:underline;text-underline-offset:2px}\n.bf-option--stack{flex-direction:column;align-items:stretch;gap:0}\n.bf-option--stack .bf-option__ref{margin:0 0 2px;font:var(--fs-xs)/1.5 var(--font-mono);color:var(--dim)}\n.bf-option--stack .bf-option__text{white-space:pre-wrap;overflow-wrap:anywhere}\n@media (pointer:coarse){\n.bf-option{min-height:44px}\n}`;

/** One component the sheet rules, and the word the vocabulary sentence names it by. */
interface Term {
	/** The root class, without its dot. */
	root: string;
	/** What the sentence calls it. Matched whole-word and case-insensitively. */
	word: string;
}

/**
 * Every root the kit's sheets rule, and the word `README.md` names it by.
 *
 * The words are the sentence's, not the class's: "empty state", "shortcut sheet", "Markdown body"
 * and "quote chip" are what a reader looks for, and deriving them from the class name would make
 * this a second copy of the sheet's spelling rather than a check on the prose.
 */
const TERMS: readonly Term[] = [
	{ root: "bf-badge", word: "badge" },
	{ root: "bf-brand", word: "brand" },
	{ root: "bf-btn", word: "buttons" },
	{ root: "bf-theme-toggle", word: "theme toggle" },
	{ root: "bf-code", word: "code" },
	{ root: "bf-comment", word: "comment" },
	{ root: "bf-composer", word: "composer" },
	{ root: "bf-context", word: "context" },
	{ root: "bf-crumbs", word: "crumbs" },
	{ root: "bf-dialog", word: "dialog" },
	{ root: "bf-diff", word: "diff" },
	{ root: "bf-diff-hunk", word: "hunk head" },
	{ root: "bf-diff-line", word: "changed line" },
	{ root: "bf-empty", word: "empty state" },
	{ root: "bf-field", word: "field" },
	{ root: "bf-gauge", word: "gauge" },
	{ root: "bf-input", word: "input" },
	{ root: "bf-kbd", word: "kbd" },
	{ root: "bf-keys", word: "shortcut sheet" },
	{ root: "bf-lane", word: "lane" },
	{ root: "bf-live", word: "live state" },
	{ root: "bf-mark", word: "mark" },
	{ root: "bf-md", word: "Markdown body" },
	{ root: "bf-media", word: "media" },
	{ root: "bf-menu", word: "menu" },
	{ root: "bf-note", word: "note" },
	{ root: "bf-notice", word: "notice" },
	{ root: "bf-option", word: "option" },
	{ root: "bf-outline", word: "outline" },
	{ root: "bf-panel", word: "panel" },
	{ root: "bf-quote-chip", word: "quote chip" },
	{ root: "bf-record", word: "record" },
	{ root: "bf-reload", word: "reload" },
	{ root: "bf-row", word: "row" },
	{ root: "bf-section", word: "section" },
	{ root: "bf-sort", word: "sort" },
	{ root: "bf-spacer", word: "spacer" },
	{ root: "bf-spin", word: "spin" },
	{ root: "bf-status", word: "status" },
	{ root: "bf-table", word: "table" },
	{ root: "bf-tabs", word: "tabs" },
	{ root: "bf-tag", word: "tags" },
	{ root: "bf-textarea", word: "textarea" },
	{ root: "bf-thinking", word: "thinking" },
	{ root: "bf-title", word: "title" },
	{ root: "bf-tree", word: "tree" },
	// `bf-wordmark` draws the glyph beside the wordmark, so the sentence's "brand and mark" is the
	// word for both: one word may stand for more than one root, never the other way round.
	{ root: "bf-wordmark", word: "mark" },
];

/** A root the table leaves out on purpose, and why the vocabulary sentence is not its reader. */
const OUT_OF_SCOPE: readonly { root: string; why: string }[] = [
	{
		root: "bf-app",
		why: "the shell's own column, drawn by layout.ts and described in its own section; the sentence lists the components a page composes",
	},
	{
		root: "bf-pane",
		why: "the shell's main pane and its one document column: anatomy, named in the shell's own section beside `.bf-app`",
	},
	{
		root: "bf-rail",
		why: "the shell's sidebar list — head, list and foot — named in the shell's own section beside `.bf-app`",
	},
];
/** A selector that is one root class and nothing else: no `__part`, no `--modifier`. */
const ROOT = /^\.bf-[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** The section the sentence lives in, from `README.md`. */
const README = join(import.meta.dir, "README.md");

/** Every root class a sheet rules, read from its text rather than from a line of it. */
function rootsIn(css: string): string[] {
	const found = new Set<string>();
	const sheet = css.replace(/\/\*[\s\S]*?\*\//g, "");
	let cursor = 0;
	while (cursor < sheet.length) {
		const open = sheet.indexOf("{", cursor);
		if (open === -1) break;
		// The selector list is everything since the last block closed; a rule that shares a line with
		// the template's opening backtick (`.bf-brand{`) would be missed by a line-anchored read.
		for (const part of sheet.slice(cursor, open).split(",")) {
			const selector = part.trim();
			if (ROOT.test(selector)) found.add(selector.slice(1));
		}
		const close = sheet.indexOf("}", open);
		cursor = close === -1 ? sheet.length : close + 1;
	}
	return [...found].sort();
}

/** The vocabulary sentence, as plain lowercase prose: the first paragraph under the kit's heading. */
function vocabularySentence(): string {
	const text = readFileSync(README, "utf-8");
	const heading = text.indexOf("## The `bf-*` kit");
	const paragraph = text.slice(heading).split("\n\n")[1] ?? "";
	return paragraph.replace(/`/g, "").toLowerCase();
}

/** Every root the sheets rule, from both sheets the kit ships. */
function kitRoots(): string[] {
	return rootsIn(`${WEB_SHELL_CSS}${WEB_COMPONENTS_CSS}`);
}

/** Whether the sentence says a word, whole and in any case: `mark` must not be answered by `markdown`. */
function saysWord(sentence: string, word: string): boolean {
	const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`\\b${escaped}\\b`, "i").test(sentence);
}

/** The roots no term covers and no exclusion names, so each is a component nobody wrote down. */
function unnamed(roots: readonly string[]): string[] {
	const covered = new Set(TERMS.map((term) => term.root));
	const excluded = new Set(OUT_OF_SCOPE.map((entry) => entry.root));
	return roots.filter((root) => !covered.has(root) && !excluded.has(root));
}

describe("the kit's vocabulary", () => {
	test("names every root the kit's sheets rule", () => {
		// A component added to the sheet with no word in the sentence is the rename bug in reverse.
		expect(unnamed(kitRoots())).toEqual([]);
	});

	test("says a word for every root in the table", () => {
		// One direction of the rename: the sentence dropped the word while the table still holds it.
		const sentence = vocabularySentence();
		expect(TERMS.filter((term) => !saysWord(sentence, term.word)).map((term) => `${term.root}: ${term.word}`)).toEqual(
			[],
		);
	});

	test("rules every root the table names, exactly", () => {
		// The other direction: the class is gone, or its name changed under it.
		expect(
			TERMS.filter((term) => !rulesClass(`${WEB_SHELL_CSS}${WEB_COMPONENTS_CSS}`, term.root)).map((term) => term.root),
		).toEqual([]);
	});

	test("keeps every exclusion earning its place", () => {
		// An exclusion must be a root the sheets still rule — a name they no longer rule is a note about
		// nothing — and it must carry the reason it is not a table row.
		const roots = new Set(kitRoots());
		const covered = new Set(TERMS.map((term) => term.root));
		expect(
			OUT_OF_SCOPE.filter((entry) => !roots.has(entry.root) || covered.has(entry.root) || entry.why.trim() === "").map(
				(entry) => entry.root,
			),
		).toEqual([]);
	});

	test("reads the sentence it thinks it reads", () => {
		// The guard is vacuous if the heading or the paragraph moves; this is the read, pinned.
		expect(vocabularySentence()).toContain("marks the kit");
		expect(saysWord(vocabularySentence(), "markdown body")).toBe(true);
	});

	test("reddens on a dropped root and on a stale word, so a green means what it says", () => {
		// Two self-tests fed through the same filters: a sentence that lost `tags`, and a table row the
		// sheet no longer rules. `ef01313c`'s `.bf-card` is the class that would have been caught.
		const sentence = "brand and mark, tabs, and a card";
		expect(TERMS.filter((term) => !saysWord(sentence, term.word)).map((term) => term.root)).toContain("bf-tag");
		expect(rulesClass(WEB_COMPONENTS_CSS, "bf-card")).toBe(false);
	});
});

/** The document's own rules: the ladder, the two widths, and the ink a done item wears. */
describe("the document's rules", () => {
	test("steps the heading ladder six times, and never down", () => {
		// Four levels were set and two were left to the user agent, so a README's h3 read quieter than
		// its h4 and its h6 was 10px — under the kit's own smallest size.
		for (const [tag, size, weight] of [
			["h1", "1.5em", "--fw-semibold"],
			["h2", "1.25em", "--fw-semibold"],
			["h3", "1.1em", "--fw-semibold"],
			["h5", ".95em", "--fw-semibold"],
			["h6", ".9em", "--fw-medium"],
		] as const) {
			expect(WEB_COMPONENTS_CSS, tag).toContain(`.bf-md ${tag}{font-size:${size};font-weight:var(${weight})`);
		}
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md h4{font-size:1em;font-weight:var(--fw-semibold)}");
	});

	test("states no width on a block at all — the token is not in the family, anywhere", () => {
		// Card 1524 finished what 1522 started: the two survivors were spelled as a range condition
		// and a logical property, so the family does not contain the token at all. That is the whole
		// assertion, and it covers the comments in this string too — an explanation has to be written
		// without naming the property it explains.
		expect(WEB_PROSE_CSS).not.toContain("max-width");
	});

	test("states no width on a block, and keeps the table's own floor", () => {
		// Card 1522 removed the pair of caps — a read measure for prose and a wide one for data — so
		// the document fills whatever box a page gives it. The table's container query is not a width
		// on a block: it floors a cell where the *box* is narrow, which is the opposite promise.
		expect(WEB_COMPONENTS_CSS).not.toContain("max-width:var(--measure-wide)");
		expect(WEB_COMPONENTS_CSS).not.toContain("max-width:var(--measure-prose)");
		expect(WEB_COMPONENTS_CSS).toContain("@container (width <= 600px){.bf-md td{min-width:14em}}");
	});

	test("indents a list without hanging a bullet, and leaves inline code unboxed", () => {
		// A list item starts on the prose edge, so the bullet hangs; inline code is its ink alone,
		// with no padding chip that a paragraph opening on one would have to cancel.
		expect(WEB_COMPONENTS_CSS).toContain("margin-block:0 1em}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md ul,.bf-md ol{padding-left:1.4em}");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-md p>code:first-child{padding-left:0}");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-md code{font-family:var(--font-mono);font-size:.9em;color:var(--md-code)}",
		);
	});

	test("prints a fence on the canvas, with no frame or wash, and keeps its fold", () => {
		// The flat option retires the framed plane: the fence is text on the canvas and the row still
		// folds at its spaces. The proof that the box lands there is measured on a served page
		// (`extensions/codebase/view/browse/breakpoints.test.ts`), because a string cannot say where.
		expect(WEB_COMPONENTS_CSS).toContain(".bf-md pre{margin-block:0 1em;padding:var(--space-1) 0;");
		expect(WEB_COMPONENTS_CSS).not.toContain(".bf-md pre{box-shadow:inset 0 0 0 1px var(--inset-container)");
		expect(WEB_COMPONENTS_CSS).not.toContain("margin-left:calc(-2px - var(--space-4))");
		expect(WEB_COMPONENTS_CSS).toContain("white-space:pre-wrap");
	});

	test("strokes the tick in the appearance's canvas, not a literal white", () => {
		// The image cannot read a token, so it is derived per appearance in tokens.ts: a literal white
		// on the dark theme's success green measured 2.54:1, under the 3 a drawn control owes.
		expect(WEB_COMPONENTS_CSS).toContain("background:var(--success) var(--tick) center/11px 11px no-repeat");
		expect(WEB_THEME_TOKENS.dark["--tick"]).toContain(encodeURIComponent(WEB_THEME_TOKENS.dark["--canvas"] as string));
		expect(WEB_THEME_TOKENS.light["--tick"]).toContain(
			encodeURIComponent(WEB_THEME_TOKENS.light["--canvas"] as string),
		);
	});
});

describe("the comment and composer slots", () => {
	test("blocks a comment's parts for a page that draws them as spans", () => {
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-comment,.bf-comment__label,.bf-comment__quote,.bf-comment__body{display:block}",
		);
	});

	test("rules the composer's head, note and pin, and centres the row", () => {
		expect(WEB_COMPONENTS_CSS).toContain(".bf-composer__head{");
		expect(WEB_COMPONENTS_CSS).toContain("margin:calc(var(--space-3)*-1) calc(var(--space-3)*-1) var(--space-2)");
		expect(WEB_COMPONENTS_CSS).toContain("border-bottom:1px solid var(--border)");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-composer__note{margin-left:auto;color:var(--warn);");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-composer__pin{margin:6px 0 0;");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-composer__row{display:flex;align-items:center;");
	});
});

describe("the native dialog kit", () => {
	test("styles the native wrapper and backdrop beside the legacy .bf-dialog", () => {
		expect(WEB_COMPONENTS_CSS).toContain(".bf-dialog{position:fixed;inset:0");
		expect(WEB_COMPONENTS_CSS).toContain("dialog.bf-dialog{");
		expect(WEB_COMPONENTS_CSS).toContain("dialog.bf-dialog::backdrop{background:transparent}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-dialog__panel{");
		// The option row's whole recipe, and its mark after the dialog's so the ink survives selection.
		expect(WEB_COMPONENTS_CSS.slice(WEB_COMPONENTS_CSS.indexOf(".bf-dialog mark"))).toContain(OPTION_RULES);
	});
});

describe("the disclosure menu", () => {
	test("rules the shared recipe once, for every menu in the kit", () => {
		for (const rule of [
			".bf-menu{position:relative;display:inline-flex}",
			".bf-menu__trigger{list-style:none;cursor:pointer;display:inline-flex;align-items:baseline;gap:var(--space-2);text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}",
			".bf-menu__trigger::-webkit-details-marker{display:none}",
			".bf-menu[open] .bf-menu__trigger{border-color:var(--accent);background:var(--accent-soft);color:var(--text)}",
			".bf-menu__list{position:absolute;top:100%;z-index:5;display:flex;flex-direction:column;gap:2px;max-width:calc(100vw - 2*var(--space-4));margin-top:6px;padding:var(--space-1);border:1px solid var(--border);border-radius:var(--radius-md);background:var(--raised);box-shadow:var(--shadow-2)}",
			".bf-menu:not([open]) .bf-menu__list{display:none}",
			".bf-menu__item{display:flex;align-items:baseline;gap:var(--space-2);width:100%;text-align:left;justify-content:flex-start}",
			'.bf-menu__item[aria-current="page"],.bf-menu__item[aria-current="true"]{border-color:var(--accent);background:var(--accent-soft);color:var(--text)}',
			".bf-menu__meta{margin-left:auto;color:var(--dim);font-family:var(--font-mono);font-size:var(--fs-xs)}",
		])
			expect(WEB_COMPONENTS_CSS).toContain(rule);
	});

	test("anchors the panel by modifier: left, right and up", () => {
		expect(WEB_COMPONENTS_CSS).toContain(".bf-menu--left .bf-menu__list{left:0}");
		expect(WEB_COMPONENTS_CSS).toContain(".bf-menu--right .bf-menu__list{right:0}");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-menu--up .bf-menu__list{top:auto;bottom:calc(100% + 6px);margin-top:0;max-height:min(320px,40vh);overflow-y:auto}",
		);
	});

	test("emits the kit's markup from the one atom, and escapes what a page hands it", () => {
		const html = menu({
			id: "demo-menu",
			className: "demo-menu bf-menu--left bf-menu--up",
			hidden: true,
			trigger: { id: "demo-open", label: "Demo actions", text: "Act <now>" },
			items: [
				{ label: "Save & go", href: "/save?a=1", title: "Save <it>", meta: "cmd", current: "page" },
				{ label: "Copy", id: "copy", disabled: true, attrs: { "data-copy": "path" } },
			],
		});
		expect(html).toContain('<details class="bf-menu demo-menu bf-menu--left bf-menu--up" id="demo-menu" hidden>');
		expect(html).toContain(
			'<summary class="bf-btn bf-menu__trigger" id="demo-open" aria-label="Demo actions">Act &lt;now&gt;</summary>',
		);
		expect(html).toContain(
			'<div class="bf-menu__list"><a class="bf-btn bf-menu__item" href="/save?a=1" title="Save &lt;it&gt;" aria-current="page">Save &amp; go<span class="bf-menu__meta">cmd</span></a>',
		);
		expect(html).toContain(
			'<button type="button" class="bf-btn bf-menu__item" id="copy" disabled data-copy="path">Copy</button>',
		);
	});

	test("lists a client-filled menu's rows and opens from a row above its fold", () => {
		const html = menu({
			id: "filled",
			className: "bf-menu--right",
			open: true,
			trigger: { label: "More", text: "More" },
			listId: "filled-list",
			items: null,
		});
		expect(html).toContain('<details class="bf-menu bf-menu--right" id="filled" open>');
		expect(html).toContain('<div class="bf-menu__list" id="filled-list"></div>');
	});
});

describe("the outline", () => {
	test("rules the shared recipe once, on the settled 32px row", () => {
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline{min-width:0}");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-outline__title{display:flex;align-items:center;min-height:32px;margin:0;font:var(--fw-semibold) var(--fs-sm)/var(--lh-snug) var(--font-ui);color:var(--muted)}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline__list{list-style:none;margin:0;padding:0}");
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-outline__link{display:flex;align-items:center;gap:var(--space-2);min-height:32px;padding:0 8px;border-radius:var(--radius-sm);color:var(--muted);font:var(--fs-sm)/var(--lh-snug) var(--font-ui);text-decoration:none}",
		);
		expect(WEB_COMPONENTS_CSS).toContain(".bf-outline__link:hover{background:var(--surface);color:var(--text)}");
		expect(WEB_COMPONENTS_CSS).toContain(
			'.bf-outline__link[aria-current="true"]{background:var(--accent-soft);color:var(--text);font-weight:var(--fw-semibold)}',
		);
		expect(WEB_COMPONENTS_CSS).toContain(
			".bf-outline__label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
		);
	});

	test("emits the kit's markup from the one atom, and escapes what a page hands it", () => {
		const html = outline({
			title: "Sections <now>",
			titleId: "outline-title",
			listId: "outline-list",
			className: "review-outline",
		});
		expect(html).toContain('<nav class="bf-outline review-outline" aria-labelledby="outline-title">');
		expect(html).toContain(
			'<p class="bf-outline__title" id="outline-title">Sections &lt;now&gt;</p><ul class="bf-outline__list" id="outline-list"></ul>',
		);
		expect(String(outline({ title: "Sections" }))).toBe(
			'<nav class="bf-outline"><p class="bf-outline__title">Sections</p><ul class="bf-outline__list"></ul></nav>',
		);
	});
});

describe("the notice callout", () => {
	test("rules one toned callout with a rule under its caption and no left or top edge", () => {
		for (const rule of [
			".bf-notice{display:flex;flex-direction:column;gap:var(--space-2);padding:var(--space-2) var(--space-3);border-radius:var(--radius-sm);background:var(--search-soft);color:var(--muted);font:var(--fs-sm)/1.5 var(--font-ui)}",
			".bf-notice__row{display:flex;align-items:baseline;gap:var(--space-2);margin:0;min-width:0}",
			".bf-notice__cap{padding-bottom:var(--space-1);border-bottom:2px solid var(--warn);color:var(--text);font-weight:var(--fw-semibold)}",
			".bf-notice__text{min-width:0;overflow-wrap:anywhere}",
			".bf-notice__action{margin-left:auto}",
			".bf-notice--accent{background:var(--accent-soft)}",
			".bf-notice--accent .bf-notice__cap{border-bottom-color:var(--accent)}",
			".bf-notice--danger{background:var(--danger-soft)}",
			".bf-notice--danger .bf-notice__cap{border-bottom-color:var(--danger)}",
		])
			expect(WEB_COMPONENTS_CSS).toContain(rule);
		const noticeSheet = WEB_COMPONENTS_CSS.slice(
			WEB_COMPONENTS_CSS.indexOf(".bf-notice{"),
			WEB_COMPONENTS_CSS.indexOf(".bf-empty{"),
		);
		expect(noticeSheet).not.toContain("border-left");
		expect(noticeSheet).not.toContain("border-top");
	});

	test("emits the kit's markup from the one atom, escaping words and trusting the body and action", () => {
		const filled = notice({
			tone: "danger",
			id: "demo-notice",
			className: "page-notice",
			hidden: true,
			caption: "Careful <now>",
			sentence: "A thing & another",
			action: raw('<button type="button" class="bf-btn">Retry</button>'),
		});
		expect(String(filled)).toBe(
			'<div class="bf-notice bf-notice--danger page-notice" id="demo-notice" hidden role="status"><p class="bf-notice__row"><span class="bf-notice__cap">Careful &lt;now&gt;</span><span class="bf-notice__text">A thing &amp; another</span><span class="bf-notice__action"><button type="button" class="bf-btn">Retry</button></span></p></div>',
		);
		const clientFilled = notice({
			id: "note",
			captionId: "note-head",
			sentenceId: "note-text",
			body: raw('<div id="note-list"></div>'),
		});
		expect(String(clientFilled)).toBe(
			'<div class="bf-notice" id="note" role="status"><p class="bf-notice__row"><span class="bf-notice__cap" id="note-head"></span><span class="bf-notice__text" id="note-text"></span></p><div id="note-list"></div></div>',
		);
	});
});
