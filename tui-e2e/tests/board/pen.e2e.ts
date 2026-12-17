/**
 * The person's pen on a card in the terminal: `/board hold` parks it with the reason on the record,
 * `/board lift` returns it to the lane its own facts derive, and `/next` refuses while this session
 * still holds a card in plan or execute.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CARDS, openTuiBoard, type TuiBoardFixture } from "../../fixtures/board.ts";

describe("the person's pen on the terminal board", () => {
	let fixture: TuiBoardFixture;

	beforeEach(async () => {
		fixture = await openTuiBoard();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("holds a card with the person's reason and lifts it back to its derived lane", async () => {
		const board = fixture.board;
		const id = fixture.ids.flow;
		const why = "waiting on legal";
		await board.callCard({ action: "take", id });

		const held = await board.hold(id, why);
		expect(held.notices.at(-1)?.message).toContain(`board: #${id} is held`);
		expect(board.text()).toContain(`board: #${id} is held`);

		await board.showRecord(id);
		let frame = board.text();
		expect(frame).toContain(`#${id} blocked`);
		expect(frame).toContain(CARDS.flow);
		expect(frame).toContain(`blocked: ${why}`);
		board.closeRecord();

		const lifted = await board.lift(id);
		expect(lifted.notices.at(-1)?.message).toContain(`board: #${id} is lifted — back in plan.`);
		expect(board.text()).toContain(`board: #${id} is lifted — back in plan.`);

		await board.showRecord(id);
		frame = board.text();
		expect(frame).toContain(`#${id} plan`);
		expect(frame).toContain(CARDS.flow);
		expect(frame).not.toContain(`blocked: ${why}`);
	});

	test("/next refuses while this session holds a card in plan", async () => {
		const board = fixture.board;
		const id = fixture.ids.flow;

		await board.callCard({ action: "take", id });
		await board.next();

		const frame = board.text();
		expect(frame).toContain(`next: #${id} in plan is still yours`);
		expect(frame).toContain(`card release ${id}`);
	});
});
