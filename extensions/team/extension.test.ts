/**
 * The factory: one tool, one command, no listener, and silence when the package
 * disables it.
 *
 * `team` is the extension that carries the bus dependency, so the property worth
 * pinning is that it registers without a bus being present — the dependency is a
 * nested tool call that fails with a message, never a start-up requirement.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import { stubSession } from "../../test/helpers/board.ts";
import { writeJoinedRecord } from "../../test/helpers/bus.ts";
import { TEAMMATE_CHANNEL } from "../../lib/host/events.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { tempDir, withEnv } from "../../test/helpers/env.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import team from "./index.ts";

/**
 * The environment every test here wants: the empty disable list, so the factory
 * registers.
 */
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("the team extension", () => {
	test("registers one command, no tool, and opens nothing", async () => {
		await withEnv(ENABLED, () => {
			const fake = createFakePi();
			team(fake.pi, { session: stubSession() });
			// A handoff is `card hand`, a question is `session send`, and the seat is `board seat`: the
			// round needs no verb of its own, so a second tool over the same cards cannot drift from them.
			expect(fake.tools.size).toBe(0);
			// `/team` prints the round; the store and the bus are read when it runs, not now.
			expect([...fake.commands.keys()]).toEqual(["team"]);
		});
	});

	test("registers nothing when the package disabled it", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "team" }, () => {
			const fake = createFakePi();
			team(fake.pi, { session: stubSession() });
			expect(fake.tools.size).toBe(0);
			expect(fake.commands.size).toBe(0);
		});
	});

	/**
	 * What a turn start still owns: the bar's word for this transcript.
	 *
	 * The tool list is no longer this entry's business — `board` and `card` are offered by the extension
	 * that owns the cards — so what is left is the name a footer draws, and the fact that a turn with no
	 * bus says nothing at all.
	 */
	describe("the word a turn announces", () => {
		const NOW = 50_000;

		/** A session whose bus directory is a temp dir a case can put a record in. */
		function onBus(): { session: BoardSession; dir: string } {
			const dir = temps.track(tempDir("pi-team-gate-"));
			const readThisRoster = async () => {
				const { readRoster } = await import("../../lib/session/roster.ts");
				return readRoster(dir);
			};
			return {
				session: {
					...stubSession(),
					now: () => NOW,
					busDir: async () => dir,
					roster: readThisRoster,
					ownRoster: readThisRoster,
				},
				dir,
			};
		}

		/** One turn start, as the host runs it: every handler, in order. */
		async function turn(fake: ReturnType<typeof createFakePi>, ctx: unknown): Promise<void> {
			for (const handler of fake.handlers.get("before_agent_start") ?? []) await handler({}, ctx);
		}

		/** A team entry whose bus is loaded: the `session` tool is how `busLoaded` knows. */
		function busEntry(session: BoardSession) {
			const fake = createFakePi();
			// `busLoaded` reads the host's tool list, so a loaded bus is declared there rather than
			// registered: this extension registers no tool at all, which is what the case asserts after.
			fake.pi.allTools = [{ name: "session" }];
			team(fake.pi, { session });
			return fake;
		}

		test("names the session the record carries, and activates no tool", async () => {
			await withEnv(ENABLED, async () => {
				const bus = onBus();
				await writeJoinedRecord(bus.dir, { id: "s-lead", label: "billing-lead", lastSeen: NOW });
				const fake = busEntry(bus.session);
				const { ctx } = fakeCtx({ sessionId: "s-lead" });
				const heard: unknown[] = [];
				fake.pi.events.on(TEAMMATE_CHANNEL, (event: unknown) => heard.push(event));
				await turn(fake, ctx);
				expect(heard).toHaveLength(1);
				// Nothing this extension registers: the announcements are a bar's fact, not a tool's.
				expect(fake.tools.size).toBe(0);
			});
		});

		test("says nothing for a session on no team", async () => {
			await withEnv(ENABLED, async () => {
				const fake = createFakePi();
				team(fake.pi, { session: stubSession() });
				const heard: unknown[] = [];
				fake.pi.events.on(TEAMMATE_CHANNEL, (event: unknown) => heard.push(event));
				await turn(fake, fakeCtx().ctx);
				await turn(fake, fakeCtx().ctx);
				// A turn on no team announces nothing *named*: the off event a bar clears its chip with is
				// the whole of what it may hear, and a name is what this case is about.
				expect((heard as Array<{ name?: string }>).filter((event) => event.name !== undefined)).toEqual([]);
			});
		});
	});
});
