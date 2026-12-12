/**
 * The `/watchers` screen's one verb: what a watcher row offers, what it asks, and what it says when
 * it will not touch the row at all.
 *
 * The same sentence `/jobs` uses, over a different row: `x` ends the focused watcher — stop it while
 * it runs, drop it once it stopped — so the two screens cannot drift into the `d`/`x` swap this card
 * set out to remove. The table is [`lib/surface/tui/verbs.ts`](../../../../packages/pi-bytefly/lib/surface/tui/verbs.ts)'s, so the hint
 * the footer prints and the press the handler runs are one decision.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Verb } from "@gavin-hu/pi-bytefly/lib/surface/tui/verbs.ts";
import { shortLabel } from "../format.ts";
import type { WatchRecord } from "../types.ts";

/** What the screen's verb may reach: the one door that ends a watcher. */
export interface WatchContext {
	/** End the row: stop it while it runs, drop it once it stopped. */
	drop(watch: WatchRecord): Promise<string>;
}

/**
 * `x`: end the watcher under the cursor.
 *
 * Hinted as `stop` while it runs and `drop` once it stopped, because the two are different promises
 * and the prompt says which one is being made.
 */
const drop: Verb<WatchRecord, WatchContext> = {
	key: "x",
	hint(watch) {
		if (watch === undefined) return undefined;
		return watch.status === "running" ? "stop" : "drop";
	},
	press(watch, ctx) {
		if (watch === undefined) return { kind: "none" };
		const prompt =
			watch.status === "running"
				? `Stop ${watch.id} (${sanitizeLine(shortLabel(watch))})? y/N`
				: `Drop ${watch.id}? Its matches go with it. y/N`;
		return { kind: "ask", prompt, run: () => ctx.drop(watch) };
	},
};

/** The screen's verbs, in the order the footer shows them. */
export const WATCH_VERBS: readonly Verb<WatchRecord, WatchContext>[] = [drop];
