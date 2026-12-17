/**
 * The read-only plan view's island, page, token and session, plus the note wire claims that sat
 * in browser suites, carried from the retired `web-view.test.ts`, `web-comments.test.ts` and
 * `web-note-record.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { settle, waitFor, WINDOW_MS } from "../../../../../test/helpers/process.ts";
import { testMountSource } from "../../../../../test/helpers/serve.ts";
import {
	eventsUrl,
	islandOf,
	pagePost,
	postedNote,
	reviewPage,
	reviewSuite,
	router,
} from "../../../../../test/helpers/fixtures/plan-web.ts";
import { LEDGER_SCHEMA, renderLedger } from "../ledger.ts";
import type { ReviewCaller } from "../types.ts";
import { reviewPageData, type ReviewPageData } from "./web-payload.ts";
import { handleReviewRequest, REVIEW_ROUTES } from "./web-router.ts";

const { start, startWithStore } = reviewSuite();

/** The caller a view's page is served for. */
const VIEWER: ReviewCaller = { role: "viewer" };

/** The island a reader's page is built from: the fixture's plan, read by a viewer. */
const VIEWER_PAGE: Partial<ReviewPageData> = { role: "viewer", canApprove: false };

/** Every control, dialog, and region a page that writes carries, and a view must not. */
const WRITE_MARKUP = ['id="approve"', 'id="save"', 'id="cancel"', 'class="bf-app__bar', 'id="approve-dialog"'];

describe("a viewer's island", () => {
	test("names the viewer, and gives it no decision", () => {
		const content = `# Plan\n\nBody\n\n${renderLedger({
			schema: LEDGER_SCHEMA,
			revision: 1,
			sections: {},
			deviations: [],
			notes: [{ at: "2026-12-09T10:00:00.000Z", section: "context", text: "why" }],
		})}`;
		const data = reviewPageData({
			base: "",
			path: "~/.pi/agent/plans/probe/plan.md",
			content,
			caller: VIEWER,
			token: "tok",
			// The page it *could* have had, said out loud: a view is not an approval flow, and
			// the flag the server passes cannot change that.
			canApprove: true,
		});

		expect(data.role).toBe("viewer");
		expect(data.canApprove).toBe(false);
		// Reading a plan includes the notes already in it: they are the file's own record.
		expect(data.notes.map((placed) => placed.note.text)).toEqual(["why"]);
	});
});

describe("a viewer's page", () => {
	test("draws no control that writes, and no dialog that would", () => {
		const html = reviewPage(VIEWER_PAGE);
		for (const markup of WRITE_MARKUP) expect(html).not.toContain(markup);
		// The absence is complete rather than an empty bar with a rule under it: the bar's own
		// class is what a review renders, and the stylesheet's copy of the name is not markup.
		expect(html).not.toContain('<div class="bf-app__bar');
	});

	test("names the page a view, and says what it is", () => {
		const html = reviewPage(VIEWER_PAGE);
		// One product word for both roles: a view is the same page read-only, and the role is what the
		// block under the rail and the row's left half say (#1738).
		expect(html).toContain("<title>plan · ");
		expect(html).not.toContain("plan view");
		expect(html).toContain("<strong>View only</strong>");
		// The facts a reader is owed stay: what a machine can prove, how long the review is, and the
		// notes. The step meter that read `0/5 ticked` is gone — it could not move before approval.
		expect(html).toContain('id="fact-proof"');
		expect(html).toContain('id="fact-size"');
		expect(html).toContain('id="comment-total"');
	});
});

describe("a viewer's token", () => {
	test("is refused on every route that writes, and answered on the page", async () => {
		const { ctx } = router({ caller: (token) => (token === "tok" ? VIEWER : undefined) });
		expect(REVIEW_ROUTES.length).toBeGreaterThan(0);
		for (const route of REVIEW_ROUTES) {
			// The role in the table is the whole guard: every route names the owner, so this
			// caller is refused by each one.
			const refused = await handleReviewRequest(
				ctx,
				"POST",
				`${route.path}?token=tok`,
				{ host: "127.0.0.1:1234", "content-type": "application/json" },
				"{}",
			);
			expect({ path: route.path, status: refused.status }).toEqual({ path: route.path, status: 403 });
		}
		expect((await handleReviewRequest(ctx, "GET", "/?token=tok", { host: "127.0.0.1:1234" })).status).toBe(200);
	});
});

