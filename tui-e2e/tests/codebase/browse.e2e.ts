/**
 * The codebase summary door in the terminal: `/browse` starts, reports, reopens and stops the
 * tree page with its URL recorded instead of a tab launched, and `/review` refuses an unknown
 * word, opens a comparison through the mount responder, reports status and stops.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { openTuiCodebase, type TuiCodebaseFixture } from "../../fixtures/codebase.ts";

describe("the terminal browse and review commands", () => {
	let fixture: TuiCodebaseFixture;

	beforeEach(async () => {
		fixture = await openTuiCodebase();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("browse reports not running, opens with a recorded URL, reports already running, reports status and stops", async () => {
		const { codebase, opened, mounts } = fixture;

		const before = await codebase.browse("status");
		expect(before.notices.at(-1)?.message).toContain("browse: not running");

		const openedPage = await codebase.browse();
		expect(openedPage.notices.at(-1)?.message).toContain(`${fixture.repo} at`);
		expect(openedPage.notices.at(-1)?.message).toContain("/code/browse");
		expect(opened.at(-1)).toContain("/code/browse");
		expect(mounts.calls).toHaveLength(1);

		const again = await codebase.browse();
		expect(again.notices.at(-1)?.message).toContain("(already running)");
		expect(opened).toHaveLength(2);
		expect(mounts.calls).toHaveLength(1);

		const status = await codebase.browse("status");
		expect(status.notices.at(-1)?.message).toContain(fixture.repo);
		expect(status.notices.at(-1)?.message).toContain("/code/browse");

		const stopped = await codebase.browse("stop");
		expect(stopped.notices.at(-1)?.message).toContain("browse: stopped");
		expect(mounts.latest().released()).toBe(1);
	});

	test("review refuses an unknown word, opens a comparison through the mount, reports status and stops", async () => {
		const { codebase, opened, mounts } = fixture;

		const refused = await codebase.review("nonsense");
		expect(refused.notices.at(-1)?.kind).toBe("error");
		expect(refused.notices.at(-1)?.message).toContain("review: usage: /review");

		const opening = await codebase.review();
		const messages = opening.notices.map((notice) => notice.message);
		expect(messages.some((message) => message.includes("review: repo vs"))).toBe(true);
		expect(messages.some((message) => message.includes("1 file"))).toBe(true);
		expect(opened.at(-1)).toContain("/code/review/new?scope=change");
		expect(mounts.calls).toHaveLength(1);

		const status = await codebase.review("status");
		expect(status.notices.at(-1)?.message).toContain("1 file");
		expect(status.notices.at(-1)?.message).toContain("0 comments on the page");

		const stopped = await codebase.review("stop");
		expect(stopped.notices.at(-1)?.message).toContain("review: stopped");
		expect(mounts.latest().released()).toBe(1);
	});
});
