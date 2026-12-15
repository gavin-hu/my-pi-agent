/**
 * Pure HTML atoms shared by the Bytefly browser pages.
 *
 * Each helper returns a string with every dynamic *value* escaped through
 * `lib/escape.ts`. Fields documented as trusted (`css`, an `icon` glyph, an
 * attribute key) are code-authored constants, never model or file text.
 */

import { escapeHtml } from "../../base/escape.ts";
import { type Html, raw } from "../../base/html.ts";
import { pageSource } from "../../base/text.ts";
import { dialog } from "./dialog.ts";
import { THEME_JS_PATH } from "./theme.ts";
import { SIDEBAR_COLLAPSE_MAX } from "../web/shell.ts";
import { WEB_THEME_TOKENS } from "../web/tokens.ts";

/** Options for {@link docHead}. */
export interface DocHeadOptions {
	/** Page title, escaped. */
	title: string;
	/** Trusted CSS assembled by the page, brand-marked by whoever owns the sheet. */
	css: Html;
	/**
	 * The mount prefix this page answers under — the path a mount serves it on — or
	 * `""` at the origin's root. A page's scripts and links are emitted under it,
	 * because a session serves several pages on one origin.
	 */
	base?: string;
}

/**
/**
 * The sentence every served page says when the window is too narrow for it.
 *
 * The number is the rule's, derived rather than typed: the warning fires at
 * `SIDEBAR_COLLAPSE_MAX - 0.02` (`narrowWarning`), so a sentence stating a second number was
 * 140px under the width it described — a reader told 720 saw the warning at 859 (#1496). The
 * rule's own reason: below the collapse the page stops being the page it was drawn as — the
 * rail becomes a band and the header gives up its single line. Exported so a case can hold the
 * rendered page to one sentence rather than to a copy of it.
 */
export const WIDTH_WARNING_TEXT = `This page needs a device width above ${SIDEBAR_COLLAPSE_MAX}px`;

/**
 * The warning a served page carries above its shell; the stylesheet shows it below the collapse.
 *
 * `role="status"` and not `alert`: it is not an error and must not interrupt a reader who arrived
 * on a narrow window on purpose. It is present at first paint whether or not it is displayed, so a
 * screen reader meets it in document order — and it says its piece without a client script.
 */
export function widthWarning(): Html {
	return raw(`<div class="bf-app__width-warning" role="status">${escapeHtml(WIDTH_WARNING_TEXT)}</div>`);
}

/**
 * A page's browser-tab title: `<page> · <subject> · <count>`.
 *
 * One convention across the served pages, so a strip of tabs reads as one product. The
 * page's name comes first, lowercase and the same word `appHead`'s `product`
 * carries; then what the page is showing; then the count a reader opens the tab for. A
 * part the page does not have is left out rather than drawn empty, so a board with
 * nothing open reads `board · my-pi-agent` and a plan reads `plan review · <its title>`.
 */
export function tabTitle(product: string, subject?: string, count?: string): string {
	const kept = [product, subject, count];
	return kept.filter((part) => part !== undefined && part !== "").join(" · ");
}

/**
 * The same body, as the browser receives it.
 *
 * The board's count is live, so its tab is repainted on every frame and this rule has to
 * cross into the bundle. The body is a value the fragment substitutes, so only `.replace`'s
 * replacement patterns are forbidden; `test/spliced-bodies.test.ts` holds them.
 */
export const TAB_TITLE_JS = pageSource(tabTitle);

/**
 * The `data-base` attribute a page's `<html>` carries, which its own bundle reads
 * (`base()` in `client-runtime.ts`) to build every URL it emits.
 *
 * `""` — the origin's root — writes nothing at all, so a page served alone is markup
 * without a mount to name.
 */
export function baseAttribute(base: string): string {
	return base === "" ? "" : ` data-base="${escapeHtml(base)}"`;
}

/**
 * The shared document head: charset, viewport, colour scheme, title, the page
 * CSS, and the pre-paint theme bootstrap. The body and its scripts stay with
 * each page.
 */
export function docHead(options: DocHeadOptions): Html {
	return raw(`<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(options.title)}</title>
${markIcon()}
<style>${options.css}</style>
<script src="${options.base ?? ""}${THEME_JS_PATH}"></script>`);
}

