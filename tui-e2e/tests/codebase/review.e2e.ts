/**
 * The `code_review` tool and the review page's routes in the terminal: rendered call lines and
 * result rows for open/status/comments/close, a comment sent through the captured page handler
 * appearing in the comments block and the pending notice, and a close refused while a draft is
 * on the page.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { APP_FILE, openTuiCodebase, type TuiCodebaseFixture } from "../../fixtures/codebase.ts";
import type { ToolExchange } from "../../harness/host.ts";

interface ReviewDetailsView {
	open?: boolean;
	url?: string;
	list?: Array<{ rel: string; line: number; body: string }>;
}

function detailsOf(exchange: ToolExchange): ReviewDetailsView {
	return exchange.result.details as ReviewDetailsView;
}

interface StartMessage {
	message?: { content?: string };
}

function pageFacts(body: unknown): { token: string; rev: string } {
	const html = typeof body === "string" ? body : "";
	const token = /"token":"([^"]+)"/.exec(html)?.[1];
	const rev = /"rev":"([^"]+)"/.exec(html)?.[1];
	if (token === undefined || rev === undefined) throw new Error("the review page carried no token and rev island");
	return { token, rev };
}

function jsonBody(body: unknown): unknown {
	return JSON.parse(typeof body === "string" ? body : "");
}

describe("the terminal code review", () => {
	let fixture: TuiCodebaseFixture;

	beforeEach(async () => {
		fixture = await openTuiCodebase();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("renders open, status, comments and close rows, and posts a comment through the captured page", async () => {
		const { codebase, host, mounts } = fixture;

		const opened = await codebase.callReview({ action: "open" });
		expect(detailsOf(opened).open).toBe(true);
		expect(detailsOf(opened).url).toContain("/code/review/new");
		expect(opened.text).toContain("Review page:");
		expect(codebase.text()).toContain("code_review open");
		expect(codebase.text()).toContain("/code/review/new");

		const page = await codebase.requestPage({ url: "/review/new?scope=change" });
		expect(page.status).toBe(200);
		const { token, rev } = pageFacts(page.body);

		const status = await codebase.callReview({ action: "status" });
		expect(status.text).toContain("1 file");
		expect(codebase.text()).toContain("code_review status");
		expect(codebase.text()).toContain("1 file");

		const commented = await codebase.requestPage({
			url: "/api/comment",
			body: {
				token,
				rev,
				comment: {
					rel: APP_FILE,
					line: 2,
					side: "new",
					body: "rename the export",
				},
			},
		});
		expect(commented.status).toBe(200);

		const refusedClose = await codebase.callReview({ action: "close" });
		expect(refusedClose.result.isError).toBe(true);
		expect(refusedClose.text).toContain("1 comment is still a draft");
		expect(codebase.text()).toContain("code_review close");
		expect(codebase.text()).toContain("still a draft");

		const sent = await codebase.requestPage({ url: "/api/send", body: { token } });
		expect(sent.status).toBe(200);
		expect(jsonBody(sent.body)).toMatchObject({ review: { sentAt: expect.any(Number) } });

		const comments = await codebase.callReview({ action: "comments" });
		expect(comments.text).toContain("Review comments sent (1)");
		expect(comments.text).toContain(`${APP_FILE}:2 (new)`);
		expect(comments.text).toContain("rename the export");
		expect(detailsOf(comments).list).toHaveLength(1);
		expect(codebase.text()).toContain("code_review comments");
		expect(codebase.text()).toContain(`${APP_FILE}:2 (new)`);
		expect(codebase.text()).toContain("rename the export");

		const startResults = await host.emit("before_agent_start", {});
		const notice = startResults.find(
			(entry): entry is StartMessage =>
				typeof entry === "object" && entry !== null && "message" in entry && entry.message !== undefined,
		);
		expect(notice?.message?.content).toContain("[PENDING]");
		expect(notice?.message?.content).toContain("code-review: 1 review comment sent");

		const closed = await codebase.callReview({ action: "close" });
		expect(closed.result.isError).toBeUndefined();
		expect(closed.text).toBe("Review closed.");
		expect(detailsOf(closed).open).toBe(false);
		expect(codebase.text()).toContain("code_review close");
		expect(mounts.latest().released()).toBe(1);
	});
});
