/**
 * The status paints: a chip's tone, a live state's word, and the words a page puts beside them.
 *
 * The states themselves are `lib/surface/stream/client.ts`'s; this module only decides what one wears.
 */

import type { LiveState } from "../../stream/client.ts";
import type { ClientNode } from "./dom.ts";

/**
 * Paint a status line: its text, the same text as its tooltip, and its tone's class.
 *
 * The status slot is the page's own id, so the caller passes the node; what is shared is
 * the rule that a tone is a `bf-status--*` class and that the text is also the title (a
 * clamped line has no other way to be read).
 */
export function paintStatus(node: ClientNode, text: string, kind?: string): void {
	node.textContent = text || "";
	node.title = text || "";
	node.className = kind ? "bf-status bf-status--" + kind : "bf-status";
}

/**
 * Paint the live line: the tone's class, the state's word, and its tooltip.
 *
 * What a state *says* is the page's voice — `live · 3m`, `connecting…`, `offline` — so the
 * caller passes the word and the tooltip, and only the shape is shared. A page that starts
 * its line hidden shows it here: a painted state is a state the page can stand behind. The
 * tooltip is left alone when the caller has none, since a page may keep a fixed one.
 */
export function paintLive(node: ClientNode, tone: string, label: string, title?: string): void {
	node.className = "bf-live" + (tone ? " bf-tone--" + tone : "");
	node.hidden = false;
	if (title) node.title = title;
	const text = node.querySelector(".bf-live__text");
	if (text) text.textContent = label;
}

/**
 * Paint one stream state on a live chip: the word and tone every served page shares.
 *
 * The four states are the stream client's, so the pages agree on them and disagree only in what
 * they add — the board appends the frame's age, the review its comment count — which is the
 * suffix. The word and the tone are this table's, because a shared word beside a private colour
 * is the same drift one line lower: the board once painted the retry in the tone the other two
 * kept for a dead stream. A page's own words (`stale`, a settled review) are not stream states,
 * so they stay page-side and paint through `paintLive`.
 *
 * Its body is spliced into a page's script by `pageSource`, so it may spell none of
 * `.replace`'s replacement patterns.
 */
export function paintLiveState(node: ClientNode, state: LiveState, suffix?: string, title?: string): void {
	const after = suffix || "";
	if (state === "live") {
		paintLive(node, "success", "live" + after, title);
		return;
	}
	if (state === "reconnecting") {
		paintLive(node, "warn", "reconnecting…" + after, title);
		return;
	}
	if (state === "dead") {
		paintLive(node, "danger", "offline" + after, title);
		return;
	}
	paintLive(node, "accent", "connecting…" + after, title);
}