/**
 * The mark's blocks: `█▀█` over `█▀ █`, as `[x, height]` per row in a 4x2 grid.
 *
 * One shape, three places — the header lockup, the tab icon, and the TUI header's
 * half-blocks — so it is written once. The rows differ: the top fills x=2, the bottom
 * leaves it empty and fills x=3, which is what makes the mark read as two glyphs.
 */
const MARK_ROWS: ReadonlyArray<{ group: "top" | "bottom"; rects: ReadonlyArray<readonly [number, number]> }> = [
	{
		group: "top",
		rects: [
			[0, 1],
			[1, 0.5],
			[2, 1],
		],
	},
	{
		group: "bottom",
		rects: [
			[0, 1],
			[1, 0.5],
			[3, 1],
		],
	},
];

/** One row of the mark, as `<rect>`s starting at `y`. */
function markRowRects(row: (typeof MARK_ROWS)[number], y: number): string {
	return row.rects.map(([x, height]) => `<rect x="${x}" y="${y}" width="1" height="${height}"/>`).join("");
}

/**
 * The mark as a standalone SVG, in one appearance's colours.
 *
 * A favicon is its own document: it cannot read the page's tokens, so the fills are
 * resolved here from the same palette the page paints with, and each appearance gets
 * its own icon.
 */
function markSvg(fills: { top: string; bottom: string }): string {
	const rows = MARK_ROWS.map((row, index) => `<g fill="${fills[row.group]}">${markRowRects(row, index)}</g>`);
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2">${rows.join("")}</svg>`;
}

/**
 * The tab icon: the mark, in the appearance the page is showing.
 *
 * The two links are the markup's answer, for a reader whose scripts have not run: the dark icon is
 * the plain `rel="icon"` — the page paints dark at `:root` — and the light one is the override a
 * light system asks for. The scripts are the answer for a reader who *chose* an appearance: on
 * `html[data-theme]` set by `THEME_JS` or the toggle, `markIcons` points both links at that
 * appearance through these ids. Without it a page toggled light on a dark system kept a mark tuned
 * for the other one, because a stored choice and a system preference are two different facts.
 */
export function markIcon(): Html {
	const dark = encodeURIComponent(
		markSvg({ top: WEB_THEME_TOKENS.dark["--accent"], bottom: WEB_THEME_TOKENS.dark["--signature"] }),
	);
	const light = encodeURIComponent(
		markSvg({ top: WEB_THEME_TOKENS.light["--accent"], bottom: WEB_THEME_TOKENS.light["--signature"] }),
	);
	return raw(`<link rel="icon" id="tab-mark-dark" type="image/svg+xml" href="data:image/svg+xml,${dark}">
<link rel="icon" id="tab-mark-light" type="image/svg+xml" media="(prefers-color-scheme: light)" href="data:image/svg+xml,${light}">`);
}

/**
 * The Bytefly nameplate: the two-tone half-block mark, the `bytefly` wordmark,
 * and the product name. The mark mirrors the TUI header (`█▀█` / `█▀ █`), drawn
 * as a 4x2 grid whose `top` row is `--accent` (the byte) and whose `bottom` row is
 * `--signature` (the fly). The grid's unit is the box divided by four, which is why
 * `--brand-mark` is a multiple of 8: an 8px unit and a 4px half-block are whole
 * pixels at 1x on every display the pages are read on.
 */
function brandLockup(product: string): string {
	const rows = MARK_ROWS.map((row, index) => `<g class="bf-mark__${row.group}">${markRowRects(row, index)}</g>`);
	return `<span class="bf-brand"><svg class="bf-mark" viewBox="0 0 4 2" aria-hidden="true">${rows.join("")}</svg><span class="bf-wordmark">bytefly</span><span class="bf-context">${escapeHtml(product)}</span><span class="bf-brand__rule" aria-hidden="true"></span></span>`;
}

/**
 * The theme toggle button. Keeps the `#theme-toggle` id and `.theme-glyph`
 * span the shared `THEME_TOGGLE_JS` scripts find.
 */
export function themeToggle(): Html {
	return raw(
		`<button type="button" class="bf-btn bf-btn--icon bf-theme-toggle" id="theme-toggle" aria-label="Toggle light and dark theme" title="Toggle light and dark theme"><span class="theme-glyph" aria-hidden="true">\u263E</span></button>`,
	);
}

