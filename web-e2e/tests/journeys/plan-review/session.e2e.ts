/**
 * The plan review page over a real session, file store and stream: revision comparison, stored
 * drafts, park/revive, refine, viewer access, the session's language and an edit on disk.
 *
 * The other plan-review suites drive the shipped page over the worker fixture's stubbed routes.
 * This one carries `createPlanWebReview` itself with a small file-backed store, so the page,
 * router, island builder, revision reader, draft route and stream meet the way they do in a
 * session. The poll and idle timers are driven by hand so no case waits on the wall clock.
 */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { pageRevision } from "@gavin-hu/pi-bytefly/extensions/plan/doc/digest.ts";
import { keepRevision } from "@gavin-hu/pi-bytefly/extensions/plan/plan-files.ts";
import { withPlanNotes } from "@gavin-hu/pi-bytefly/extensions/plan/plan-note.ts";
import { PlanMovedError, type PlanReviewStore, type StoredPlan } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import { createPlanWebReview } from "@gavin-hu/pi-bytefly/extensions/plan/web/server.ts";
import { createMountSource } from "../../../fixtures/serve.ts";
import { expect, test } from "../../../fixtures/test.ts";
import { harness, tempDir } from "../../../fixtures/test.ts";
import { ReviewPage } from "../../../pages/review.page.ts";

const BODY = [
	"# Add rate limiting",
	"",
	"## Goal",
	"",
	"Ship the token bucket.",
	"",
	"## Context",
	"",
	"Start with the token bucket.",
	"",
	"## Verification",
	"",
	"- [ ] Requests are capped — run: `bun test`",
	"",
	"## Steps",
	"",
	"1. Add the limiter — gate: `bun test`",
	"",
].join("\n");

/** The plan file with this build's ledger, and the notes a case asks it to carry. */
function withLedger(body: string, notes: unknown[] = []): string {
	const ledger = renderLedger({
		schema: LEDGER_SCHEMA,
		revision: 1,
		sections: {},
		deviations: [],
		...(notes.length === 0 ? {} : { notes: notes as never }),
	});
	return `${body.trimEnd()}\n\n${ledger}`;
}

function planFile(content: string, path: string): StoredPlan {
	return { path, relativePath: "~/.pi/agent/plans/probe/rate-limit.md", content, bytes: Buffer.byteLength(content) };
}

/** The small file-backed store the session writes through: revision guard and ledger replacement. */
function fakeStore(planPath: string): PlanReviewStore {
	return {
		read: async () => {
			try {
				return { ...planFile(readFileSync(planPath, "utf8"), planPath), state: { state: "unsigned" as const } };
			} catch {
				return undefined;
			}
		},
		saveFeedback: async (_cwd, _path, notes, options) => {
			const current = readFileSync(planPath, "utf8");
			if (options?.expect !== undefined && pageRevision(current) !== options.expect) throw new PlanMovedError();
			const next = withPlanNotes(current, notes);
			writeFileSync(planPath, next);
			return planFile(next, planPath);
		},
	};
}

/** The hand-driven timers a real session asks for: the plan poll, and the mount's idle grace. */
function tickers() {
	let poll: (() => void) | undefined;
	return {
		tick: (_ms: number, fn: () => void) => {
			poll = fn;
			return () => {};
		},
		mountTimer: () => () => {},
		poll: async () => {
			poll?.();
			// The check is fire-and-forget; a few microtask turns let its read finish.
			for (let tick = 0; tick < 5; tick += 1) await Promise.resolve();
		},
	};
}

