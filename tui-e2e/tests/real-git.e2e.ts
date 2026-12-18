/**
 * The real-git terminal flows, serial in one file: `/review` opens and stops a comparison over the
 * real loopback mount, and the `code_review` tool drives the review page, its comments, its draft
 * refusal, the pending notice and the close.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_FILE, MODIFIED_APP, withCodebase } from "../fixtures/codebase.ts";
import { CASE_TIMEOUT_MS } from "../fixtures/pi.ts";
import type { Workspace } from "../fixtures/workspace.ts";

async function dirtyRepo(workspace: Workspace): Promise<void> {
	await workspace.initGit();
	workspace.write(APP_FILE, MODIFIED_APP);
}

function pageFacts(body: string): { token: string; rev: string } {
	const token = /"token":"([^"]+)"/.exec(body)?.[1];
	const rev = /"rev":"([^"]+)"/.exec(body)?.[1];
	if (token === undefined || rev === undefined) throw new Error("the review page carried no token and rev island");
	return { token, rev };
}

test("/review refuses an unknown word, opens a comparison, reports status and stops", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withCodebase(
		{ caseName: "real-git-review-command", template: "real-git", turns: [], prepare: dirtyRepo },
		async (session, facts) => {
			await session.command("/review nonsense");
			await session.waitText("review: usage: /review");

			await session.command("/review");
			await session.waitText("review: http://127.0.0.1:");
			await session.expectText("/code/review/new?scope=change");

			const page = await fetch(`${facts.origin}/code/review/new?scope=change`);
			assert.equal(page.status, 200);
			const body = await page.text();
			assert.equal(body.includes("bf-diff"), true);

			await session.command("/review status");
			await session.waitText("1 file");
			await session.expectText("0 comments on the page");

			await session.command("/review stop");
			await session.waitText("review: stopped");
		},
	);
});

test("renders open, status, comments and close rows, posts a comment over loopback, and sends it", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withCodebase(
		{
			caseName: "real-git-code-review",
			template: "real-git",
			activateTools: ["code_review"],
			prepare: dirtyRepo,
			turns: [
				{
					prompt: "open the review page",
					steps: [{ toolCall: { name: "code_review", args: { action: "open" } } }],
				},
				{
					prompt: "show review status",
					steps: [{ toolCall: { name: "code_review", args: { action: "status" } } }],
				},
				{
					prompt: "show review status with the draft",
					steps: [{ toolCall: { name: "code_review", args: { action: "status" } } }],
				},
				{
					prompt: "try closing the review",
					steps: [{ toolCall: { name: "code_review", args: { action: "close" } } }],
				},
				{
					prompt: "show review status after the refused close",
					steps: [{ toolCall: { name: "code_review", args: { action: "status" } } }],
				},
				{
					prompt: "show review comments",
					steps: [{ toolCall: { name: "code_review", args: { action: "comments" } } }],
				},
				{
					prompt: "close the review",
					steps: [{ toolCall: { name: "code_review", args: { action: "close" } } }],
				},
			],
		},
		async (session, facts) => {
			await session.prompt("open the review page");
			await session.waitText("code_review open");
			await session.expectText("/code/review/new");

			const page = await fetch(`${facts.origin}/code/review/new?scope=change`);
			assert.equal(page.status, 200);
			const { token, rev } = pageFacts(await page.text());

			await session.prompt("show review status");
			await session.waitText("code_review status");
			await session.expectText("1 file");
			await session.expectText("0 comments on the page");

			const commented = await fetch(`${facts.origin}/code/api/comment`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					token,
					rev,
					comment: { rel: APP_FILE, line: 2, side: "new", body: "rename the export" },
				}),
			});
			assert.equal(commented.status, 200);
			const commentedBody = (await commented.json()) as {
				review?: { comments?: Array<{ body?: string; state?: string }> };
			};
			assert.equal(commentedBody.review?.comments?.length, 1);
			assert.equal(commentedBody.review?.comments?.[0]?.state, "draft");

			await session.prompt("show review status with the draft");
			await session.waitText("1 comment on the page");

			await session.prompt("try closing the review");
			await session.waitText("code_review close");

			const sent = await fetch(`${facts.origin}/code/api/send`, {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ token }),
			});
			assert.equal(sent.status, 200);
			const sentBody = (await sent.json()) as { review?: { sentAt?: number } };
			assert.equal(typeof sentBody.review?.sentAt, "number");

			await session.prompt("show review status after the refused close");
			await session.waitText("code_review status");
			await session.expectText("1 comment on the page");
			await session.expectText("1 sent");
			await session.expectText("[PENDING]");
			await session.expectText("code-review: 1 review comment sent");

			await session.prompt("show review comments");
			await session.waitText("code_review comments");
			await session.expectText(`${APP_FILE}:2 (new)`);
			await session.expectText("rename the export");

			await session.prompt("close the review");
			await session.waitText("code_review close");

			await session.command("/review status");
			await session.waitText("no page is open now");
		},
	);
});