/**
 * The page's subject: what this page is of — a repository's name, a served root.
 *
 * It is the toolbar's splitter as well as its label, so the only thing after it is the page's
 * own facts and the app's chrome. The whole value is on the hover, because the line truncates
 * its head: two clones of one repository, or two served folders, are told apart by the path.
 *
 * That truncation is the span's `direction: rtl`, and an rtl paragraph moves a leading neutral
 * character — the `/` an absolute path opens with — to the visual end. The isolate is the
 * label's: it keeps the slash where a reader put it, and it is a `bdi` rather than a `dir` so a
 * name that reads right to left still does.
 */
/** What the identity row's subject says: the label, and the whole value it stands for. */
export interface PageSubjectOptions {
	/** Element id, for a client that repaints the label. */
	id?: string;
	/** Visible label, escaped. */
	label: string;
	/** The whole value, on the hover; the label may be a truncated head of it. */
	title: string;
}

function pageSubject(options: PageSubjectOptions): string {
	const id = options.id === undefined ? "" : ` id="${escapeHtml(options.id)}"`;
	return `<span class="bf-context bf-context--subject"${id} title="${escapeHtml(options.title)}"><bdi>${escapeHtml(options.label)}</bdi></span>`;
}

/**
 * The live-state line: the state's colour, its glyph, and its word.
 *
 * The tone is a `bf-tone--*` modifier and the glyph is decoration, so a client repaints the
 * word and the class and never the shape ({@link paintLive} does exactly that). The line also
 * carries the kit's turn mark (`bf-spin`, drawn by `components/turn.ts`) in the slot the glyph
 * keeps, for a page whose state is a round in progress: it is absent until a page turns it on,
 * because at rest the line carries one mark and four served pages pay that width for it.
 * `attrs` carries a page's own hooks — the browse pages put their polling interval and the revision
 * of what they drew there. The line is not a live region: the header is where a reader looks
 * for the state, and a page that announced every repaint would talk over its own content.
 */
function liveChip(options: {
	id: string;
	label: string;
	title?: string;
	hidden?: boolean;
	attrs?: Record<string, string>;
}): Html {
	const title = options.title === undefined ? "" : ` title="${escapeHtml(options.title)}"`;
	const attrs = Object.entries(options.attrs ?? {})
		.map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
		.join("");
	return raw(
		`<span class="bf-live bf-tone--accent" id="${escapeHtml(options.id)}"${title}${attrs}${options.hidden ? " hidden" : ""}><span class="bf-live__glyph" aria-hidden="true">◉</span><span class="bf-spin bf-live__spin" aria-hidden="true"></span><span class="bf-live__text">${escapeHtml(options.label)}</span></span>`,
	);
}

/**
 * The live line's one action: reload the page.
 *
 * It starts hidden and a client reveals it when the page stops being true — the folder it
 * drew changed on disk, or the stream it reads has gone. Reloading is not a write: a page
 * that cannot change a card can still ask the server for the page again.
 */
function reloadChip(options: { title: string }): Html {
	return raw(
		`<button type="button" class="bf-reload bf-tone--warn" id="reload-hint" title="${escapeHtml(options.title)}" hidden><span aria-hidden="true">⟳</span>reload</button>`,
	);
}

/** Options for {@link liveBadge}: the chip's start state and the reload control beside it. */
export interface LiveBadgeOptions {
	/** Element id of the state line. */
	id: string;
	/** Visible start word, escaped. */
	label: string;
	/** Hover for the state line, escaped. */
	title?: string;
	/** Hover for the reload control, escaped. */
	reloadTitle: string;
	/** Starts hidden, for a page that fills the state from its own script. */
	hidden?: boolean;
	/** Extra code-authored attributes on the state line; keys and values escaped. */
	attrs?: Record<string, string>;
}

/**
 * The live line and its one action as one atom: the state, and the reload control beside it.
 *
 * A page that drew the pair itself could put the reload on the other side of the chrome, or
 * give it a different id from the one `liveBind` writes to. One helper emits both, in the
 * order a reader sees them, and the pair's client half reaches them through those ids.
 */
