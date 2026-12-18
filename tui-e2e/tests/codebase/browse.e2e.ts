/**
 * The codebase summary door in the terminal: `/browse` starts, reports, reopens and stops the
 * tree page with its URL recorded instead of a tab launched, and the real loopback mount serves it.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { withCodebase } from "../../fixtures/codebase.ts";
import { CASE_TIMEOUT_MS } from "../../fixtures/pi.ts";

test("browse reports not running, opens, reports already running, serves the tree, reports status and stops", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withCodebase({ caseName: "codebase-browse", template: "codebase", turns: [] }, async (session, facts) => {
		await session.command("/browse status");
		await session.waitText("browse: not running");

		await session.command("/browse");
		await session.waitText(`${facts.repo} at`);
		await session.expectText("/code/browse");
		await session.expectText(`${facts.origin}/code/browse`);

		const page = await fetch(`${facts.origin}/code/browse`);
		assert.equal(page.status, 200);
		const body = await page.text();
		assert.equal(body.includes("<title>browse · repo</title>"), true);
		const file = await fetch(`${facts.origin}/code/view/src/app.ts`);
		assert.equal(file.status, 200);
		const fileBody = await file.text();
		assert.equal(fileBody.includes("<title>browse · src/app.ts</title>"), true);

		await session.command("/browse");
		await session.waitText("(already running)");

		await session.command("/browse status");
		await session.waitText(facts.repo);
		await session.expectText("/code/browse");

		await session.command("/browse stop");
		await session.waitText("browse: stopped");
	});
});
