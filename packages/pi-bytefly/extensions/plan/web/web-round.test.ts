/**
 * One page, several rounds: a save parks the review and the next ask about the plan answers through
 * the same tab.
 *
 * A review outlives its save now, so the session has a life between rounds — parked, still on its
 * stream, with nothing awaiting it — and every door that ends it is proved here: the next ask, an
 * abandoned tab, a decision made elsewhere, and shutdown.
 */

import { describe, expect, test } from "bun:test";
import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { waitFor } from "../../../../../test/helpers/process.ts";
import {
	cancelUrl,
	eventsUrl,
	islandOf,
	nextFrame,
	pagePost,
	PATH,
	reviewSuite,
} from "../../../../../test/helpers/fixtures/plan-web.ts";
import { postedNote } from "../../../../../test/helpers/fixtures/plan-web.ts";
import { LEDGER_SCHEMA, renderLedger } from "../ledger.ts";
import type { StoredPlan } from "../plans.ts";

const { startWithStore } = reviewSuite();

/** The plan these cases start from: a section a note can be filed under. */
const PLAN = "# Plan\n\n## Steps\n- [ ] one\n- [ ] two\n";

/** The plan as the store hands it back: what a second ask about the same file is opened with. */
const revised = (content: string): StoredPlan => ({
	path: PATH,
	relativePath: PATH,
	content,
	bytes: Buffer.byteLength(content, "utf-8"),
});