export function liveBadge(options: LiveBadgeOptions): Html {
	return raw(`${liveChip(options)}${reloadChip({ title: options.reloadTitle })}`);
}

/** The `?` button that opens {@link keysSheet}, which is the one trigger both pages use. */
export function keysButton(): Html {
	return raw(
		button({
			label: "?",
			variant: "icon",
			id: "keys-open",
			title: "Keyboard shortcuts",
			// A sheet trigger reports its own state, and it starts shut: the script keeps it true from
			// there (`dialogScript`), and the markup says the one thing a page without a script has.
			attrs: { "aria-haspopup": "dialog", "aria-expanded": "false" },
		}),
	);
}

/** The app's chrome, in the identity row's last zone: the key sheet, then the theme toggle. */
function toolbarChrome(keys: boolean): string {
	return `<div class="bf-app__chrome">${keys ? keysButton() : ""}${themeToggle()}</div>`;
}

/** Options for {@link appHead}: the page's name, what it is of, and its own two rows. */
export interface AppHeadOptions {
	/** The product name the lockup carries, and the word `tabTitle` names the page by, e.g. `board`. */
	product: string;
	/** The page's subject, as the identity row's one truncating label reads it. */
	subject: PageSubjectOptions;
	/** Trusted markup for the facts zone: the live line, its reload, or the page's own sentence. */
	facts: Html;
	/**
	 * Trusted markup for the page's own controls. Absent on a page with none, which has one row —
	 * and so no rule, because a line with nothing under it draws the head's border twice.
	 */
	controls?: Html;
	/** A page's own class on the identity row, code-authored. */
	identityClass?: string;
	/** A page's own class on the control row, code-authored. */
	controlsClass?: string;
	/**
	 * Whether the chrome zone carries the key sheet's `?`; the default is yes.
	 *
	 * A page that serves no sheet passes `false`: a trigger for a dialog the page never
	 * includes is a control that does nothing, and the file view and the problem page are
	 * both such pages.
	 */
	keys?: boolean;
}

/**
 * The app head: the identity row, over the page's own control row when it has one.
 *
 * One atom writes the shell's whole header, so no page can put the row rule where no row follows
 * it: the mark, the subject, the facts and the app's chrome sit in the identity row, and the rule
 * and the control row are written only for a page that passes controls. A page's classes reach
 * its own row through `identityClass` and `controlsClass`; the zones themselves are the kit's.
 */
export function appHead(options: AppHeadOptions): Html {
	const identity = options.identityClass === undefined ? "" : ` ${options.identityClass}`;
	const row = `<header class="bf-app__head"><div class="bf-app__id${identity}">${brandLockup(options.product)}${pageSubject(options.subject)}<div class="bf-app__facts">${options.facts}</div>${toolbarChrome(options.keys !== false)}</div>`;
	if (options.controls === undefined) return raw(`${row}</header>`);
	const controls = options.controlsClass === undefined ? "" : ` ${options.controlsClass}`;
	return raw(
		`${row}<div class="bf-app__rule"></div><div class="bf-app__ctl${controls}">${options.controls}</div></header>`,
	);
}

/**
 * The footer: one line, and only where the page's content came from.
 *
 * The live state and the key-sheet affordance live in the header, which never scrolls away,
 * so a footer that repeated them would be a second place for a fact the reader already has.
 * The line wraps rather than cutting a fact off it, so the end that names the folder always
 * survives. `factsId` is for a page whose client keeps the line true after a frame; the
 * facts ride the document so a slow frame never leaves the footer blank.
 */
/** The footer's inputs: one line of facts, the id a client keeps it true through, and a page's own control. */
export interface PageFooterOptions {
	facts: string;
	factsId?: string;
	/**
	 * A page's own control, beside the line of facts.
	 *
	 * The facts are text and stay escaped; a page that wants a control here hands markup, and the one
	 * reason to is that the fact *is* a control — the plan review's `rev ▾` compares the plan with a
	 * revision the store kept, and a revision is a property of the artifact the footer already names,
	 * not of the page's condition in its header (#1740). Absent, the footer emits exactly what it did.
	 */
	extra?: Html;
}

