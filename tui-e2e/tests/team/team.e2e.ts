/**
 * The team round in a headless `pi-tui` frame, paired with the web team e2e suites: `/team` over
 * the seeded board and a real bus record, the membership doors writing and reporting, and the
 * card/ask facts the Team tab reads.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CORE, LEAD, openTuiBoard, SESSION_ID, type TuiBoardFixture } from "../../fixtures/board.ts";
import { takeSeat } from "@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts";

/** One live session record on the bus the fixture's store holds. */
function seedRecord(fixture: TuiBoardFixture, id: string, label: string, lastSeen: number): void {
	const dir = join(fixture.store.dir, "members");
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, `${id}.json`),
		JSON.stringify({
			id,
			label,
			mode: "tui",
			pid: 0,
			cwd: fixture.repo,
			repoRoot: fixture.repo,
			startedAt: 50,
			lastSeen,
			watching: { armed: true, wake: false },
		}),
	);
}

function records(fixture: TuiBoardFixture): Array<{ id: string; label: string }> {
	const dir = join(fixture.store.dir, "members");
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.sort()
		.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as { id: string; label: string });
}

describe("the terminal team round", () => {
	let fixture: TuiBoardFixture;

	beforeEach(async () => {
		fixture = await openTuiBoard({ mail: true });
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("prints the team round with cards, owners and the roster rows the Team tab reads", async () => {
		seedRecord(fixture, LEAD.id ?? "s-lead", LEAD.label, fixture.now());
		seedRecord(fixture, CORE.id ?? "s-core", CORE.label, fixture.now());
		await fixture.board.team();
		const frame = fixture.board.text();
		expect(frame).toContain("billing-core");
		expect(frame).toContain("billing-lead");
		expect(frame).toContain("#3 execute");
		expect(frame).toContain("done");
	});

	test("reports the seat and the queued asks", async () => {
		const seated = await takeSeat({
			dir: fixture.store.dir,
			lockDir: fixture.store.lockDir(),
			now: fixture.now(),
			holder: { id: SESSION_ID },
		});
		expect(seated.ok).toBe(true);
		seedRecord(fixture, SESSION_ID, "billing-core", fixture.now());
		const ask = await fixture.store.create(
			{ title: "Awaiting approval", paths: ["src/ask"] },
			LEAD,
			fixture.now() - 5_000,
		);
		await fixture.store.mutate(ask.id, { kind: "claim" }, LEAD, fixture.now() - 4_000);
		const contracted = await fixture.store.mutate(
			ask.id,
			{
				kind: "contract",
				artifact: { record: "awaiting-approval.md" },
				goal: "An approval is queued",
				acceptance: "The round names it",
				scopeOut: "Nothing else",
				verify: "bun run check",
			},
			LEAD,
			fixture.now() - 3_000,
		);
		expect(contracted.ok).toBe(true);
		await fixture.board.command("lead");
		const lead = fixture.board.text();
		expect(lead).toContain("seat: s-flow");
		expect(lead).toContain("10m left");
		await fixture.board.team();
		expect(fixture.board.text()).toContain("unapproved (1)");
	});

	test("joins the team, writes the record and reports the notice, then leaves", async () => {
		await fixture.board.command("team", "join billing-core");
		expect(fixture.board.text()).toContain("team: on the team as billing-core");
		const joined = records(fixture);
		expect(joined.some((record) => record.id === SESSION_ID)).toBe(true);

		await fixture.board.command("team", "leave");
		expect(fixture.board.text()).toContain("is off the team");
		expect(records(fixture).some((record) => record.id === SESSION_ID)).toBe(false);
	});

	test("names the card facts the Team tab reads: an unsigned contract and a gone owner's card", async () => {
		const planned = await fixture.store.create(
			{ title: "Round invoice totals at the boundary", paths: ["src/billing/totals"], type: "feature", breaking: true },
			LEAD,
			fixture.now() - 90_000,
		);
		const claimed = await fixture.store.mutate(planned.id, { kind: "claim" }, LEAD, fixture.now() - 89_000);
		if (!claimed.ok) throw new Error(claimed.error);
		const contracted = await fixture.store.mutate(
			planned.id,
			{
				kind: "contract",
				artifact: { record: "~/.pi/agent/plans/8872d3adda0e/round-invoice-totals.md" },
				goal: "A total is rounded once",
				acceptance: "A two-line invoice totals to the cent",
				scopeOut: "No currency conversion",
				verify: "bun run check",
			},
			LEAD,
			fixture.now() - 88_000,
		);
		expect(contracted.ok).toBe(true);
		const orphan = await fixture.store.create(
			{ title: "Retry branches merge cleanly", paths: ["src/retry"] },
			LEAD,
			fixture.now() - 80_000,
		);
		const left = await fixture.store.mutate(
			orphan.id,
			{ kind: "claim" },
			{ id: "s-gone", label: "ops-gone" },
			fixture.now() - 79_000,
		);
		expect(left.ok).toBe(true);

		await fixture.board.command("team", "join");
		await fixture.board.showRecord(planned.id);
		expect(fixture.board.text()).toContain("approved: nobody yet");
		fixture.screen.press("\x1b");

		await fixture.board.team();
		const round = fixture.board.text();
		expect(round).toContain("ops-gone");
		expect(round).toContain("#7 plan");
		expect(round).toContain("unplanned (1): #7");
		expect(round).toContain("unapproved (1): #6");
	});
});
