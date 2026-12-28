/**
 * The board page's keyboard: one table, and the two halves that read it.
 *
 * The sheet the user opens with `?` is server-rendered from {@link BOARD_KEYS}, and
 * the bindings that make those keys work are {@link BOARD_KEYS_JS}, so the key a row
 * advertises and the key the client listens for sit in one file — the drift this
 * module exists to prevent, since no type checker sees the bundle.
 *
 * The vocabulary is the TUI's where it means the same thing (`j`/`k`, `?`, `Esc`);
 * `/` and `t` are this page's own. There is no key that changes a card: the page reads.
 */

import { browserSource } from "./browser-source.ts";
import type { KeyHint } from "@gavin-hu/pi-bytefly/lib/surface/page/controls.ts";
import { escapeHtml } from "@gavin-hu/pi-bytefly/lib/base/escape.ts";
import { raw, type Html } from "@gavin-hu/pi-bytefly/lib/base/html.ts";
import { dialog } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";

/** One group of bindings: the surface its keys act on, the head it wears, and the rows under it. */
export interface KeyGroup {
	id: string;
	label: string;
	rows: readonly KeyHint[];
}

/**
 * The bindings, grouped by where they act.
 *
 * The page had one flat list, which read as one scope; it has three — the works, the mails, and the keys
 * that work anywhere — and a reader scanning for a key needs to know where it acts before what it does.
 * The order inside a group is the order a reader moves: walk, cross, open, then the door out.
 *
 * `/` sits in the last group because it is the page's one filter and both surfaces wear it: the works'
 * lanes and the desk's card column narrow from the same query (#1716).
 */
export const BOARD_KEY_GROUPS: readonly KeyGroup[] = [
	{
		id: "works",
		label: "works",
		rows: [
			{ keys: ["j", "k"], label: "Walk the focused lane, or the record's rows" },
			{ keys: "Enter", label: "Open the focused card, or pick a match" },
		],
	},
	{
		id: "mails",
		label: "mails",
		rows: [
			{ keys: ["h", "l"], label: "Move between the cards, the mails and the message" },
			{ keys: ["j", "k"], label: "Walk the focused column, or the message's chain" },
			{ keys: "Enter", label: "Open the focused card or mail" },
		],
	},
	{
		id: "any",
		label: "anywhere",
		rows: [
			{ keys: ["/", "Ctrl/Cmd+K"], label: "Filter the cards by title, note, owner, or #id" },
			{ keys: "w", label: "Who is here: the roster sheet" },
			{ keys: "t", label: "Next tab: Works, Mails" },
			{ keys: "Esc", label: "Close the sheet or record, leave a message, clear the filter" },
			{ keys: "?", label: "This sheet" },
		],
	},
];

/** Every binding, flat and in the groups' order: one list for a caller that does not group. */
export const BOARD_KEYS: readonly KeyHint[] = BOARD_KEY_GROUPS.flatMap((group) => group.rows);

/**
 * The one-line key hints the page's footer carries, one per view.
 *
 * The footer is the page's one permanent line and `?` is where the whole table lives, so this is the
 * short form a reader meets without opening anything. It sits beside {@link BOARD_KEY_GROUPS} so the
 * keys a hint names and the bindings that implement them are edited in one place; the page suite
 * holds every key named here to a row in that table.
 */
export const BOARD_KEY_HINTS: Record<"works" | "mails", string> = {
	works: "j/k walk · Enter open · / filter · t next tab · ? keys",
	mails: "h/l panes · j/k walk · Enter open · / filter · ? keys",
};

/**
 * The sheet `?` opens: the page's keys, grouped by the surface they act on.
 *
 * The kit's `keysSheet` draws one flat list, and this page's three scopes are the fact a reader scans
 * for first. The markup is the kit's own — `<dialog>`, `bf-keys`, `bf-kbd`, the ids
 * `keysDialogScript` looks for — with a page-owned group head above each `<dl>`, so the sheet still
 * opens and closes through the one dialog script and a page that does not group keeps the atom.
 */
export function boardKeysSheet(note: string): Html {
	const kbd = (key: string): string => `<kbd class="bf-kbd">${escapeHtml(key)}</kbd>`;
	const groups = BOARD_KEY_GROUPS.map((group) => {
		const rows = group.rows
			.map((row) => {
				const keys =
					typeof row.keys === "string"
						? kbd(row.keys)
						: row.keys.map(kbd).join(` <span class="board-keys__or">/</span> `);
				return `<div><dt>${keys}</dt><dd>${escapeHtml(row.label)}</dd></div>`;
			})
			.join("\n");
		return `<h3 class="board-keys__group">${escapeHtml(group.label)}</h3>\n<dl class="bf-keys">${rows}</dl>`;
	}).join("\n");
	return dialog({
		id: "keys-dialog",
		labelId: "keys-title",
		body: raw(`<div class="bf-dialog__head"><h2 id="keys-title">Keyboard shortcuts</h2><span class="bf-spacer"></span><button type="button" class="bf-btn" id="keys-close" autofocus>Close</button></div>
${groups}
<p class="bf-keys__note">${escapeHtml(note)}</p>`),
	});
}

/**
 * The bindings, as the client sees them.
 *
 * Every branch reads `board.` state and calls `board.` handlers that `render.ts`,
 * `team.ts`, and `live.ts` already published, so this module decides only *which
 * key* does what. A field with focus keeps its keys: `n` inside the note input types
 * an `n`.
 */
export const BOARD_KEYS_JS = browserSource("keys.js");