export function pageFooter(options: PageFooterOptions): Html {
	const id = options.factsId === undefined ? "" : ` id="${escapeHtml(options.factsId)}"`;
	const extra = options.extra === undefined ? "" : options.extra;
	return raw(
		`<footer class="bf-app__foot"><span class="bf-footer__facts"${id}>${escapeHtml(options.facts)}</span>${extra}</footer>`,
	);
}

/** A state's tone, mapping to a `bf-tone--*` modifier. */
export type ChipTone = "accent" | "success" | "warn" | "danger" | "dim" | "muted";

/** Options for {@link chip}. */
export interface ChipOptions {
	/** Visible text, escaped. */
	label: string;
	/** Optional tone modifier. */
	tone?: ChipTone;
	/** Trusted leading glyph or SVG. */
	icon?: Html;
	/** A page's own class, code-authored, appended after the kit's own. */
	className?: string;
	/** Extra code-authored attributes — a tooltip, an accessible name; keys and values escaped. */
	attrs?: Record<string, string>;
}

/** A status tag: a glyph and a word on a 2px rail, with no box around them. */
export function chip(options: ChipOptions): Html {
	const tone = options.tone ? ` bf-tone--${options.tone}` : "";
	const page = options.className ? ` ${options.className}` : "";
	const icon = options.icon ? `<span class="bf-tag__glyph" aria-hidden="true">${options.icon}</span>` : "";
	const attrs = Object.entries(options.attrs ?? {})
		.map(([key, value]) => ` ${key}="${escapeHtml(value)}"`)
		.join("");
	return raw(`<span class="bf-tag${tone}${page}"${attrs}>${icon}${escapeHtml(options.label)}</span>`);
}

/** A button variant, mapping to a `bf-btn--*` modifier. */
export type ButtonVariant = "primary" | "ghost" | "icon";

/** Options for {@link button}. */
export interface ButtonOptions {
	/** Visible text, escaped. */
	label: string;
	/** Optional variant modifier. */
	variant?: ButtonVariant;
	/** Element id. */
	id?: string;
	/** Tooltip and accessible name. */
	title?: string;
	/** Sets `aria-pressed` when defined. */
	pressed?: boolean;
	/** Extra code-authored attributes; keys and values are escaped. */
	attrs?: Record<string, string>;
}

/** A `type="button"` control wired to the kit classes. */
export function button(options: ButtonOptions): Html {
	const classes = options.variant ? `bf-btn bf-btn--${options.variant}` : "bf-btn";
	const attrs: Array<[string, string]> = [];
	if (options.id) attrs.push(["id", options.id]);
	if (options.title) attrs.push(["title", options.title]);
	if (options.pressed !== undefined) attrs.push(["aria-pressed", String(options.pressed)]);
	for (const [key, value] of Object.entries(options.attrs ?? {})) attrs.push([key, value]);
	const rendered = attrs.map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join("");
	return raw(`<button type="button" class="${classes}"${rendered}>${escapeHtml(options.label)}</button>`);
}

export type NoticeTone = "warn" | "danger" | "accent";
type NoticeText = { tone?: NoticeTone; caption?: string; captionId?: string; sentence?: string; sentenceId?: string };
type NoticeShape = { action?: Html; body?: Html; id?: string; hidden?: boolean; className?: string };
function noticeImpl(o: NoticeText & NoticeShape): Html {
	const attr = (name: string, v?: string): string => (v === undefined ? "" : ` ${name}="${escapeHtml(v)}"`);
	const tone = o.tone === undefined ? "" : ` bf-notice--${o.tone}`;
	const cls = `bf-notice${tone}${o.className === undefined ? "" : ` ${o.className}`}`;
	const part = (n: string, w?: string, i?: string): string =>
		`<span class="bf-notice__${n}"${attr("id", i)}>${escapeHtml(w ?? "")}</span>`;
	const cap = part("cap", o.caption, o.captionId);
	const text = part("text", o.sentence, o.sentenceId);
	const action = o.action === undefined ? "" : `<span class="bf-notice__action">${o.action}</span>`;
	const row = cap + text + action === "" ? "" : `<p class="bf-notice__row">${cap}${text}${action}</p>`;
	const hidden = o.hidden ? " hidden" : "";
	return raw(`<div class="${cls}"${attr("id", o.id)}${hidden} role="status">${row}${o.body ?? ""}</div>`);
}
export { noticeImpl as notice };

