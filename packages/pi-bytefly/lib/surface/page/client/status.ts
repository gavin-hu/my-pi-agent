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

/** One page's own word for a state, when the shared table is not what it says. */
export interface LiveWord {
	tone: string;
	label: string;
	title?: string;
}

/** The two ids a page's live badge lives under, and the page's own reading of the state. */
export interface LiveBindOptions {
	/** Element id of the state line. */
	chip: string;
	/** Element id of the reload control. */
	reload: string;
	/** A page's own word for a state, or null to keep the shared table's. */
	words?: (state: LiveState) => LiveWord | null;
	/** A page's trailing fact, appended to the shared word. */
	suffix?: (state: LiveState) => string | undefined;
	/** A page's hover for the state line. */
	title?: (state: LiveState) => string | undefined;
	/** Whether the page is settled, so a dead stream has nothing left to refresh. */
	settled?: () => boolean;
}

/** The handle a page holds on its bound live badge. */
export interface LiveBadge {
	/** Paint a state through the page's words or the shared table, revealing on dead. */
	paint(state: LiveState): void;
	/** Reveal the reload control now, and keep it revealed. */
	stale(): void;
	/** The last state painted. */
	state(): LiveState;
	/** Whether the chip resolved in the document. */
	present(): boolean;
}

/**
 * Bind a page's live badge: painting, the one latched stale reveal, and the single reload click.
 *
 * The four served pages wrote the same three wires around their chips, and each revealed the
 * reload its own way. This body owns all three; the page keeps only its meaning — a word, a
 * suffix, a hover, or a settled flag — and its own triggers for `stale()`. A dead stream
 * reveals the control unless the page says it is settled, and once revealed it stays revealed,
 * because the page it drew does not become true again on its own.
 */
export function liveBind(doc: { getElementById(id: string): ClientNode | null }, options: LiveBindOptions): LiveBadge {
	const chip = doc.getElementById(options.chip);
	const reload = doc.getElementById(options.reload);
	let current: LiveState = "connecting";
	let revealed = false;
	function revealBoundReload(): void {
		if (revealed || !reload) return;
		revealed = true;
		reload.hidden = false;
	}
	if (reload) {
		reload.addEventListener("click", function () {
			(globalThis as unknown as { location: { reload(): void } }).location.reload();
		});
	}
	return {
		paint: function (state: LiveState) {
			current = state;
			const word = options.words ? options.words(state) : null;
			if (word) {
				if (chip) paintLive(chip, word.tone, word.label, word.title);
			} else if (chip) {
				paintLiveState(
					chip,
					state,
					options.suffix ? options.suffix(state) : undefined,
					options.title ? options.title(state) : undefined,
				);
			}
			if (state === "dead" && !(options.settled && options.settled())) revealBoundReload();
		},
		stale: revealBoundReload,
		state: function () {
			return current;
		},
		present: function () {
			return chip !== null;
		},
	};
}