/** One real review session and the page tab opened on it. */
async function realReview(
	content: string,
	options: { canApprove?: boolean; mode?: "review" | "view"; language?: "en" | "zh" } = {},
) {
	const dir = mkdtempSync(join(tempDir("plan-real"), "case-"));
	const planPath = join(dir, "rate-limit.md");
	writeFileSync(planPath, content);
	const host = createMountSource();
	harness().register(() => host.close());
	const clock = tickers();
	const web = createPlanWebReview(fakeStore(planPath), {
		mount: host.mount,
		session: () => "session",
		open: () => {},
		tick: clock.tick,
		mountTimer: clock.mountTimer,
	});
	const started = await web.start(dir, planFile(content, planPath), {
		canApprove: options.canApprove ?? true,
		...(options.mode === undefined ? {} : { mode: options.mode }),
		...(options.language === undefined ? {} : { language: options.language }),
	});
	if (started.kind === "refused") throw new Error(started.reason);
	const page = await harness().browser.newPage({ viewport: { width: 1280, height: 900 } });
	harness().register(() => page.close().catch(() => undefined));
	const review = new ReviewPage(page);
	const errors = review.watchErrors();
	await review.open(started.session.url);
	return { dir, planPath, web, session: started.session, review, page, poll: clock.poll, errors };
}

/** A real review of a plan that keeps one earlier revision. */
async function reviewWithRevision(mode: "review" | "view" = "review") {
	const old = withLedger(BODY);
	const next = withLedger(BODY.replace("Ship the token bucket.", "Ship the token bucket with a burst allowance."));
	const dir = mkdtempSync(join(tempDir("plan-real"), "rev-"));
	const planPath = join(dir, "rate-limit.md");
	writeFileSync(planPath, next);
	keepRevision(planPath, old);
	const host = createMountSource();
	harness().register(() => host.close());
	const web = createPlanWebReview(fakeStore(planPath), {
		mount: host.mount,
		session: () => "revision",
		open: () => {},
		tick: tickers().tick,
		mountTimer: () => () => {},
	});
	const started = await web.start(dir, planFile(next, planPath), {
		canApprove: mode === "review",
		mode,
	});
	if (started.kind === "refused") throw new Error(started.reason);
	const page = await harness().browser.newPage({ viewport: { width: 1280, height: 900 } });
	harness().register(() => page.close().catch(() => undefined));
	const review = new ReviewPage(page);
	const errors = review.watchErrors();
	await review.open(started.session.url);
	return { planPath, web, session: started.session, review, page, errors };
}

test("a revision comparison draws the old words' marks, refuses over a draft, and returns", async () => {
	const ctx = await reviewWithRevision();
	try {
		await expect(ctx.review.plan()).toContainText("burst allowance");
		await expect(ctx.page.locator("#rev-menu")).toBeVisible();

		// A half-written comment refuses the repaint and keeps its text.
		await ctx.review.clickAdd(4);
		await ctx.review.fillComposer("half a thought");
		await ctx.page.locator("#rev-open").click();
		const rows = ctx.page.locator("#rev-list button");
		await expect(rows).toHaveCount(2);
		await rows.nth(1).click();
		await expect(ctx.review.status()).toContainText("Add or discard the comment you are writing.");
		await expect(ctx.review.composerText()).toHaveValue("half a thought");
		await ctx.review.cancelComposer();

		await ctx.page.locator("#rev-open").click();
		await rows.nth(1).click();
		await expect(ctx.review.status()).toHaveText(/Comparing with/);
		// The picked revision is the current row, not "This revision".
		await ctx.page.locator("#rev-open").click();
		await expect(ctx.page.locator("#rev-list button[aria-current='true']")).toHaveCount(1);
		await expect(ctx.page.locator("#rev-list button[aria-current='true']")).not.toContainText("This revision");
		await ctx.page.locator("#rev-open").click();
		// A comparison offers Changed; returning to this revision drops that view.
		await ctx.review.showView("changed");
		await expect(ctx.review.viewSwitch().getByRole("button", { name: "Changed" })).toBeEnabled();
		await ctx.page.locator("#rev-open").click();
		await rows.nth(1).click();
		await expect(ctx.review.status()).toHaveText(/Comparing with/);
		await ctx.page.locator("#rev-open").click();
		await rows.first().click();
		await expect(ctx.review.status()).toHaveText("Showing this revision.");
		expect(await ctx.review.pressedViewValue()).toBe("all");
		expect(ctx.errors).toEqual([]);
	} finally {
		await ctx.page.close().catch(() => undefined);
		await ctx.web.closeAll();
	}
});