/** One row of a {@link menu}: a button, or a link when `href` names a route. */
export interface MenuItem {
	/** Visible label, escaped. */
	label: string;
	/** The route a link opens; absent renders a button. */
	href?: string;
	/** A trailing mono word the row carries (the review's preset name), escaped. */
	meta?: string;
	/** Marks the row as the one being shown: `page` for a route link, `true` for a button. */
	current?: "page" | "true";
	/** Tooltip text, escaped. */
	title?: string;
	/** Element id. */
	id?: string;
	/** Disables a button; a link has no disabled state. */
	disabled?: boolean;
	/** Adds the `download` hint to a link. */
	download?: boolean;
	/** A page's own class, code-authored, appended after the kit's. */
	className?: string;
	/** Extra code-authored attributes; keys and values are escaped. */
	attrs?: Record<string, string>;
}

/** The trigger a {@link menu} opens with: its content and the button shape it wears. */
export interface MenuTrigger {
	/** Visible text, escaped; absent when `content` carries trusted markup. */
	text?: string;
	/** Trusted trigger markup, for a trigger with its own spans (the review's compare row). */
	content?: Html;
	/** Element id. */
	id?: string;
	/** Tooltip, escaped. */
	title?: string;
	/** Accessible name, escaped; the name a glyph-only trigger needs. */
	label?: string;
	/** The button variant it wears: `icon` for the head's glyph trigger, none for a plain one. */
	variant?: ButtonVariant;
	/** A page's own class, code-authored, appended after the kit's. */
	className?: string;
}

/** Options for {@link menu}. */
export interface MenuOptions {
	/** The disclosure's id. */
	id?: string;
	/** Anchor modifiers (`bf-menu--left`, `--right`, `--up`) and a page's own class. */
	className?: string;
	/** What the disclosure's summary shows and the button it wears. */
	trigger: MenuTrigger;
	/** The rows, or `null` for a list a client fills through `listId`. */
	items: readonly MenuItem[] | null;
	/** Element id on the list, for the client that fills it. */
	listId?: string;
	/** Starts open, for a disclosure a page shows as a row above its fold. */
	open?: boolean;
	/** Starts hidden, for a control a client reveals once it has something to list. */
	hidden?: boolean;
}

/** One menu row: a route link when `href` is set, else a button. */
function menuItem(item: MenuItem): string {
	const classes = item.className === undefined ? "bf-btn bf-menu__item" : `bf-btn bf-menu__item ${item.className}`;
	const id = item.id === undefined ? "" : ` id="${escapeHtml(item.id)}"`;
	const attrs: Array<[string, string]> = [];
	if (item.title !== undefined) attrs.push(["title", item.title]);
	if (item.current !== undefined) attrs.push(["aria-current", item.current]);
	for (const [key, value] of Object.entries(item.attrs ?? {})) attrs.push([key, value]);
	const rendered = attrs.map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join("");
	const meta = item.meta === undefined ? "" : `<span class="bf-menu__meta">${escapeHtml(item.meta)}</span>`;
	const body = `${escapeHtml(item.label)}${meta}`;
	if (item.href !== undefined) {
		const download = item.download ? " download" : "";
		return `<a class="${classes}" href="${escapeHtml(item.href)}"${download}${id}${rendered}>${body}</a>`;
	}
	const disabled = item.disabled ? " disabled" : "";
	return `<button type="button" class="${classes}"${id}${disabled}${rendered}>${body}</button>`;
}

/**
 * A disclosure menu: the one door a page asks for a `<details>` list of actions.
 *
 * The markup is the kit's recipe — a `bf-menu` disclosure whose `bf-menu__trigger` summary hides its
 * marker and whose `bf-menu__list` holds `bf-menu__item` rows — so a page names only its anchor
 * modifier and its width. `items: null` is the list a client fills after its first frame (the plan's
 * revision chip). The trigger's `content` is the one trusted slot; its `text` and every item field
 * are escaped.
 */
