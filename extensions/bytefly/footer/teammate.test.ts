/**
 * The teammate chip's input: the name the bar reads off this session's row.
 *
 * The bar does not keep a name it was told — it reads the row that is this session's own, by the
 * transcript's id and else by this pane — so a reset, a door's write and a row that goes quiet are
 * one mechanism: the next read. `segments.test.ts` owns the bar itself and
 * `lib/record/session/roster.test.ts` the row rule; these cases are the seam between them, with the reader
 * injected so a case states the row rather than building a bus.
 */

import { describe, expect, test } from "bun:test";
import { TEAMMATE_CHANNEL } from "../../../lib/host/events.ts";
import { settleRead, withRegisteredFooter } from "../../../test/helpers/fixtures/footer.ts";

/** The word one session's row carries, as a case moves it: the reader the bar asks. */
function reader(initial: string | null) {
	let name = initial;
	return {
		readName: async () => name,
		say(next: string | null): void {
			name = next;
		},
	};
}

describe("registerFooter teammate name", () => {
	test("draws the name its row carries, on the first frame", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ team billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("a reset keeps the chip, because the next start reads the row again", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ team billing-core");
				// `/new` and `/reload`: the bar goes and a new transcript installs. Nothing is announced —
				// the id a reset changes is not the id the name lives under.
				await h.stop();
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ team billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("a door's invalidation reads again, drawing a join and clearing a leave", async () => {
		const row = reader(null);
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).not.toContain("billing-core");
				row.say("billing-core");
				h.pi.events.emit(TEAMMATE_CHANNEL, undefined);
				await settleRead();
				expect(h.render().join("\n")).toContain("⋈ team billing-core");
				row.say(null);
				h.pi.events.emit(TEAMMATE_CHANNEL, undefined);
				await settleRead();
				expect(h.render().join("\n")).not.toContain("billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("the tick reads again, so a row that goes quiet stops naming a teammate", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ team billing-core");
				row.say(null);
				await h.tick();
				expect(h.render().join("\n")).not.toContain("billing-core");
			},
			{ readName: row.readName },
		);
	});

	test("asks the host for a frame only when the word changed", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				h.render();
				expect(h.frames()).toBe(0);
				// The same word is not a repaint: the bar redraws for a change, not for a message.
				h.pi.events.emit(TEAMMATE_CHANNEL, undefined);
				await settleRead();
				expect(h.frames()).toBe(0);
				row.say("ops-helper");
				await h.tick();
				expect(h.frames()).toBe(1);
			},
			{ readName: row.readName },
		);
	});

	test("keeps no name across a shutdown, so a new transcript reads its own", async () => {
		const row = reader("billing-core");
		await withRegisteredFooter(
			undefined,
			async (h) => {
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ team billing-core");
				await h.stop();
				// The row moved on between the transcripts: the next start draws what the row says now,
				// not the word the previous one left behind.
				row.say("ops-helper");
				await h.start();
				expect(h.render().join("\n")).toContain("⋈ team ops-helper");
				expect(h.render().join("\n")).not.toContain("billing-core");
			},
			{ readName: row.readName },
		);
	});
});
