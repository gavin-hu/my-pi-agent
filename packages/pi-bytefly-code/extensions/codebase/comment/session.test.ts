import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Page, PageEnd, PageHolder, PageOutcome, ReviewPart, ReviewSeam } from "../page/types.ts";
import { createReviewLedger, type ReviewLedger } from "./ledger.ts";
import { createReviewSession, type ReviewSession } from "./session.ts";
import type { ReviewComment } from "./types.ts";

async function harness() {
	let seam: ReviewSeam | undefined;
	let page: Page | undefined;
	let releases = 0;
	const retired: string[] = [];
	const ends = new Set<(reason: PageEnd) => void | Promise<void>>();
	const makePage = (part: ReviewPart): Page => ({
		base: "/code",
		port: 1,
		origin: "http://127.0.0.1:1",
		get root() {
			return "/tmp";
		},
		get url() {
			return `/code/review/${part.store.current()?.token ?? ""}`;
		},
		review: {
			store: part.store,
			current: part.current,
			scope: () => part.store.current()?.scope,
			snapshot: () => part.current.snapshot(),
			close: async () => undefined,
			retire: (token) => {
				retired.push(token);
			},
		},
		reroot: () => undefined,
		close: async () => undefined,
	});
	const holder: PageHolder = {
		current: () => page,
		async ensure(): Promise<PageOutcome> {
			if (page !== undefined) return { kind: "served", page };
			if (seam === undefined) throw new Error("the session attached no review seam");
			const part = await seam.ready();
			if (part === undefined) return { kind: "refused", reason: "no review" };
			page = makePage(part);
			return { kind: "served", page };
		},
		attachReview(next) {
			seam = next;
		},
		review: () => seam,
		onPageEnd(cleanup) {
			ends.add(cleanup);
			return () => {
				ends.delete(cleanup);
			};
		},
		async release() {
			releases += 1;
		},
		async stop() {
			for (const cleanup of [...ends]) await cleanup("stop");
		},
	};
	const ctx = {
		cwd: "",
		sessionManager: { getSessionId: () => "s1" },
		ui: { notify: () => undefined },
	} as unknown as ExtensionContext;
	const pi = {
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
		events: { emit: () => undefined, on: () => () => undefined },
	} as unknown as Pick<ExtensionAPI, "exec" | "events">;
	return { holder, ctx, pi, retired, releases: () => releases };
}

function sessionFor(
	harnessValue: Awaited<ReturnType<typeof harness>>,
	dir: string,
	ledger?: ReviewLedger,
): ReviewSession {
	harnessValue.ctx.cwd = dir;
	return createReviewSession({
		pi: harnessValue.pi,
		ctx: harnessValue.ctx,
		page: harnessValue.holder,
		repo: { fromGit: false },
		open: () => undefined,
		now: () => 1,
		...(ledger === undefined ? {} : { ledger }),
	});
}

describe("a review session's scope change", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-review-session-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("retires only the old review stream and keeps the shared page mounted", async () => {
		const h = await harness();
		const session = sessionFor(h, dir);
		expect((await session.open({ from: "main", to: "HEAD" }, h.ctx)).kind).toBe("open");
		const oldToken = h.holder.review()?.read()?.store.current()?.token;
		if (typeof oldToken !== "string") throw new Error("the session minted no review token");

		expect((await session.open({ from: "main", to: "index" }, h.ctx)).kind).toBe("open");
		expect(h.releases()).toBe(0);
		expect(h.retired).toEqual([oldToken]);
		expect(h.holder.review()?.read()?.store.current()?.token).not.toBe(oldToken);
	});

	test("writes sent comments into the door's ledger so they outlive the page", async () => {
		const h = await harness();
		const ledger = createReviewLedger();
		const session = sessionFor(h, dir, ledger);
		const comment: ReviewComment = {
			id: "c1",
			rel: "a.ts",
			line: 1,
			side: "new",
			body: "note",
			state: "sent",
			at: 1,
		};
		session.part().onSent?.([comment], "send-1");
		expect(session.sent()).toEqual([comment]);
		expect(ledger.pending()).toHaveLength(1);
		expect(ledger.pending()[0]?.id).toBe("send-1");

		ledger.settle(["send-1"]);
		expect(ledger.pending()).toEqual([]);
		expect(session.sent()).toEqual([comment]);
	});

	test("refuses a scope change while the review holds a mark", async () => {
		const h = await harness();
		const session = sessionFor(h, dir);
		await session.open({ from: "main", to: "HEAD" }, h.ctx);
		const part = h.holder.review()?.read();
		const held = part?.store.current();
		if (part === undefined || held === undefined) throw new Error("the session opened no page");
		const marked = part.store.write(held.token, "", "unused", { kind: "reviewed", rel: "a.ts", reviewed: true });
		if (!marked.ok) throw new Error(marked.message);

		const outcome = await session.open({ from: "main", to: "index" }, h.ctx);
		expect(outcome.kind).toBe("refused");
		expect(h.retired).toEqual([]);
		expect(h.releases()).toBe(0);
		expect(part.store.current()?.scope).toEqual({
			from: { kind: "rev", ref: "main" },
			to: { kind: "rev", ref: "HEAD" },
		});
	});
});
