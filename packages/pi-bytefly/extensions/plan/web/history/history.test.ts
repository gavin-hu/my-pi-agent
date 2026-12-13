/**
 * The plan's history as a page reads it: the chain beside the file, newest first, and one revision's
 * text with the ledger stripped.
 *
 * The chain is the store's own (`.‹plan›-rNNN.md`, written by `keepRevision`), so these cases write
 * those files directly: the reader owns the answer, the writer owns the naming, and a case that
 * re-derived the naming would pass while the two disagreed.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get, HOST, post, router } from "../../../../../../test/helpers/fixtures/plan-web.ts";
import { makeTempTracker } from "../../../../../../test/helpers/git.ts";
import { handleReviewRequest, type ReviewContext } from "../web-router.ts";
import { LEDGER_SCHEMA, renderLedger } from "../../ledger.ts";
import { readRevisionChain, readRevisionText } from "./revisions.ts";
import { islandBuilder } from "./island.ts";
import { WEB_HISTORY_JS } from "./picker.ts";
import { pageWords } from "../web-payload.ts";
import { reviewPageData } from "../web-payload.ts";
import { renderReviewPage } from "../web-page.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** The plan's own path in this case's directory, with the revisions it wrote beside it. */
function chain(plan: string, revisions: string[], neighbours: string[] = []) {
	const dir = temps.track(mkdtempSync(join(tmpdir(), "pi-plan-history-")));
	const path = join(dir, plan);
	writeFileSync(path, "# Plan\n");
	revisions.forEach((content, index) => {
		writeFileSync(join(dir, `.${plan.replace(/\.md$/i, "")}-r${String(index + 1).padStart(3, "0")}.md`), content);
	});
	for (const name of neighbours) writeFileSync(join(dir, name), "# Neighbour\n");
	return path;
}