describe("a view session", () => {
	test("serves the page a viewer's island", async () => {
		const { session } = await startWithStore({}, { mode: "view" });
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.role).toBe("viewer");
		expect(data.canApprove).toBe(false);
	});

	test("ends itself when its only page goes away, releasing the port", async () => {
		let armed: (() => void) | undefined;
		const schedule: ArmTimer = (_ms, fn) => {
			armed = fn;
			return () => {
				if (armed === fn) armed = undefined;
			};
		};
		const { session } = await startWithStore({ schedule }, { mode: "view" });

		// The reader's tab loads the page and its stream, then closes.
		const reader = new AbortController();
		const stream = await fetch(eventsUrl(session), { signal: reader.signal });
		expect(stream.status).toBe(200);
		await stream.body?.getReader().read();
		reader.abort();

		// A view has no decision to settle, so its closed page is the session's end — and the
		// grace a reload needs still runs first.
		await waitFor(() => armed !== undefined);
		const outcome = await Promise.race([session.done.then(() => "settled"), settle(WINDOW_MS).then(() => "pending")]);
		expect(outcome).toBe("pending");
		armed?.();
		expect((await session.done).status).toBe("cancelled");
		// Nothing awaits `done` in a view, so the release has to happen here: a session that
		// only settled would hold its prefix and its socket for the session's whole life.
		expect(
			await fetch(session.url).then(
				() => false,
				() => true,
			),
		).toBe(true);
	});

	test("ends when the browser never comes up, so the port is not held all session", async () => {
		// Nothing awaits a view's `done`, so without the mount's own grace a page that never
		// attached holds its prefix and its plan poll for the rest of the session.
		let armed: (() => void) | undefined;
		const timer: ArmTimer = (_ms, fn) => {
			armed = fn;
			return () => {
				if (armed === fn) armed = undefined;
			};
		};
		const { session } = await startWithStore({ mountTimer: timer, mount: testMountSource() }, { mode: "view" });

		// No page, and no stream: the mount's first grace is what the session waits on.
		expect(armed).toBeDefined();
		armed?.();
		expect((await session.done).status).toBe("cancelled");
		expect(
			await fetch(session.url).then(
				() => false,
				() => true,
			),
		).toBe(true);
	});

	test("is closed by closeAll at session shutdown", async () => {
		const { review, session } = await startWithStore({}, { mode: "view" });
		await review.closeAll();
		expect((await session.done).status).toBe("cancelled");
	});
});

describe("the note wire", () => {
	test("posts the record a save stores, with the section and the quote", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const posted = postedNote("context", "say which flag", { quote: "Ship behind a flag." });
		const response = await pagePost(session, "/api/feedback", { notes: [posted] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([posted]);
		// The plan carries the record, and the body carries no comment.
		expect(result.plan.content).toContain("say which flag");
		expect(result.plan.content).not.toContain("[!REVIEW]");
	});

	test("posts the intent and scope a reader chose, and the outcome a revision left", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const posted = postedNote("context", "cut it to a sentence", {
			intent: "refine",
			scope: "plan",
			outcome: { state: "declined", rev: "rev-3", reason: "would drop the fallback path" },
		});
		const response = await pagePost(session, "/api/feedback", { notes: [posted] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([posted]);
	});

	test("saves the list it holds, so the plan's notes are that list and no other", async () => {
		// One save, one list: the store replaces what the plan carries with what the page posted, which
		// is what makes a delete a delete. The replacement itself is `plan-note.test.ts`'s case; here it
		// is the wire — a note the page names and one it does not are both decided by the same list.
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const kept = postedNote("context", "keep this");
		const response = await pagePost(session, "/api/feedback", { notes: [kept] });
		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes).toEqual([kept]);
		expect(result.plan.content).toContain("keep this");
	});

	test("settles a note, and the settlement is what a save stores", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const settled = postedNote("context", "answered", { resolved: true });
		await pagePost(session, "/api/feedback", { notes: [settled] });
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status !== "saved") return;
		expect(result.notes[0]?.resolved).toBe(true);
		expect(result.plan.content).toContain('"resolved": true');
	});
});