test("a stored draft is marked on reload and Save promotes it", async () => {
	const ctx = await realReview(withLedger(BODY));
	try {
		await ctx.review.clickAdd(4);
		await ctx.review.fillComposer("say how the burst is measured");
		await ctx.review.submitComposer();
		await expect(ctx.review.commentBody()).toContainText("say how the burst is measured");
		await expect(ctx.page.locator(".bf-note__draft")).toHaveCount(1);
		await expect.poll(() => readFileSync(ctx.planPath, "utf8")).toContain('"draft": true');

		// A fresh tab restores the stored draft, marks it, and Save can send it.
		await ctx.page.close();
		const page2 = await harness().browser.newPage({ viewport: { width: 1280, height: 900 } });
		harness().register(() => page2.close().catch(() => undefined));
		const review2 = new ReviewPage(page2);
		await review2.open(ctx.session.url);
		await expect(review2.commentBody()).toContainText("say how the burst is measured");
		await expect(page2.locator(".bf-note__draft")).toHaveCount(1);
		await review2.clickSave();
		await review2.clickConfirmAccept();
		const done = await ctx.session.done;
		expect(done.status).toBe("saved");
		expect(readFileSync(ctx.planPath, "utf8")).not.toContain('"draft": true');
	} finally {
		await ctx.web.closeAll();
	}
});

test("refine settles notes and direction, and promotes the draft", async () => {
	const ctx = await realReview(withLedger(BODY));
	try {
		await ctx.review.clickAdd(4);
		await ctx.review.fillComposer("tighten this");
		await ctx.review.submitComposer();
		await expect.poll(() => readFileSync(ctx.planPath, "utf8")).toContain('"draft": true');
		await ctx.review.clickRefine();
		await expect(ctx.review.refineDialog()).toBeVisible();
		await ctx.review.fillRefine("make the cap explicit");
		await ctx.review.clickRefineSend();
		const refined = await ctx.session.done;
		expect(refined.status).toBe("refined");
		if (refined.status === "refined") {
			expect(refined.refinement).toBe("make the cap explicit");
			expect(refined.notes).toHaveLength(1);
			expect(refined.notes[0]?.text).toBe("tighten this");
		}
		expect(readFileSync(ctx.planPath, "utf8")).not.toContain('"draft": true');
		await expect(ctx.review.liveChip()).toContainText("working");
	} finally {
		await ctx.web.closeAll();
	}
});

test("save parks the page, a new present revives it and shows the new revision, and approve ends it", async () => {
	const ctx = await realReview(withLedger(BODY));
	try {
		await ctx.review.clickAdd(4);
		await ctx.review.fillComposer("a note");
		await ctx.review.submitComposer();
		await ctx.review.clickSave();
		await ctx.review.clickConfirmAccept();
		const saved = await ctx.session.done;
		expect(saved.status).toBe("saved");
		await expect(ctx.review.liveChip()).toContainText("working");

		const revisedBody = BODY.replace("Start with the token bucket.", "Start with the token bucket and a cap.");
		const revised = withLedger(revisedBody, []);
		keepRevision(ctx.planPath, readFileSync(ctx.planPath, "utf8"));
		writeFileSync(ctx.planPath, revised);
		const again = await ctx.web.start(ctx.dir, planFile(revised, ctx.planPath), {
			canApprove: true,
			baselineText: BODY,
		});
		expect(again.kind).toBe("open");
		if (again.kind === "open") expect(again.revived).toBeDefined();
		await expect(ctx.review.status()).toContainText("The revision is here");
		await expect(ctx.review.plan()).toContainText("and a cap");
		// The history chip arrives with the revision the page had not seen at boot.
		await expect(ctx.page.locator("#rev-menu")).toBeVisible();
		await ctx.review.clickApprove();
		await ctx.review.clickApproveConfirm();
		const approved = await ctx.session.done;
		expect(approved.status).toBe("approved");
	} finally {
		await ctx.web.closeAll();
	}
});

