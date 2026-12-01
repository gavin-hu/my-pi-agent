/**
 * The name `/team join` leaves: a refused retirement, a taked-over word, and the lead's two verbs.
 *
 * `join.test.ts` owns the words a person types and the line they read; this suite owns what those
 * words decide — a name on a record, the live set that decides between two claims, and the two
 * decisions a person makes about a name, which are the only thing about it that outlives a session.
 * The harness is `test/helpers/team-join.ts`, so the two suites cannot drift about what a fake join is.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readNames } from "../../lib/workflow/team-retired.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { withAgentDir } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { fakeDeliver, fakeTeam, heldName, joinCommand, retiredName } from "../../test/helpers/team-join.ts";
import { TEAM_USAGE } from "./commands.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_760_000_000_000;

describe("/team join's name", () => {
	test("refuses a name a person retired, naming the reason and who to ask", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			const { team, inputs } = fakeTeam(board);
			const command = joinCommand(board, team);
			await retiredName(board, "billing-core", "left after #1005", "gavin", NOW);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join billing-core", ctx);
			// Nothing was written: the name is refused before the bus is asked.
			expect(inputs).toEqual([]);
			expect(notifications.at(-1)).toBe(
				'team: not on the team — the label "billing-core" is retired (left after #1005) — ask gavin to lift it.',
			);
		});
	});

	test("takes a name a live peer wears, in one write, and tells the peer it lost it", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			await heldName(board, "billing-core", "tom", NOW);
			const { team, inputs } = fakeTeam(board);
			const sent: Array<{ to: string; text: string }> = [];
			const command = joinCommand(board, team, {}, { deliver: fakeDeliver(sent) });
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join billing-core --take", ctx);
			expect(inputs).toEqual([{ wake: true, details: { team: { name: "billing-core" } } }]);
			expect(sent.map((each) => each.to)).toEqual(["s-tom"]);
			expect(sent[0]?.text).toContain('took the label "billing-core"');
			expect(notifications.at(-1)).toContain("Took it from billing-core, who was told.");
		});
	});

	test("leaves a name a live peer wears alone without --take", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			await heldName(board, "billing-core", "tom", NOW);
			const { team, inputs } = fakeTeam(board);
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join billing-core", ctx);
			expect(inputs).toEqual([]);
			expect(notifications.at(-1)).toBe(
				'team: not on the team — the label "billing-core" is worn by s-tom; `--take` takes it, and that session is told.',
			);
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
		const command = joinCommand(board, fakeTeam(board).team);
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

	test("the seat records a retirement in the team's own file, and lifting it frees the name", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			const command = joinCommand(board, fakeTeam(board).team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			const store = await board.runtime.store(board.cwd);
			// The seat is the lease's, and this session holds it: `takeSeatFor` writes the record `/lead` writes.
			const { takeSeatFor } = await import("../../test/helpers/board.ts");
			await takeSeatFor(board);
			await command.handler("retire billing-core --because left --ask gavin", ctx);
			expect(notifications.at(-1)).toBe(
				"team: retired billing-core — `/team join billing-core` refuses until a lead lifts it.",
			);
			expect(await readNames(store.dir)).toEqual({
				kind: "names",
				names: { v: 1, retired: { "billing-core": { why: "left", ask: "gavin", at: board.now } } },
			});
			await command.handler("lift billing-core", ctx);
			expect(notifications.at(-1)).toBe("team: lifted billing-core — the label is joinable again.");
			expect(await readNames(store.dir)).toEqual({ kind: "names", names: { v: 1, retired: {} } });
		});
	});
});
