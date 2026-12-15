/**
 * The landing's one chat status line: what a landing is doing, in place, for both doors.
 *
 * Pi's `ctx.ui.notify(..., "info")` routes to the last chat status line and updates it in place while
 * calls are consecutive, so one line per phase — and one tick a second for the clock — is the whole
 * surface: no border, no widget, no layout row. Both landing doors print through this one body so the
 * phases, the clock and the final word cannot differ between `/board land` and `card land` (#1805).
 *
 * The clock and the tick are injectable because a suite may not arm a real timer
 * (`test/gates/rules/conventions.ts`), and nothing here reads the mode: the chat line exists in every
 * surface a landing can be typed or called from.
 *
 * A refusal before any phase paints nothing: `finish` only updates a line that `show` already wrote, so
 * a card that cannot be landed costs no status at all. A refusal or throw after a phase updates the
 * same line to `stopped`, and a second `finish` is a no-op — the line ends once, as the landing does.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { defaultInterval } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { LandPhase } from "./land.ts";

/** What a landing's chat line reads: phases and clock, and the final word. */
export interface LandNotice {
	/** The verb reached a phase: write it, restart its clock, and tick the elapsed once a second. */
	show(phase: LandPhase): void;
	/** The landing ended: stop the tick and, if a phase was shown, write the final word once. */
	finish(outcome: "done" | "stopped"): void;
}

/** The clock and the tick, injected because a suite may not arm a real timer. */
export interface LandNoticeDeps {
	/** The clock the elapsed is read from. */
	now?: () => number;
	/** Start the repeating tick; returns a cancel handle. */
	schedule?: (tick: () => void, intervalMs: number) => () => void;
}

/** How often the elapsed advances, in milliseconds: one second, as the line reads. */
const NOTICE_TICK_MS = 1000;

/**
 * One landing's chat status line, from the first phase to the final word.
 *
 * The clock is the phase's own — it restarts as the verb reaches the next one — and it is dropped at
 * zero, so a phase that has just started reads as its name. The text is
 * `board: landing #N — <phase>[ Ns]`, and `board: landing #N — done|stopped` when it ends.
 */
export function landNotice(ctx: Pick<ExtensionContext, "ui">, id: string, deps: LandNoticeDeps = {}): LandNotice {
	const now = deps.now ?? (() => Date.now());
	const schedule = deps.schedule ?? ((tick, intervalMs) => defaultInterval(intervalMs, tick));
	const ref = cardRef(id);
	let phase: LandPhase | undefined;
	let startedAt = 0;
	let cancel: (() => void) | undefined;
	let shown = false;
	let finished = false;
	const say = (text: string): void => {
		ctx.ui.notify(`board: landing ${ref} — ${text}`, "info");
	};
	const paint = (): void => {
		if (phase === undefined) return;
		const seconds = Math.floor((now() - startedAt) / 1000);
		say(seconds > 0 ? `${phase} ${seconds}s` : phase);
	};
	const stop = (): void => {
		cancel?.();
		cancel = undefined;
		phase = undefined;
	};
	return {
		show(next) {
			if (finished) return;
			stop();
			phase = next;
			startedAt = now();
			shown = true;
			paint();
			cancel = schedule(paint, NOTICE_TICK_MS);
		},
		finish(outcome) {
			if (finished) return;
			finished = true;
			stop();
			if (!shown) return;
			shown = false;
			say(outcome);
		},
	};
}
