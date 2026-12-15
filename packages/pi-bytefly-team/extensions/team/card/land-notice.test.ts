/**
 * The landing's one chat status line (#1805).
 *
 * Both land doors print through this helper, so its body owns what a landing says while it runs: the
 * phase the verb reached, the phase's own clock ticking once a second, and the final `done`/`stopped`
 * word. The clock and the tick are injected here so no case arms a real timer, and a refusal before a
 * phase must write nothing at all — a card that cannot be landed costs one line, not a status.
 */

import { describe, expect, test } from "bun:test";
import { landNotice } from "./land-notice.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";

/** The notice's chat surface, its clock, and the tick a case advances by hand. */
function harness() {
	const { ctx, notifications } = fakeCtx();
	let now = 0;
	let tick: (() => void) | undefined;
	let cancelled = false;
	const notice = landNotice(ctx, "856", {
		now: () => now,
		schedule: (fn) => {
			tick = fn;
			return () => {
				cancelled = true;
			};
		},
	});
	return {
		notice,
		notifications,
		cancelled: () => cancelled,
		advance(ms: number) {
			now += ms;
			tick?.();
		},
	};
}

describe("landNotice — the landing's chat status line", () => {
	test("counts the phase's own seconds, and restarts the clock at the next phase", () => {
		const h = harness();
		h.notice.show("merge");
		expect(h.notifications.at(-1)).toBe("board: landing #856 — merge");

		h.advance(9000);
		expect(h.notifications.at(-1)).toBe("board: landing #856 — merge 9s");

		// The clock is the phase's: the verb reached `push` a moment ago, not thirteen seconds ago.
		h.notice.show("push");
		expect(h.notifications.at(-1)).toBe("board: landing #856 — push");
		h.advance(4000);
		expect(h.notifications.at(-1)).toBe("board: landing #856 — push 4s");
	});

	test("ends the line done and stops ticking, and only a second finish is a no-op", () => {
		const h = harness();
		h.notice.show("fetch");
		h.advance(2000);
		h.notice.finish("done");
		expect(h.notifications.at(-1)).toBe("board: landing #856 — done");
		expect(h.cancelled()).toBe(true);
		const after = h.notifications.length;
		// A tick after the finish says nothing, because the phase is gone rather than merely unpainted.
		h.advance(1000);
		h.notice.finish("stopped");
		expect(h.notifications).toHaveLength(after);
	});

	test("ends a refused run stopped after it reached a phase", () => {
		const h = harness();
		h.notice.show("fetch");
		h.notice.show("arena");
		h.notice.finish("stopped");
		expect(h.notifications).toEqual([
			"board: landing #856 — fetch",
			"board: landing #856 — arena",
			"board: landing #856 — stopped",
		]);
	});

	test("writes nothing at all when the landing refused before any phase", () => {
		const h = harness();
		h.notice.finish("stopped");
		expect(h.notifications).toEqual([]);
		expect(h.cancelled()).toBe(false);
	});
});
