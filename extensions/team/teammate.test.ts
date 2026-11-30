/**
 * The teammate a session holds, as the bar is told — `TEAMMATE_CHANNEL`.
 *
 * The name belongs to the slot (card #1057), so the team is the only layer that can answer what a
 * transcript is called: the bus has an address and Pi has a title, and a footer that drew either as
 * a teammate would be reading one layer's word as another's. A turn is where the answer is
 * published, because it is where the tool list already asks the bus.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/env.ts";
import { TEAMMATE_CHANNEL, type TeammateEvent } from "../../lib/events.ts";
import { standingFile, STANDING_VERSION, type Standing } from "../../lib/workflow/standing.ts";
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

/** A slot written the way the standing door writes one. */
async function holdSlot(board: ReturnType<typeof boardHarness>, name: string, id: string, label: string) {
	const store = await board.runtime.store(board.cwd);
	const standing: Standing = {
		v: STANDING_VERSION,
		label: name,
		kind: "teammate",
		grants: [],
		holder: { id, label },
		since: NOW,
		lastSeen: NOW,
	};
	await Bun.write(standingFile(store.dir, name), JSON.stringify(standing));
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
	test("is published at a turn, from the slot that holds it", async () => {
		await withEnv(ENABLED, async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			writeBusRecord(await board.runtime.busDir(board.cwd), { id: "s-lead", label: "profile-7", lastSeen: NOW });
			await holdSlot(board, "billing-core", "s-lead", "profile-7");
			const fake = entry(board);
			const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });

			expect(await turn(fake, ctx)).toEqual([{ id: "s-lead", name: "billing-core" }]);
		});
	});

	test("says nothing for a session no slot holds, so the bar draws no chip", async () => {
		await withEnv(ENABLED, async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			writeBusRecord(await board.runtime.busDir(board.cwd), { id: "s-lead", label: "profile-7", lastSeen: NOW });
			// A slot another session holds is no name for this one: the id is what a slot is read by.
			await holdSlot(board, "billing-core", "s-other", "ops-helper");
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
			await holdSlot(board, "billing-core", "s-lead", "profile-7");
			await turn(fake, ctx);
			await turn(fake, ctx);
			// The bar asks its one string every frame, so a publisher that emitted the same name again
			// would make a footer re-render for nothing.
			expect(published).toEqual([{ id: "s-lead" }, { id: "s-lead", name: "billing-core" }]);
		});
	});
});
