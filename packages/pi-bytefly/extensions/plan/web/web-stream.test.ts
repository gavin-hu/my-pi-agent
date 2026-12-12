/**
 * The review's event stream and the plan poll behind it: what an open page is told
 * when a comment or a rewritten plan lands, and what it is not told.
 */

import { describe, expect, test } from "bun:test";
import { settle, SILENT_MS } from "../../../../../test/helpers/process.ts";
import {
	eventsUrl,
	manualTick,
	nextFrame,
	pagePost,
	PATH,
	reviewSuite,
	servedRev,
} from "../../../../../test/helpers/fixtures/plan-web.ts";
import { postedNote } from "../../../../../test/helpers/fixtures/plan-web.ts";
const { startWithStore } = reviewSuite();

/** The plan these cases start from: a section a note can be filed under. */
const PLAN = "# Plan\n\n## Steps\n- [ ] one\n- [ ] two\n";

describe("review stream", () => {
	test("tells an open page when a comment arrives, and how many the plan now carries", async () => {
		const { session } = await startWithStore({}, {}, PLAN);

		// The owner's page is open on the loopback stream when the comment lands.
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		await pagePost(session, "/api/feedback", { notes: [postedNote("steps", "hello")] });

		// The count is the frame's news: a tab that already lists this many has nothing to fetch,
		// and one whose island is older re-reads. One comment on a plan that had none. Every frame
		// also carries the round it belongs to, which this review has not asked again yet.
		expect(JSON.parse(await frame)).toEqual({ kind: "comment", count: 1, round: 0 });
	});
});

describe("plan poll", () => {
	test("reaches an open page when the plan is rewritten on disk", async () => {
		const manual = manualTick();
		const { session, content, rewrite } = await startWithStore({ tick: manual.tick }, {}, PLAN);
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		rewrite(content().replace("- [ ] two", "- [ ] two\n- [ ] three"));
		manual.fire();

		// The frame names the revision that replaced what the page renders, so the page can tell
		// news from its own island rather than fetching to find out.
		const parsed = JSON.parse(await frame) as { kind?: string; rev?: string };
		expect(parsed.kind).toBe("plan");
		expect(parsed.rev).toBe(await servedRev(session.url));
	});

	test("says nothing when the file changed only in its stored comments", async () => {
		const manual = manualTick();
		const { session, store } = await startWithStore({ tick: manual.tick }, {}, PLAN);
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		// Another writer's save is a comment, not an edit to the plan text.
		await store.saveFeedback("/repo", PATH, [postedNote("steps", "a note")]);
		manual.fire();

		expect(await Promise.race([frame, settle(SILENT_MS).then(() => "silent")])).toBe("silent");
	});

	test("treats a deleted plan as no news rather than a failure", async () => {
		const manual = manualTick();
		const { session, remove } = await startWithStore({ tick: manual.tick });
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		remove();
		manual.fire();

		expect(await Promise.race([frame, settle(SILENT_MS).then(() => "silent")])).toBe("silent");
	});

	test("stops polling when the review closes", async () => {
		const manual = manualTick();
		const { session } = await startWithStore({ tick: manual.tick });
		expect(manual.armed()).toBe(true);

		await session.close();

		expect(manual.stopped()).toBe(true);
	});
});
