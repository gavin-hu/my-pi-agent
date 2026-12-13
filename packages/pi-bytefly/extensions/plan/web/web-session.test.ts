/**
 * The loopback review session: the page it serves from the plan, the baselines it
 * marks, the terminal responses it resolves, and the grace a dropped tab gets.
 */

import { describe, expect, test } from "bun:test";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { settle, waitFor, WINDOW_MS } from "../../../../../test/helpers/process.ts";
import {
	approveUrl,
	cancelUrl,
	eventsUrl,
	feedbackUrl,
	islandOf,
	pagePost,
	reviewSuite,
	servedRev,
} from "../../../../../test/helpers/fixtures/plan-web.ts";
import { MAX_NOTE_LENGTH, MAX_NOTES } from "../ledger.ts";
import { MAX_QUOTE_LENGTH } from "../ledger.ts";
import { postedNote } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { sectionDigests } from "../doc/digest.ts";
const { start } = reviewSuite();

describe("review session", () => {
	test("serves the review page from the plan", async () => {
		const session = await start("# Plan\n");
		const response = await fetch(session.url);
		expect(response.status).toBe(200);
		expect(await response.text()).toContain('id="review-data"');
	});

	test("highlights a fenced code block and builds the outline", async () => {
		const session = await start("# Plan\n\n## Goal\n\n```ts\nconst x = 1;\n```\n");
		const data = islandOf(await (await fetch(session.url)).text());

		const [key, lines] = Object.entries(data.code)[0] ?? [];
		expect(key).toBeDefined();
		expect(lines?.join("")).toContain("tok-keyword");
		// The size counts the section's content: the heading at line 2 is its name, so the one fence is a
		// size of 1 (#1723).
		expect(data.outline).toMatchObject([{ id: "s-2", line: 2, level: 2, text: "Goal", size: 1 }]);
	});

	test("reports the Steps section progress, not every checkbox", async () => {
		const plan = [
			"# Plan",
			"## Context",
			"- [ ] not a step",
			"## Steps",
			"- [x] Done one",
			"- [ ] Pending one",
			"## Verification",
			"- [ ] not a step either",
		].join("\n");
		const session = await start(plan);
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.steps).toEqual({ done: 1, total: 2 });
	});

	test("marks the outline section that changed since the previous review", async () => {
		const session = await start("# Plan\n\n## Goal\n\nNew\n", {
			baseline: sectionDigests("# Plan\n\n## Goal\n\nOld\n"),
		});
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.outline).toMatchObject([{ id: "s-2", line: 2, level: 2, text: "Goal", changed: true, size: 1 }]);
	});

	test("marks the blocks that changed, in the lines the page draws", async () => {
		const plan = ["# Plan", "", "Kept.", "", "Edited now."].join("\n");
		const previous = ["# Plan", "", "Kept.", "", "Edited."].join("\n");
		const session = await start(plan, { baseline: sectionDigests(previous) });
		const data = islandOf(await (await fetch(session.url)).text());

		// The heading is line 0, "Kept." line 2, the edited paragraph line 4: only that paragraph is new, and the mark names the line the page draws.
		expect(data.changed).toEqual([4]);
		expect(data.blockMarks).toBe(true);
	});

	test("says a section lost blocks, which a document cannot draw in place", async () => {
		const plan = ["# Plan", "", "## Goal", "", "One."].join("\n");
		const previous = ["# Plan", "", "## Goal", "", "One.", "", "Two."].join("\n");
		const session = await start(plan, { baseline: sectionDigests(previous) });
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.outline).toMatchObject([
			{ id: "s-2", line: 2, level: 2, text: "Goal", changed: true, removed: 1, size: 1 },
		]);
	});

	test("marks no blocks against a baseline written before block marks", async () => {
		// A baseline with section digests but no block digests is honoured at the depth it can be: the section dot, no guessed block marks.
		const digests = sectionDigests("# Plan\n\n## Goal\n\nOld body\n");
		const aged = digests.map(({ title, digest }) => ({ title, digest }));
		const session = await start("# Plan\n\n## Goal\n\nNew body\n", { baseline: aged });
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.changed).toBeUndefined();
		expect(data.blockMarks).toBeUndefined();
		expect(data.outline[0]?.changed).toBe(true);
	});

	test("marks only the occurrence of a duplicate heading that changed", async () => {
		const plan = ["# Plan", "## Notes", "a", "## Notes", "b"].join("\n");
		const previous = ["# Plan", "## Notes", "a", "## Notes", "B"].join("\n");
		const session = await start(plan, { baseline: sectionDigests(previous) });
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.outline.map((item) => item.changed === true)).toEqual([false, true]);
	});

	test("uses the plan's H1 as the review title and falls back to the slug", async () => {
		const titled = await start("# Add rate limiting\n\nBody\n");
		expect(islandOf(await (await fetch(titled.url)).text()).title).toBe("Add rate limiting");

		const untitled = await start("Just prose, no heading.\n");
		expect(islandOf(await (await fetch(untitled.url)).text()).title).toBe("demo");
	});

	test("keys a tab's draft on the plan text it rendered", async () => {
		const session = await start("# Plan\n\nbody\n");
		const rev = islandOf(await (await fetch(session.url)).text()).rev;
		expect(rev).toBeTruthy();
		// The same text keeps the same key, so a reload restores the draft.
		expect(islandOf(await (await fetch(session.url)).text()).rev).toBe(rev);

		const rewritten = await start("# Plan\n\nother body\n");
		expect(islandOf(await (await fetch(rewritten.url)).text()).rev).not.toBe(rev);
	});

	test("rejects a request without the session token", async () => {
		const session = await start();
		// The page, addressed without its credential: the token is the only thing that
		// opens a review.
		const bare = new URL(session.url);
		bare.search = "";
		const response = await fetch(bare.toString());
		expect(response.status).toBe(403);
	});

	test("resolves saved with the notes written into the plan", async () => {
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const note = postedNote("context", "make it concrete");
		const response = await pagePost(session, "/api/feedback", { notes: [note] });

		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status === "saved") {
			expect(result.notes).toEqual([note]);
			expect(result.plan.content).toContain("make it concrete");
		}
	});

	test("keeps the resolved flag on a note the page posts back", async () => {
		// Settling is the reader's decision, and the page is where it was made: a save that
		// dropped the flag would hand a closed question back to the model as an open one.
		const session = await start("# Plan\n\n## Context\n\nA paragraph.\n");
		const note = postedNote("context", "answered", { resolved: true });
		const response = await pagePost(session, "/api/feedback", { notes: [note] });

		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("saved");
		if (result.status === "saved") {
			expect(result.notes).toEqual([note]);
			expect(result.plan.content).toContain('"resolved": true');
		}
	});

	test("resolves cancelled when the user cancels", async () => {
		const session = await start();
		expect((await fetch(cancelUrl(session), { method: "POST" })).status).toBe(200);
		expect((await session.done).status).toBe("cancelled");
	});

	test("resolves approved with the saved notes", async () => {
		const session = await start("# Plan\n\n## Steps\n- [ ] step\n", { canApprove: true });
		const note = postedNote("steps", "ship it");
		const response = await pagePost(session, "/api/approve", { notes: [note] });

		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("approved");
		if (result.status === "approved") {
			expect(result.notes).toEqual([note]);
			expect(result.plan.content).toContain("ship it");
		}
	});

	test("resolves a refine with the direction typed and the notes beside it", async () => {
		// The fourth door is answered like a save — the model rewrites the plan and `present` runs again —
		// so the page parks rather than closing, and the words travel as the round's own refinement (§1685).
		const session = await start("# Plan\n\n## Steps\n- [ ] step\n", { canApprove: true });
		const note = postedNote("steps", "name the ceiling");
		const response = await pagePost(session, "/api/refine", { notes: [note], refinement: "tighten it" });

		expect(response.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("refined");
		if (result.status === "refined") {
			expect(result.refinement).toBe("tighten it");
			expect(result.notes).toEqual([note]);
			expect(result.plan.content).toContain("name the ceiling");
		}
		expect(session.parked, "a refine parks the page for the revision it asks for").toBe(true);
		// Parked, not closed: the tab the reader is on still answers, and its socket is still open.
		expect((await fetch(session.url)).status).toBe(200);
	});

	test("refuses approve when the session is comment-only", async () => {
		const session = await start();
		const response = await pagePost(session, "/api/approve", { notes: [] });
		expect(response.status).toBe(403);

		await fetch(cancelUrl(session), { method: "POST" });
		expect((await session.done).status).toBe("cancelled");
	});

	test("offers the approve action only when the session allows it", async () => {
		const approvable = await start("# Plan\n", { canApprove: true });
		expect(await (await fetch(approvable.url)).text()).toContain('id="approve"');

		const commentOnly = await start("# Plan\n");
		expect(await (await fetch(commentOnly.url)).text()).not.toContain('id="approve"');
	});

	test("delivers every terminal response before the session closes", async () => {
		const cases = [
			{
				canApprove: false,
				url: feedbackUrl,
				notes: [postedNote("steps", "note")],
				status: "saved",
			},
			{
				canApprove: true,
				url: approveUrl,
				notes: [postedNote("steps", "go")],
				status: "approved",
			},
			{ canApprove: false, url: cancelUrl, notes: undefined, status: "cancelled" },
		] as const;

		for (const item of cases) {
			const session = await start("# Plan\n\n## Steps\n- [ ] step\n", { canApprove: item.canApprove });
			const init: RequestInit = { method: "POST" };
			if (item.notes) {
				init.headers = { "Content-Type": "application/json" };
				init.body = JSON.stringify({ notes: item.notes, rev: await servedRev(session.url) });
			}
			const pending = fetch(item.url(session), init);
			expect((await session.done).status).toBe(item.status);
			await session.close();
			expect((await pending).status).toBe(200);
		}
	});

	test("resolves cancelled when the turn aborts", async () => {
		const controller = new AbortController();
		const session = await start("# Plan\n", { signal: controller.signal });

		controller.abort();
		expect((await session.done).status).toBe("cancelled");
	});

	test("a reload that reconnects inside the grace does not cancel the review", async () => {
		// The grace is a timer, so the test owns it: a real deadline of a few tens of
		// milliseconds fails on a loaded runner, which says nothing about the code.
		let armed: (() => void) | undefined;
		const schedule: ArmTimer = (_ms, fn) => {
			armed = fn;
			return () => {
				if (armed === fn) armed = undefined;
			};
		};
		const session = await start("# Plan\n", {}, { schedule });
		const events = eventsUrl(session);

		// The page loads, then reloads: its stream drops and a new one arrives.
		const first = new AbortController();
		const page = await fetch(events, { signal: first.signal });
		expect(page.status).toBe(200);
		await page.body?.getReader().read();
		first.abort();
		await waitFor(() => armed !== undefined);

		// A dropped stream is a question with a deadline, not a decision.
		const pending = armed;
		expect(pending).toBeDefined();

		const second = new AbortController();
		expect((await fetch(events, { signal: second.signal })).status).toBe(200);
		await waitFor(() => armed === undefined);

		// The reload got in: the grace that was armed for the first stream is gone.
		pending?.();
		const outcome = await Promise.race([session.done.then(() => "settled"), settle(WINDOW_MS).then(() => "pending")]);
		expect(outcome).toBe("pending");

		// Closing the tab for real is a drop nobody answers.
		second.abort();
		await waitFor(() => armed !== undefined);
		armed?.();
		expect((await session.done).status).toBe("cancelled");
	});

	test("rejects an oversize body with a JSON 413, not a dropped connection", async () => {
		const session = await start("# Plan\n", {}, { maxBodyBytes: 64 });
		const response = await pagePost(session, "/api/feedback", {
			notes: [postedNote("steps", "x".repeat(200))],
		});

		expect(response.status).toBe(413);
		expect(response.headers.get("content-type")).toContain("application/json");
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
		expect(response.headers.get("cache-control")).toBe("no-store");
	});

	test("hands the client the server's own caps", async () => {
		const session = await start("# Plan\n");
		const data = islandOf(await (await fetch(session.url)).text());

		expect(data.limits).toEqual({
			notes: MAX_NOTES,
			note: MAX_NOTE_LENGTH,
			quote: MAX_QUOTE_LENGTH,
		});
	});

	test("close is idempotent", async () => {
		const session = await start();
		await session.close();
		await session.close();
		expect((await session.done).status).toBe("cancelled");
	});
});
