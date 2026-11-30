/**
 * The slot `/team join` leaves: a refused retirement, a taked-over holder, and the lead's two verbs.
 *
 * `join.test.ts` owns the words a person types and the line they read; this suite owns what those
 * words write into the board's store — one file per label, the roster's liveness read over it, and
 * the two decisions a person makes about a name. The harness is `test/helpers/team-join.ts`, so the
 * two suites cannot drift about what a fake join is.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardHarness } from "../../test/helpers/board.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { withAgentDir } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { fakeDeliver, fakeTeam, heldLabels, heldSlot, joinCommand, retiredSlot } from "../../test/helpers/team-join.ts";
import { TEAM_USAGE } from "./commands.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_760_000_000_000;

describe("/team join's slot", () => {
	test("refuses a label a person retired, naming the reason and who to ask", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			const { team, labels } = fakeTeam();
			const command = joinCommand(board, team);
			await retiredSlot(board, "billing-core", "left after #1005", "gavin", NOW);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join billing-core", ctx);
			// Nothing was renamed: the slot is refused before the bus is asked.
			expect(labels).toEqual([]);
			expect(notifications.at(-1)).toBe(
				'team: not on the team — the label "billing-core" is retired (left after #1005) — ask gavin to lift it.',
			);
		});
	});

	test("takes a label a live peer holds, in one write, and tells the peer it lost it", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			await heldLabels(board, ["tom"], NOW);
			await heldSlot(board, "billing-core", "tom", NOW);
			const { team } = fakeTeam();
			const sent: Array<{ to: string; text: string }> = [];
			const command = joinCommand(board, team, {}, { deliver: fakeDeliver(sent) });
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join billing-core --take", ctx);
			expect(sent.map((each) => each.to)).toEqual(["tom"]);
			expect(sent[0]?.text).toContain('took the label "billing-core"');
			expect(notifications.at(-1)).toContain("Took it from tom, who was told.");
		});
	});

	test("leaves a label a live peer holds alone without --take", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			await heldLabels(board, ["tom"], NOW);
			await heldSlot(board, "billing-core", "tom", NOW);
			const { team, labels } = fakeTeam();
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join billing-core", ctx);
			expect(labels).toEqual([]);
			expect(notifications.at(-1)).toContain("is held by tom (live); `--take` replaces it");
		});
	});
});

describe("the lead's two verbs", () => {
	test("retire and lift are words of their own in the usage a typo prints", async () => {
		expect(TEAM_USAGE).toContain("/team retire <label>");
		expect(TEAM_USAGE).toContain("/team lift <label>");
	});

	test("a session that does not hold the seat cannot retire or lift", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const command = joinCommand(board, fakeTeam().team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler('retire billing-core --because "left" --ask gavin', ctx);
		expect(notifications.at(-1)).toBe(
			"team: not retired — this session does not hold the seat — `/board` or `team seat take` first.",
		);
		await command.handler("lift billing-core", ctx);
		expect(notifications.at(-1)).toBe(
			"team: not lifted — this session does not hold the seat — `/board` or `team seat take` first.",
		);
	});
});