test("Back to Pi discards the stored drafts with the tab's", async () => {
	const ctx = await realReview(withLedger(BODY));
	try {
		await ctx.review.clickAdd(4);
		await ctx.review.fillComposer("discard me");
		await ctx.review.submitComposer();
		await expect.poll(() => readFileSync(ctx.planPath, "utf8")).toContain('"draft": true');
		await ctx.review.clickCancel();
		await expect(ctx.review.confirmDialog()).toBeVisible();
		await ctx.review.clickConfirmAccept();
		const done = await ctx.session.done;
		expect(done.status).toBe("cancelled");
		expect(readFileSync(ctx.planPath, "utf8")).not.toContain('"draft": true');
	} finally {
		await ctx.web.closeAll();
	}
});

test("a viewer reads and compares but cannot write", async () => {
	const ctx = await reviewWithRevision("view");
	try {
		await expect(ctx.review.roleChip()).toBeVisible();
		await expect(ctx.review.addControls()).toHaveCount(0);
		await expect(ctx.review.save()).toHaveCount(0);
		await expect(ctx.review.refine()).toHaveCount(0);
		await expect(ctx.review.approve()).toHaveCount(0);
		await expect(ctx.page.locator("#rev-menu")).toBeVisible();
		await ctx.page.locator("#rev-open").click();
		await ctx.page.locator("#rev-list button").nth(1).click();
		await expect(ctx.review.status()).toHaveText(/Comparing with/);
		const url = new URL(ctx.session.url);
		const denied = await ctx.page.evaluate(
			async ({ target, token }) => {
				const answer = await fetch(`${target}api/feedback?token=${token}`, {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ notes: [], rev: "rev" }),
				});
				return answer.status;
			},
			{ target: `${url.origin}${url.pathname}`, token: url.searchParams.get("token") ?? "" },
		);
		expect(denied).toBe(403);
	} finally {
		await ctx.page.close().catch(() => undefined);
		await ctx.web.closeAll();
	}
});

test("a zh session's page speaks zh on its doors", async () => {
	const ctx = await realReview(withLedger(BODY), { language: "zh" });
	try {
		await expect(ctx.page.locator("#save")).toContainText("保存反馈");
		await expect(ctx.page.locator("#approve")).toContainText("批准并运行");
		await expect(ctx.page.locator("#refine")).toContainText("修改");
	} finally {
		await ctx.web.closeAll();
	}
});

test("a plan with only its title boots with no rail and no script error", async () => {
	const ctx = await realReview(withLedger("# Just a title\n\nPreamble paragraph.\n"));
	try {
		await expect(ctx.review.blocks()).toHaveCount(2);
		await expect(ctx.page.locator("#review-sections")).toHaveCount(0);
		await expect(ctx.review.liveText()).toHaveText(/^live/);
		// A +note over a block above any section refuses rather than storing an unfilable note.
		await ctx.review.clickNoteAdd();
		await expect(ctx.review.composer()).toHaveCount(0);
		await expect(ctx.review.status()).toContainText("A note files under a section of the plan.");
		expect(ctx.errors).toEqual([]);
	} finally {
		await ctx.web.closeAll();
	}
});

test("an external rewrite reaches the open page over the real stream", async () => {
	const ctx = await realReview(withLedger(BODY));
	try {
		await expect(ctx.review.liveText()).toHaveText(/^live/);
		const next = withLedger(BODY.replace("Start with the token bucket.", "Start with a per-user cap."));
		writeFileSync(ctx.planPath, next);
		await ctx.poll();
		await expect(ctx.review.status()).toHaveText(/The plan changed on disk/);
		await expect(ctx.review.plan()).toContainText("per-user cap");
	} finally {
		await ctx.web.closeAll();
	}
});
