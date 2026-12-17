/**
 * The board in a headless `pi-tui` frame, driven through the real extension commands and tools.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CARDS, FLOW_CONTRACT, LEAD, openTuiBoard, type TuiBoardFixture } from "../../fixtures/board.ts";

describe("the terminal board", () => {
	let fixture: TuiBoardFixture;

	beforeEach(async () => {
		fixture = await openTuiBoard();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("draws each lane with the seeded cards", async () => {
		await fixture.board.board();
		let frame = fixture.board.text();
		expect(frame).toContain("Backlog");
		expect(frame).toContain(CARDS.flow);
		expect(frame).toContain(CARDS.backlog);
		expect(frame).toContain("Execute");
		expect(frame).toContain(CARDS.working);

		await fixture.board.team();
		frame = fixture.board.text();
		expect(frame).toContain("done");

		await fixture.board.callCard({ action: "list" }, { expanded: true });
		frame = fixture.board.text();
		expect(frame).toContain(CARDS.flow);
		expect(frame).toContain(CARDS.backlog);
		expect(frame).toContain(CARDS.working);
	});

	test("opens a card's record and closes it", async () => {
		await fixture.board.showRecord(fixture.ids.working);
		let frame = fixture.board.text();
		expect(frame).toContain(CARDS.working);
		expect(frame).toContain("goal: A webhook order is stored once");
		expect(frame).toContain("acceptance: A retried delivery leaves one order");
		expect(frame).toContain(`verify: ${FLOW_CONTRACT.verify}`);
		expect(frame).toContain("approved: the person");

		fixture.screen.press("\x1b");
		frame = fixture.board.text();
		expect(frame).not.toContain("goal: A webhook order is stored once");
	});

	test("shows a new card written to the store", async () => {
		await fixture.board.board();
		expect(fixture.board.text()).not.toContain("Add CSV totals");

		await fixture.store.create(
			{ title: "Add CSV totals", paths: ["src/reports/totals"] },
			LEAD,
			fixture.tick(),
		);
		await fixture.board.board();
		expect(fixture.board.text()).toContain("Add CSV totals");
	});
});