export function menu(options: MenuOptions): Html {
	const classes = options.className === undefined ? "bf-menu" : `bf-menu ${options.className}`;
	const id = options.id === undefined ? "" : ` id="${escapeHtml(options.id)}"`;
	const open = options.open ? " open" : "";
	const hidden = options.hidden ? " hidden" : "";
	const trigger = options.trigger;
	const variant = trigger.variant === undefined ? "" : ` bf-btn--${trigger.variant}`;
	const triggerClass = trigger.className === undefined ? "" : ` ${trigger.className}`;
	const triggerId = trigger.id === undefined ? "" : ` id="${escapeHtml(trigger.id)}"`;
	const title = trigger.title === undefined ? "" : ` title="${escapeHtml(trigger.title)}"`;
	const label = trigger.label === undefined ? "" : ` aria-label="${escapeHtml(trigger.label)}"`;
	const content = trigger.content ?? raw(escapeHtml(trigger.text ?? ""));
	const listId = options.listId === undefined ? "" : ` id="${escapeHtml(options.listId)}"`;
	const rows = (options.items ?? []).map(menuItem).join("");
	return raw(
		`<details class="${classes}"${id}${open}${hidden}><summary class="bf-btn${variant} bf-menu__trigger${triggerClass}"${triggerId}${title}${label}>${content}</summary><div class="bf-menu__list"${listId}>${rows}</div></details>`,
	);
}

/** Options for {@link outline}: the list a page's sections are read from. */
export interface OutlineOptions {
	/** Visible title, escaped. */
	title: string;
	/** Element id on the title and the anchor `aria-labelledby` names; absent writes neither. */
	titleId?: string;
	/** Element id on the list, for the client that fills it. */
	listId?: string;
	/** A page's own class, code-authored, appended after the kit's. */
	className?: string;
}

/**
 * A document's section outline: the kit's `bf-outline` recipe around the list a page fills.
 *
 * The markup is one shape — a `nav` labelled by its title, the title over a `bf-outline__list` — so
 * a page supplies the list's id and its own class and nothing else. The title is escaped, and the
 * list starts empty: the page's client fills it through the list's id, as the plan review's does.
 */
export function outline(options: OutlineOptions): Html {
	const classes = options.className === undefined ? "bf-outline" : `bf-outline ${options.className}`;
	const titleId = options.titleId === undefined ? "" : ` id="${escapeHtml(options.titleId)}"`;
	const labelled = options.titleId === undefined ? "" : ` aria-labelledby="${escapeHtml(options.titleId)}"`;
	const listId = options.listId === undefined ? "" : ` id="${escapeHtml(options.listId)}"`;
	return raw(
		`<nav class="${classes}"${labelled}><p class="bf-outline__title"${titleId}>${escapeHtml(options.title)}</p><ul class="bf-outline__list"${listId}></ul></nav>`,
	);
}

/** One row of the keyboard sheet: the key or chord, and what it does. */
export interface KeyHint {
	/** The key or chord, one `<kbd>` per entry; a single string is one key, chord, or alias run. */
	keys: string | readonly string[];
	/** What the key does. */
	label: string;
}

/**
 * The `?` keyboard sheet: the dialog of key/label rows both pages share, hidden
 * until the client opens it.
 *
 * The ids are the contract with `keysDialogScript` in `dialog.ts` — `#keys-dialog`
 * for the sheet, `#keys-close` for its own close button — and its trigger is
 * {@link keysButton}.
 */
export function keysSheet(rows: readonly KeyHint[], note?: string): Html {
	const kbd = (key: string): string => `<kbd class="bf-kbd">${escapeHtml(key)}</kbd>`;
	const body = rows
		.map((row) => {
			const keys = typeof row.keys === "string" ? kbd(row.keys) : row.keys.map(kbd).join(" ");
			return raw(`<div><dt>${keys}</dt><dd>${escapeHtml(row.label)}</dd></div>`);
		})
		.join("\n");
	return dialog({
		id: "keys-dialog",
		labelId: "keys-title",
		body: raw(`<div class="bf-dialog__head"><h2 id="keys-title">Keyboard shortcuts</h2><span class="bf-spacer"></span><button type="button" class="bf-btn" id="keys-close" autofocus>Close</button></div>
<dl class="bf-keys">${body}</dl>
${note === undefined ? "" : `<p class="bf-keys__note">${escapeHtml(note)}</p>`}`),
	});
}
