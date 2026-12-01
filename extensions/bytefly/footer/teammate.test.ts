/**
 * The teammate chip's input: the name the team announced, and the frame that draws it.
 *
 * `team` is loaded before `bytefly` in `package.json`, so its `session_start` announces before this
 * entry installs the bar. That order is the reason the name is kept as an event and resolved by id
 * where the bar reads, rather than dropped at the door; `footer.test.ts` owns the bar itself.
 */

import { describe, expect, test } from "bun:test";
import { TEAMMATE_CHANNEL } from "../../../lib/host/events.ts";
import { withRegisteredFooter } from "../../../test/helpers/fixtures/footer.ts";

/** This footer's transcript id, which is the one `fakeFooterCtx` reports. */
const ME = { id: "sess", name: "billing-core" };

describe("registerFooter teammate name", () => {
	test("draws a name announced before the bar was installed, as a resume does", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			// `team` is loaded before `bytefly`, so its `session_start` announces before this entry's install
			// runs: the bar keeps the event and resolves it by id where it reads, so the chip is on the
			// first frame rather than lost for the session.
			h.pi.events.emit(TEAMMATE_CHANNEL, ME);
			await h.start();
			expect(h.render().join("\n")).toContain("[billing-core]");
		});
	});

	test("draws no chip for another transcript's name", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			h.pi.events.emit(TEAMMATE_CHANNEL, { id: "s-other", name: "ops-helper" });
			await h.start();
			expect(h.render().join("\n")).not.toContain("ops-helper");
		});
	});

	test("asks the host for a frame when a name arrives, so the chip draws now", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			// The first frame is what hands the bar its host; until then there is nothing to ask.
			h.render();
			expect(h.frames()).toBe(0);
			h.pi.events.emit(TEAMMATE_CHANNEL, ME);
			expect(h.frames()).toBe(1);
		});
	});

	test("asks for no frame for another transcript's name", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			await h.start();
			h.render();
			h.pi.events.emit(TEAMMATE_CHANNEL, { id: "s-other", name: "ops-helper" });
			expect(h.frames()).toBe(0);
		});
	});

	test("forgets the name at shutdown, and draws the clear the next session announces", async () => {
		await withRegisteredFooter(undefined, async (h) => {
			h.pi.events.emit(TEAMMATE_CHANNEL, ME);
			await h.start();
			expect(h.render().join("\n")).toContain("[billing-core]");
			await h.stop();
			// The id a shutdown dropped is what lets the next transcript's announcement land at all; its
			// own `session_start` announces a leave as an event with no name.
			h.pi.events.emit(TEAMMATE_CHANNEL, { id: "sess" });
			await h.start();
			expect(h.render().join("\n")).not.toContain("[billing-core]");
		});
	});
});
