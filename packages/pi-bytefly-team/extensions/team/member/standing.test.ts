/**
 * The name `/team join` leaves: a refused retirement, a taked-over word, and the lead's two verbs.
 *
 * `join.test.ts` owns the words a person types and the line they read; this suite owns what those
 * words decide — a name on a record, the live set that decides between two claims, and the two
 * decisions a person makes about a name, which are the only thing about it that outlives a session.
 * The harness is `packages/pi-bytefly-team/fixtures/team-join.ts`, so the two suites cannot drift about what a fake join is.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ensureHostIdentity } from "@gavin-hu/pi-bytefly/lib/record/session/hosts.ts";
import { boardHarness } from "../../../fixtures/board.ts";
import { writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { withAgentDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { fakeDeliver, fakeTeam, heldName, joinCommand, retiredName } from "../../../fixtures/team-join.ts";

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
				'team: not on the team — the label "billing-core" is retired (left after #1005) — only gavin can free it.',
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

describe("a name a person retired", () => {
	test("is still refused, though no word retires one any more", async () => {
		// The verbs are gone: a name is retired in `<board>/team.json` by hand now. The record is still read
		// when a join picks a name, so a retirement an older release wrote keeps its name barred — and this
		// is the case that says so if the read path is ever swept away with the doors.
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
				'team: not on the team — the label "billing-core" is retired (left after #1005) — only gavin can free it.',
			);
		});
	});
});

describe("a name whose only holder has stopped", () => {
	test("is free for a bare join, because a name dies with its row", async () => {
		// The pool is `namePool`'s `worn`: the records that still wear a name. A read that names no
		// machine cannot judge a local pid, so the dead holder counted as a wearer and the name it held
		// was never offered — a join refused against a row with no session behind it.
		const agentDir = temps.track(tempDir("pi-agent-host-"));
		const host = (await ensureHostIdentity(agentDir)).id;
		const board = boardHarness({ now: NOW, track: temps.track, agentDir, teammates: ["ada"] });
		writeBusRecord(await board.runtime.busDir(board.cwd), {
			id: "s-ada",
			label: "ada",
			lastSeen: NOW,
			pid: 999_999_999,
			host,
			details: { team: { name: "ada" } },
		});
		const { team, inputs } = fakeTeam(board);
		const command = joinCommand(board, team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join", ctx);
		// The join was asked for the name the dead row wore, and landed on it.
		expect(inputs).toHaveLength(1);
		expect(notifications.at(-1)).toContain("on the team as ada");
	});
});