describe("a review's rounds", () => {
	test("a save parks the page, and the next ask about the plan answers through it", async () => {
		const { review, session, rewrite } = await startWithStore({}, {}, PLAN);

		// The reader saves: the notes go into the plan, and the tab stays where it is.
		const saved = await pagePost(session, "/api/feedback", {
			notes: [postedNote("steps", "say how")],
		});
		expect(saved.status).toBe(200);
		expect((await session.done).status).toBe("saved");
		expect(session.parked).toBe(true);

		// A parked page is the one a publish asks for, and only for its own plan.
		expect(review.parkedFor?.(PATH)).toBe(true);
		expect(review.parkedFor?.("/plans/another.md")).toBe(false);

		// The model revises the plan and asks again: the same page, told the revision to read.
		const events = await fetch(eventsUrl(session));
		const frame = nextFrame(events.body);
		const next = `${PLAN}\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;
		rewrite(next);
		const again = await review.start("/repo", revised(next));
		expect(again.kind).toBe("open");
		if (again.kind !== "open") return;
		expect(again.session).toBe(session);
		expect(again.session.parked).toBe(false);
		// The ask says it revived a page rather than opening one, and which revision it published:
		// `present` reports the publish from this, not from a second probe of the same state.
		expect(again.revived).toEqual({ rev: expect.any(String) });
		// The frame carries the round as well as the revision, and the round is the fact that returns
		// the reader's turn: this revision is new, but a round that only wrote the ledger's notes
		// would have announced the one the page already held.
		expect(JSON.parse(await frame)).toEqual({ kind: "plan", round: 1, rev: expect.any(String) });

		// The round that follows ends the review like any other: one tab, two asks.
		await fetch(cancelUrl(session), { method: "POST" });
		expect((await session.done).status).toBe("cancelled");
		expect(session.parked).toBe(false);
	});

	test("a refine parks the page, and the next ask answers through it", async () => {
		const { review, session, rewrite } = await startWithStore({}, {}, PLAN);

		// The reader refines from the page: the direction and the notes go back to Pi, and the tab
		// stays where it is — a refine is answered like a save (#1724).
		const refined = await pagePost(session, "/api/refine", {
			notes: [postedNote("steps", "say how")],
			refinement: "tighten the steps",
		});
		expect(refined.status).toBe(200);
		const result = await session.done;
		expect(result.status).toBe("refined");
		if (result.status === "refined") expect(result.refinement).toBe("tighten the steps");
		expect(session.parked).toBe(true);
		expect(review.parkedFor?.(PATH)).toBe(true);

		// The model rewrites and asks again: the same page, told the revision to read.
		const events = await fetch(eventsUrl(session));
		const frame = nextFrame(events.body);
		const next = `${PLAN}\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;
		rewrite(next);
		const again = await review.start("/repo", revised(next), { canApprove: true });
		expect(again.kind).toBe("open");
		if (again.kind !== "open") return;
		expect(again.session).toBe(session);
		expect(again.session.parked).toBe(false);
		expect(again.revived).toEqual({ rev: expect.any(String) });
		expect(JSON.parse(await frame)).toEqual({ kind: "plan", round: 1, rev: expect.any(String) });

		// And the round that follows still ends the review like any other.
		await fetch(cancelUrl(session), { method: "POST" });
		expect((await session.done).status).toBe("cancelled");
	});

	test("a revived round's approve is its own round's, not the first one's", async () => {
		const { review, session, rewrite } = await startWithStore({}, { canApprove: true }, PLAN);
		expect(islandOf(await (await fetch(session.url)).text()).canApprove).toBe(true);

		// The reader saves, so the round goes back to Pi and the tab parks.
		await pagePost(session, "/api/feedback", { notes: [postedNote("steps", "say how")] });
		expect((await session.done).status).toBe("saved");
		const next = `${PLAN}\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;
		rewrite(next);
		await review.start("/repo", revised(next), { canApprove: false });

		// The island is rebuilt per request and the route reads the same answer, so a page cannot
		// offer a door its own route would refuse after the round changed what it may do.
		expect(islandOf(await (await fetch(session.url)).text()).canApprove).toBe(false);
		expect((await pagePost(session, "/api/approve", { notes: [] })).status).toBe(403);
	});

	test("a parked page whose tab closes ends itself", async () => {
		// Nothing awaits the next round between rounds, so a page left alone must release the mount
		// rather than hold its prefix and its poll for the rest of the session.
		let armed: (() => void) | undefined;
		const schedule: ArmTimer = (_ms, fn) => {
			armed = fn;
			return () => {
				if (armed === fn) armed = undefined;
			};
		};
		const { review, session } = await startWithStore({ schedule }, {}, PLAN);
		const tab = new AbortController();
		await fetch(eventsUrl(session), { signal: tab.signal });
		await pagePost(session, "/api/feedback", { notes: [postedNote("steps", "x")] });
		expect((await session.done).status).toBe("saved");
		expect(session.parked).toBe(true);

		tab.abort();
		await waitFor(() => armed !== undefined);
		armed?.();
		await waitFor(() => review.current() === undefined);
		expect(review.current()).toBeUndefined();
	});

	test("a shutdown closes a parked page, and tells the page why", async () => {
		// The session's last door: a parked page has no round in flight, so shutdown is the only
		// thing left to release its mount — and the page is told, rather than reading "Offline".
		const { review, session } = await startWithStore({}, {}, PLAN);
		await pagePost(session, "/api/feedback", { notes: [postedNote("steps", "x")] });
		expect((await session.done).status).toBe("saved");

		// The page is still on its stream after the save, which is the point — so it hears the end.
		const events = await fetch(eventsUrl(session));
		const frame = nextFrame(events.body);
		await review.closeAll();
		expect((JSON.parse(await frame) as { kind?: string }).kind).toBe("closed");
		expect(review.current()).toBeUndefined();
	});

	test("closeFor ends the page a plan's review kept open", async () => {
		// A decision made at the screen instead of the page is that review's end: the parked tab goes
		// rather than sitting on "Pi is revising" over a plan nobody is asking about.
		const { review, session } = await startWithStore({}, {}, PLAN);
		await pagePost(session, "/api/feedback", { notes: [postedNote("steps", "x")] });
		expect((await session.done).status).toBe("saved");
		expect(review.current()).toBe(session);

		await review.closeFor?.(PATH);
		expect(review.current()).toBeUndefined();
	});

	test("closeFor spares a view of the same plan", async () => {
		// A `/plans` read is not that review's tab: a decision about the plan ends the review's pages,
		// and a page that only reads keeps reading. The map names the pages that can be asked again,
		// and a view can never park — which is what tells the two apart here.
		const { review, session, plan } = await startWithStore({}, {}, PLAN);
		const view = await review.start("/repo", plan, { mode: "view" });
		if (view.kind !== "open") throw new Error(view.reason);
		expect(review.current()).toBe(view.session);

		await review.closeFor(PATH);
		// The review is over and the read is the page still standing.
		expect((await session.done).status).toBe("cancelled");
		expect(review.current()).toBe(view.session);
		expect(review.parkedFor(PATH)).toBe(false);
	});
});
