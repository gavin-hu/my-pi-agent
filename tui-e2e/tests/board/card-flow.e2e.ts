/**
 * One card advancing through the real `card` tool and the keyboard `/board sign`, with the
 * rendered board/record frames following each lane and signature.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	CARDS,
	FLOW_CONTRACT,
	FLOW_OWNER,
	FLOW_PLAN,
	openTuiBoard,
	type TuiBoardFixture,
} from "../../fixtures/board.ts";

describe("the card lifecycle in the terminal", () => {
	let fixture: TuiBoardFixture;

	beforeEach(async () => {
		fixture = await openTuiBoard();
	});

	afterEach(async () => {
		await fixture?.close();
	});

	test("walks a card from backlog to done through the shipped gates", async () => {
		const board = fixture.board;
		const id = fixture.ids.flow;
		const ref = `#${id}`;

		await board.board();
		expect(board.text()).toContain(CARDS.flow);

		// claim: the pool's card becomes held work in plan
		await board.callCard({ action: "take", id });
		expect(board.text()).toContain(`${ref} plan`);
		expect(board.text()).toContain(CARDS.flow);

		// contract: the card stays in plan and its record shows the promise
		await board.callCard({
			action: "contract",
			id,
			path: fixture.planPath,
			goal: FLOW_CONTRACT.goal,
			acceptance: FLOW_CONTRACT.acceptance,
			scopeOut: FLOW_CONTRACT.scopeOut,
			verify: FLOW_CONTRACT.verify,
		});
		expect(board.text()).toContain(`${ref} plan`);
		expect(board.text()).toContain(CARDS.flow);
		await board.showRecord(id);
		expect(board.text()).toContain(`goal: ${FLOW_CONTRACT.goal}`);
		expect(board.text()).toContain(`acceptance: ${FLOW_CONTRACT.acceptance}`);
		expect(board.text()).toContain(`scope out: ${FLOW_CONTRACT.scopeOut}`);
		expect(board.text()).toContain("approved: nobody yet");
		fixture.screen.press("\x1b");

		// present/approve: the holder presents and the keyboard person signs
		await board.callCard({ action: "present", id });
		expect(board.text()).toContain(`${ref} plan`);
		expect(board.text()).toContain(CARDS.flow);
		await board.command("board", `sign ${id}`);
		expect(board.text()).toContain("contract approved");
		await board.showRecord(id);
		expect(board.text()).toContain(`${ref} execute`);
		expect(board.text()).toContain(CARDS.flow);
		expect(board.text()).toContain("approved: the person");
		fixture.screen.press("\x1b");

		// review: the holder presents the run and the keyboard person signs it
		await board.callCard({ action: "present", id });
		expect(board.text()).toContain(`${ref} execute`);
		await board.command("board", `sign ${id}`);
		expect(board.text()).toContain("spot-checked");
		await board.showRecord(id);
		expect(board.text()).toContain(`${ref} execute`);
		expect(board.text()).toContain("reviewed: the person");
		fixture.screen.press("\x1b");

		// done: the landing closes the card through the shipped store gate
		const held = await fixture.store.read(id);
		await fixture.mutate(
			id,
			{
				kind: "move",
				lane: "done",
				artifact: { record: held?.planPath ?? FLOW_PLAN },
				landed: { landing: { sha: "9a7d2e00000000000000000000000000000000000" } },
			},
			held?.owner ?? FLOW_OWNER,
		);
		await board.showRecord(id);
		expect(board.text()).toContain(`${ref} done`);
		expect(board.text()).toContain(CARDS.flow);
		expect(board.text()).toContain("reviewed: the person");
		expect(board.text()).toContain("landed: 9a7d2e0");
	});
});