/** A revision's text with the machine half after it, which is what the store writes. */
const withLedger = (body: string): string =>
	`${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;

describe("a plan's chain", () => {
	test("reads newest first, with the size of what moved", async () => {
		const path = chain("p.md", ["# Plan\n\nold body\n", "# Plan\n\nnewer body, longer\n"], [".other-r001.md"]);
		const { revs, reason } = await readRevisionChain(path);

		expect(reason).toBeUndefined();
		expect(revs.map((rev) => rev.id)).toEqual(["p-r002", "p-r001"]);
		expect(revs[0]?.bytes).toBeGreaterThan(revs[1]?.bytes ?? 0);
		expect(revs.every((rev) => /^\d{4}-\d{2}-\d{2}T/.test(rev.at))).toBe(true);
	});

	test("does not take a neighbour's chain, even one whose name starts the same", async () => {
		// `p-r1.md` writes `.p-r1-r001.md`, whose name starts with `.p-r` — the store anchors its own
		// pattern for this, and the reader asks the same rule one level up.
		const path = chain("p.md", ["# Plan\n\nmine\n"], [".p-r1-r001.md"]);
		expect((await readRevisionChain(path)).revs.map((rev) => rev.id)).toEqual(["p-r001"]);
	});

	test("says why the chain is empty, which is not a failure", async () => {
		const path = chain("p.md", []);
		const chainA = await readRevisionChain(path);

		expect(chainA.revs).toEqual([]);
		expect(chainA.reason).toContain("No earlier revision is kept yet");
	});

	test("reads one revision's body without the ledger, and refuses a name it did not write", async () => {
		const path = chain("p.md", [withLedger("# Plan\n\nwhat the reader saw\n")]);

		const one = await readRevisionText(path, "p-r001");
		expect(one?.text).toContain("what the reader saw");
		// The machine half is the same bytes on both sides of a comparison, so it is not compared.
		expect(one?.text).not.toContain("schema");

		expect(await readRevisionText(path, "p-r009")).toBeUndefined();
		expect(await readRevisionText(path, "../p-r001")).toBeUndefined();
		expect(await readRevisionText(path, "other-r001")).toBeUndefined();
	});
});

describe("a comparison's island", () => {
	test("draws the page's own marks against the revision picked, and 404s for one that is gone", async () => {
		const current = "# Plan\n\n## Steps\n- [ ] the one step, as it reads now\n";
		const path = chain("p.md", ["# Plan\n\n## Steps\n- [ ] the one step, as the reader saw it\n"]);
		const facts = {
			base: () => "/plan/abc",
			path: () => "p.md",
			planPath: () => path,
			content: async () => current,
			baseline: () => undefined,
			baselineText: () => undefined,
			round: () => 1,
			canApprove: () => false,
			approval: () => undefined,
			language: () => undefined,
		};
		const build = islandBuilder(facts);

		// A review with no baseline compares with nothing, which is what `blockMarks` being absent says.
		expect((await build({ role: "owner" }, "tok"))?.blockMarks).toBeUndefined();

		// Picking a revision makes its text the baseline, so the island draws what moved since then.
		const picked = await build({ role: "owner" }, "tok", "p-r001");
		expect(picked?.blockMarks).toBe(true);
		expect((picked?.changed ?? []).length).toBeGreaterThan(0);

		// A revision the store no longer keeps is no island at all: the route answers 404 rather than a page.
		expect(await build({ role: "owner" }, "tok", "p-r009")).toBeUndefined();
	});
});

describe("the picker's own rules", () => {
	test("asks the chain and a comparison by GET, and writes nothing", () => {
		// The chip is a read: it names the two reads and no door, and it keeps the review's island in
		// this tab rather than in storage, so a reopened page is the review it was (#1724).
		expect(WEB_HISTORY_JS).toContain("/api/revisions?token=");
		expect(WEB_HISTORY_JS).toContain("&against=");
		for (const door of ["/api/feedback", "/api/refine", "/api/approve", "/api/draft"])
			expect(WEB_HISTORY_JS).not.toContain(door);
		expect(WEB_HISTORY_JS).not.toContain("sessionStorage");
		expect(WEB_HISTORY_JS).not.toContain("localStorage");
	});
});

describe("the page's own words", () => {
	// These ride this suite because it is the wave's, and the payload and page suites sit at their bar:
	// the table is the island's, so the check has to read the island and the page it draws.
	test("are one table, chosen by the session's language, and the page reads them", () => {
		const zh = reviewPageData({
			base: "",
			path: "p.md",
			content: "# Plan\n",
			caller: { role: "owner" },
			token: "tok",
			canApprove: true,
			language: "zh",
		});
		expect(pageWords("en").approve).toBe("Approve & run");
		expect(zh.words?.save).toBe("保存反馈");
		// The doors are the page's words; English is the default, so a page served none is unchanged.
		expect(renderReviewPage(zh)).toContain("批准并运行");
		expect(renderReviewPage(zh)).not.toContain('id="approve" data-keyshortcut="a">Approve & run</button>');
	});
});

describe("the revisions route", () => {
	test("answers the chain to a page's own token", async () => {
		const response = await get("/api/revisions?token=tok");
		expect(response.status).toBe(200);
		expect(JSON.parse(String(response.body))).toEqual({ revs: [] });
	});

	test("answers one revision when the page names it, and 404 for one it cannot read", async () => {
		const { ctx } = router({
			revisions: async () => ({ revs: [{ id: "p-r001", at: "2026-12-13T00:00:00.000Z", bytes: 12 }] }),
			revision: async (id) => (id === "p-r001" ? { id, text: "# Plan\n\nold" } : undefined),
		});

		const one = await handleReviewRequest(ctx, "GET", "/api/revisions?id=p-r001&token=tok", HOST);
		expect(one.status).toBe(200);
		expect(JSON.parse(String(one.body))).toEqual({ id: "p-r001", text: "# Plan\n\nold" });
		expect((await handleReviewRequest(ctx, "GET", "/api/revisions?id=p-r009&token=tok", HOST)).status).toBe(404);
	});

	test("is a read: it refuses another method, and a viewer may still compare", async () => {
		const viewer = router({ caller: (token) => (token === "tok" ? { role: "viewer" } : undefined) });
		const read = (ctx: ReviewContext) => handleReviewRequest(ctx, "GET", "/api/revisions?token=tok", HOST);
		expect((await read(viewer.ctx)).status).toBe(200);
		expect((await post(viewer.ctx, "/api/revisions?token=tok", "")).status).toBe(405);
		// And the token guard is the page's: no token, no chain.
		expect((await handleReviewRequest(viewer.ctx, "GET", "/api/revisions", HOST)).status).toBe(403);
	});
});
