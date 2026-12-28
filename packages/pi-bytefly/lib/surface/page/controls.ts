/**
 * Pure HTML controls shared by the Bytefly browser pages: the disclosure menu, the document
 * outline and the keyboard sheet.
 *
 * Each helper returns a string with every dynamic *value* escaped through
 * `lib/escape.ts`. Fields documented as trusted (a menu trigger's content) are code-authored
 * markup, never model or file text.
 */

import { escapeHtml } from "../../base/escape.ts";
import { type Html, raw } from "../../base/html.ts";
import type { ButtonVariant } from "./atoms.ts";
import { dialog } from "./dialog.ts";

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
