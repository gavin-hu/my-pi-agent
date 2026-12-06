/**
 * The review's event stream and the plan poll behind it: what an open page is told
 * when a comment or a rewritten plan lands, and what it is not told.
 */

import { describe, expect, test } from "bun:test";
import { settle, SILENT_MS } from "../../../test/helpers/process.ts";
import {
	eventsUrl,
	manualTick,
	nextFrame,
	pagePost,
	PATH,
	reviewSuite,
} from "../../../test/helpers/fixtures/plan-web.ts";
const { startWithStore } = reviewSuite();

describe("review stream", () => {
	test("tells an open page when a comment arrives", async () => {
		const { session } = await startWithStore();

		// The owner's page is open on the loopback stream when the comment lands.
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		await pagePost(session, "/api/feedback", { annotations: [{ anchor: 1, comment: "hello" }] });

		expect(await frame).toBe("comment");
	});
});

describe("plan poll", () => {
	test("reaches an open page when the plan is rewritten on disk", async () => {
		const manual = manualTick();
		const { session, content, rewrite } = await startWithStore({ tick: manual.tick });
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		rewrite(`${content()}\n- [ ] three\n`);
		manual.fire();

		expect(await frame).toBe("plan");
	});

	test("says nothing when the file changed only in its stored comments", async () => {
		const manual = manualTick();
		const { session, store } = await startWithStore({ tick: manual.tick });
		const stream = await fetch(eventsUrl(session));
		const frame = nextFrame(stream.body);

		// Another writer's save is a comment, not an edit to the plan text.
		await store.saveFeedback("/repo", PATH, [{ anchor: 1, comment: "a note", author: "alice" }]);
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
