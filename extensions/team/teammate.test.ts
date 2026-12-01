/**
 * The teammate a session holds, as the bar is told — `TEAMMATE_CHANNEL`.
 *
 * The name belongs to the team (card #1057), and since #1099 it rides the session's own record — so the
 * team reads one row to answer what a transcript is called, rather than a directory of slots. A turn is
 * where the answer is published, because it is where the tool list already asks the bus.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import { TEAMMATE_CHANNEL, type TeammateEvent } from "../../lib/host/events.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { writeBusRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { withEnv } from "../../test/helpers/env.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import team from "./index.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 50_000;
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

/** The name on a session's record, written the way a join writes it. */
async function nameSession(
	board: ReturnType<typeof boardHarness>,
	name: string,
	id: string,
	label: string,
): Promise<void> {
	writeBusRecord(await board.runtime.busDir(board.cwd), {
		id,
		label,
		lastSeen: NOW,
		details: { team: { name } },
	});
}

/** The team's entry over one board, with the `session` tool present so the bus counts as loaded. */
function entry(board: ReturnType<typeof boardHarness>) {
	const fake = createFakePi();
	fake.pi.registerTool({ name: "session" });
	team(fake.pi, { session: board.runtime });
	return fake;
}

/** One turn start, as the host runs it, with every name the team published collected. */
async function turn(fake: ReturnType<typeof createFakePi>, ctx: unknown): Promise<TeammateEvent[]> {
	const published: TeammateEvent[] = [];
	fake.pi.events.on(TEAMMATE_CHANNEL, (event: unknown) => published.push(event as TeammateEvent));
	for (const handler of fake.handlers.get("before_agent_start") ?? []) await handler({}, ctx);
	return published;
}

describe("the teammate a session holds", () => {
	test("is published at a turn, from the record that carries it", async () => {
		await withEnv(ENABLED, async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			await nameSession(board, "billing-core", "s-lead", "billing-core");
			const fake = entry(board);
			const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });

			expect(await turn(fake, ctx)).toEqual([{ id: "s-lead", name: "billing-core" }]);
		});
	});

	test("says nothing for a session no record names, so the bar draws no chip", async () => {
		await withEnv(ENABLED, async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			writeBusRecord(await board.runtime.busDir(board.cwd), { id: "s-lead", label: "profile-7", lastSeen: NOW });
			// A name another record carries is no name for this one: the id is what a row is read by.
			await nameSession(board, "billing-core", "s-other", "billing-core");
			const fake = entry(board);
			const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });

			expect(await turn(fake, ctx)).toEqual([{ id: "s-lead" }]);
		});
	});

	test("announces a change once, and repeats nothing on a turn that changed none", async () => {
		await withEnv(ENABLED, async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			writeBusRecord(await board.runtime.busDir(board.cwd), { id: "s-lead", label: "profile-7", lastSeen: NOW });
			const fake = entry(board);
			const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			const published: TeammateEvent[] = [];
			fake.pi.events.on(TEAMMATE_CHANNEL, (event: unknown) => published.push(event as TeammateEvent));

			await turn(fake, ctx);
			expect(published).toEqual([{ id: "s-lead" }]);
			await nameSession(board, "billing-core", "s-lead", "billing-core");
			await turn(fake, ctx);
			await turn(fake, ctx);
			// The bar asks its one string every frame, so a publisher that emitted the same name again
			// would make a footer re-render for nothing.
			expect(published).toEqual([{ id: "s-lead" }, { id: "s-lead", name: "billing-core" }]);
		});
	});
});
