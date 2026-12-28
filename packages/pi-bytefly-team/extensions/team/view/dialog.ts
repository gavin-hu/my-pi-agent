/**
 * The card dialog: one card, whole, as a read view.
 *
 * Filling it, opening it, and forgetting which card is open is the whole of it. `render.ts`
 * paints the board and hands each frame to {@link syncDialog}, which keeps an open record
 * current and closes it when its card has left the board. The page cannot change a card, so
 * this module has no request, no confirmation, no banner and no footer actions — the dialogs
 * it used to fill are gone from the document, and the only way a card changes is a tool.
 *
 * A note is the one field that is not a `textContent` write: its prose is Markdown, read by
 * the kit's one walk (`lib/surface/page/markdown-view.ts`), which draws the note's lines as
 * paragraphs and a fence in it as a fence, and whose inline half appends text nodes and the four
 * atoms and never parses markup. That renderer is spliced into this fragment
 * rather than the bundle's top level — it is only ever read here, and inside this closure it
 * resolves `el` to `board.el` instead of making the page's builder a `window` global.
 * Everything else here is set as text, like the rest of the page.
 *
 * The body is the order a reader acts on a card, not the order the schema stores it in: what
 * it promises, where to start, what it is tied to, what has happened, and what was said. The
 * head carries the facts the card face leads with — the id, the title, who holds it, how
 * urgent it is, and the lane it is in with the age that says how long.
 *
 * The one thing it must not do is leave a stale panel behind: a dialog the kit closed —
 * `Esc`, a backdrop click, its own close button — forgets `openId`, so the next frame
 * stops filling something nobody can see.
 */

/**
 * The dialog source: the rules that arrive as bodies are filled into the template once, inside the
 * dialog's own closure. `renderInline` and `shape` come from the page module's kit imports;
 * `renderProse`, `notePolicy`, `shortenAgainst` and `ranClause` are spliced here because they are only
 * read by this drawing.
 */

import { browserSource } from "./browser-source.ts";
import { SHORTEN_PATH_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MARKDOWN_VIEW_JS, NOTE_POLICY_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { RAN_CLAUSE_JS } from "../roster/round-text.ts";

function fill(source: string, token: string, value: string): string {
	return source.replace(token, () => value);
}

export function dialogJs(): string {
	return [
		["__SHORTEN_PATH__", SHORTEN_PATH_JS],
		["__RAN_CLAUSE__", RAN_CLAUSE_JS],
		["__INLINE_MARKDOWN__", ""],
		["__MARKDOWN_SHAPE__", ""],
		["__MARKDOWN_VIEW__", MARKDOWN_VIEW_JS],
		["__NOTE_POLICY__", NOTE_POLICY_JS],
	].reduce((source, [token, value]) => fill(source, token ?? "", value ?? ""), dialogTemplate);
}

const dialogTemplate = browserSource("dialog.js");
