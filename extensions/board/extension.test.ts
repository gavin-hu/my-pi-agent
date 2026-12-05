/**
 * The factory: what it registers, what it refuses to register, and what a shutdown
 * closes.
 *
 * The two properties that matter are that it registers without a session (a tool and
 * a command, no listener, no socket), and that `PI_DISABLED_EXTENSIONS` still stops it.
 */

import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/kernel/host/env.ts";
import { PLAN_MODE_ENTRY_TYPE } from "../../lib/kernel/host/mode-state.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/surface/tui/glyphs.ts";
import type { BoardSession } from "./domain/session.ts";
import { stubSession } from "../../test/helpers/board.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { tempDir, withEnv } from "../../test/helpers/env.ts";
import { takeSeat } from "./domain/seat-lease.ts";
import { JOIN_DOORS } from "./domain/join.ts";
import { doorContext, MAX_CONTEXT_CHARS } from "./board-context.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import board from "./index.ts";
import type { BoardPage, PageStart } from "./page.ts";

/** What `/board` answers from `start`, and what `status` says. */
interface StubPageOptions {
	started?: PageStart;
	running?: boolean;
}

/** A page that records its lifecycle. */
function stubPage(calls: string[], options: StubPageOptions = {}): BoardPage {
	const seat = { port: 1, url: "http://127.0.0.1:1/", repo: "my-pi-agent", where: "x" };
	const served: PageStart = options.started ?? { kind: "served", ...seat };
	return {
		start: async () => {
			calls.push("start");
			return served;
		},
		stop: async () => {
			calls.push("stop");
			return true;
		},
		status: async () => (options.running === true ? { running: true, ...seat } : { running: false }),
		dropStale: async () => "gone",
		closeAll: async () => {
			calls.push("closeAll");
		},
	};
}

/** The clock these cases are judged against, and the name the stub session answers to. */
const NOW = 50_000;
const LABEL = "billing-lead";
/** The id this stub's host reports: a lease records one, and the word a line prints is derived from it. */
const MY_ID = "s-billing-lead";

/**
 * A session with a board of its own, and the one call that takes the seat in it.
 *
 * The mode is a lease in the store now, so a case that wants a seat writes the record `/lead`
 * would: the branch entry alone narrows nothing. No page is involved any more — the page is a view
 * and decides nothing (#1065).
 */
function seatSession(): BoardSession & { seat(): Promise<void> } {
	const dir = temps.track(tempDir("pi-seat-"));
	const board = { dir, lockDir: join(dir, "presence") };
	return {
		...stubSession({ board, now: NOW }),
		// The record is an id, so this stub's host reports one — the word for it is resolved at print, and
		// the seat it holds is compared by the id alone.
		who: async () => ({ id: MY_ID, name: LABEL }),
		// The seat is a role over a member (#1133): a lease whose holder is on no team is stood down, so
		// every case that wants a seat says this session is on the team.
		ownRoster: async () => [{ id: MY_ID, label: LABEL, mode: "tui", startedAt: NOW - 1_000, lastSeen: NOW, mail: 0 }],
		seat: async () => {
			const taken = await takeSeat({ ...board, now: NOW, holder: { id: MY_ID } });
			if (!taken.ok) throw new Error(taken.refusal.kind);
		},
	};
}

/** The entry a planning branch carries — the one thing a branch still decides — and the call a guard case makes. */
const PLANNING = [{ type: "custom", customType: PLAN_MODE_ENTRY_TYPE, data: { enabled: true } }];
const CALL = { toolName: "write", input: { path: "a.md", content: "x" } };

/**
 * The environment every test here wants: the empty disable list, so the factory
 * registers.
 */
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("the board extension", () => {
	test("registers the two tools and the three commands, and starts nothing", async () => {
		await withEnv(ENABLED, () => {
			const fake = createFakePi();
			const calls: string[] = [];
			board(fake.pi, { session: stubSession(), page: stubPage(calls) });
			expect([...fake.tools.keys()]).toEqual(["board", "card"]);
			// Three doors onto one record: the page, the mode, and the round over it (#1182).
			expect([...fake.commands.keys()]).toEqual(["team", "board", "lead"]);
			expect(calls).toEqual([]);
		});
	});

	test("closes the page on session shutdown", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			const calls: string[] = [];
			board(fake.pi, { session: stubSession(), page: stubPage(calls) });
			const handlers = fake.handlers.get("session_shutdown") ?? [];
			const { ctx } = fakeCtx();
			for (const handler of handlers) await handler({}, ctx);
			expect(calls).toEqual(["closeAll"]);
		});
	});

	/**
	 * The seat refuses nothing, as the guard a tool call actually meets (#1173). Every case drives the
	 * real handler rather than `isEnabled()`: the defect this replaced was the two disagreeing, and a
	 * seat that narrows nothing has to leave this handler silent for a call a hidden `bash` would have
	 * lost.
	 */
	test("refuses nothing for the seat, and the card's lane is the only gate", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			board(fake.pi, { session, page: stubPage([]) });
			const [guard] = fake.handlers.get("tool_call") ?? [];
			if (guard === undefined) throw new Error("the factory registered no tool guard");

			// No lease, and no card: the member is owed the write that gives it one — and the tool is
			// still offered, which is the whole difference from the removal this replaced.
			expect((await guard(CALL, fakeCtx({ sessionId: MY_ID }).ctx))?.reason).toContain("no card of yours is open");

			// The lease taken: the seat is a licence, and it holds no card, so the same call runs.
			await session.seat();
			expect(await guard(CALL, fakeCtx({ sessionId: MY_ID }).ctx)).toBeUndefined();

			// Planning is the mode that refuses, and it words its own sentence.
			expect(await guard(CALL, fakeCtx({ branch: PLANNING, sessionId: MY_ID }).ctx)).toBeUndefined();
		});
	});

	test("`/lead drop` gives the lease back and moves no tool", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			await session.seat();
			board(fake.pi, { session, page: stubPage([]) });
			const [guard] = fake.handlers.get("tool_call") ?? [];
			const command = fake.commands.get("lead");
			if (guard === undefined || command === undefined) throw new Error("the factory registered no doors");

			// Armed: this session holds the lease, and no call is refused for it — the seat holds no card,
			// so the member's no-card sentence is the one it is spared.
			expect(await guard(CALL, fakeCtx({ sessionId: MY_ID }).ctx)).toBeUndefined();

			// The seat's own door, typed in the session: the record goes, nothing is written to the
			// branch, and the very next call is a member's — owed the card, not a hidden tool.
			const made = fakeCtx({ sessionId: MY_ID });
			await command.handler("drop", made.ctx);
			expect(made.notifications.at(-1)).toContain("given back");
			expect((await guard(CALL, fakeCtx({ sessionId: MY_ID }).ctx))?.reason).toContain("no card of yours is open");
			expect(fake.entries).toEqual([]);
		});
	});

	test("a page that closes itself leaves the lease alone", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			await session.seat();
			board(fake.pi, { session, page: stubPage([]) });
			const [guard] = fake.handlers.get("tool_call") ?? [];
			const [turn] = fake.handlers.get("before_agent_start") ?? [];
			if (guard === undefined || turn === undefined) throw new Error("the factory registered no doors");
			const { ctx } = fakeCtx({ sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toBeUndefined();

			// The page closes itself (the idle grace) and nobody tells the session: the page is a view,
			// so the turn still finds the seat where it was.
			await turn({}, ctx);
			expect(await guard(CALL, ctx)).toBeUndefined();
			expect(ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead` });
		});
	});

	test("a /tree that lands on another branch keeps the seat the store holds", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			await session.seat();
			board(fake.pi, { session, page: stubPage([]) });
			const [guard] = fake.handlers.get("tool_call") ?? [];
			const [tree] = fake.handlers.get("session_tree") ?? [];
			if (guard === undefined || tree === undefined) throw new Error("the factory registered no doors");
			const branch: unknown[] = [];
			const { ctx } = fakeCtx({ branch, sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toBeUndefined();

			// The branch it lands on says nothing about the seat. The lease is the store's and the only
			// read, so the seat stays with no write to repair.
			branch.splice(0);
			await tree({}, ctx);
			expect(await guard(CALL, ctx)).toBeUndefined();
			expect(ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead` });
		});
	});

	test("/board close ends the page and leaves the seat alone", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			await session.seat();
			const calls: string[] = [];
			board(fake.pi, { session, page: stubPage(calls, { running: true }) });
			const [guard] = fake.handlers.get("tool_call") ?? [];
			const command = fake.commands.get("board");
			if (guard === undefined || command === undefined) throw new Error("the factory registered no doors");
			const { ctx, notifications } = fakeCtx({ sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toBeUndefined();

			await command.handler("close", ctx);
			expect(calls).toContain("stop");
			expect(notifications.at(-1)).toBe("board: the page is closed");
			// The page is the page: closing it is not the mode's move, and `/lead` is the door that is.
			expect(await guard(CALL, ctx)).toBeUndefined();
		});
	});

	test("an attached /board open leaves the seat this session holds", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			await session.seat();
			board(fake.pi, {
				session,
				page: stubPage([], {
					started: {
						kind: "attached",
						port: 2,
						url: "http://127.0.0.1:2/",
						repo: "my-pi-agent",
						where: "x",
					},
				}),
			});
			const [guard] = fake.handlers.get("tool_call") ?? [];
			const command = fake.commands.get("board");
			if (guard === undefined || command === undefined) throw new Error("the factory registered no doors");
			const { ctx, notifications } = fakeCtx({ sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toBeUndefined();

			await command.handler("open", ctx);
			expect(notifications.at(-1)).toContain("viewing");
			// The page is somebody else's; the seat is not, and nothing about it moved.
			expect(await guard(CALL, ctx)).toBeUndefined();
		});
	});

	/**
	 * The tool a session is offered, which is the team's own question asked at a turn start.
	 *
	 * The default double reads no bus, so the solo board is the case these helpers start from; a case
	 * about membership hands in a roster that holds this session, or one that does not.
	 */
	describe("the tool a session is offered", () => {
		/** A session whose roster is the one a case names, with a clock its records are judged by. */
		function onClock(
			records: Array<{ id: string; label: string; lastSeen: number }>,
			board?: { dir: string; lockDir: string },
		): BoardSession {
			const recordsOf = async () => records.map((record) => ({ ...record, mode: "tui", mail: 0 }));
			return {
				...stubSession(board === undefined ? { now: NOW } : { board, now: NOW }),
				now: () => NOW,
				// Both, because membership asks the host-named read: a double that answered only `roster`
				// would be read through the stub's own refusal and look like a session off the team.
				roster: recordsOf,
				ownRoster: recordsOf,
			};
		}

		/** One turn start, as the host runs it, with the message its last handler returned. */
		async function turn(fake: ReturnType<typeof createFakePi>, ctx: unknown): Promise<{ content: string } | undefined> {
			let message: { content: string } | undefined;
			for (const handler of fake.handlers.get("before_agent_start") ?? []) {
				message = ((await handler({}, ctx)) as { message: { content: string } } | undefined)?.message;
			}
			return message;
		}

		/** A board whose bus is loaded: the `session` tool is the one way `busLoaded` knows. */
		function busBoard(session: BoardSession) {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			fake.pi.registerTool({ name: "session" });
			board(fake.pi, { session, page: stubPage([]) });
			return fake;
		}

		test("is offered only once a turn finds this session on the team", async () => {
			await withEnv(ENABLED, async () => {
				const { ctx } = fakeCtx({ sessionId: "s-lead" });
				const cold = busBoard(onClock([]));
				await turn(cold, ctx);
				expect(cold.pi.getActiveTools()).not.toContain("board");

				const joined = busBoard(onClock([{ id: "s-lead", label: "billing-lead", lastSeen: NOW }]));
				await turn(joined, ctx);
				expect(joined.pi.getActiveTools()).toContain("board");
			});
		});

		test("is withdrawn the turn after the record goes, and comes back when it does", async () => {
			await withEnv(ENABLED, async () => {
				const records: Array<{ id: string; label: string; lastSeen: number }> = [
					{ id: "s-lead", label: "billing-lead", lastSeen: NOW },
				];
				const fake = busBoard(onClock(records));
				const { ctx } = fakeCtx({ sessionId: "s-lead" });
				await turn(fake, ctx);
				expect(fake.pi.getActiveTools()).toContain("board");
				// A peer's `/team leave` on this id, or a record the heartbeat pruned.
				records.length = 0;
				await turn(fake, ctx);
				expect(fake.pi.getActiveTools()).not.toContain("board");
			});
		});

		test("is offered with no bus loaded, because a solo board is still a work list", async () => {
			await withEnv(ENABLED, async () => {
				const fake = createFakePi();

				board(fake.pi, { session: stubSession(), page: stubPage([]) });
				await turn(fake, fakeCtx().ctx);
				expect(fake.pi.getActiveTools()).toContain("board");
			});
		});

		test("draws the door every turn while this session is on no team", async () => {
			await withEnv(ENABLED, async () => {
				const fake = busBoard(onClock([]));
				const { ctx } = fakeCtx({ sessionId: "s-lead" });
				// Twice on one session: the door does not spend the latch the card line sets.
				expect((await turn(fake, ctx))?.content).toContain("/team join");
				expect((await turn(fake, ctx))?.content).toContain("/team join");
			});
		});

		test("draws it nowhere once the session is on the team, or when the bus keeps the tool", async () => {
			await withEnv(ENABLED, async () => {
				// A member holds nothing here, so there is no line at all — and no door either.
				const joined = busBoard(onClock([{ id: "s-lead", label: "billing-lead", lastSeen: NOW }]));
				expect(await turn(joined, fakeCtx({ sessionId: "s-lead" }).ctx)).toBeUndefined();
				// No bus: `solo` keeps the tool, so there is no door to draw.
				const solo = createFakePi();
				board(solo.pi, { session: stubSession(), page: stubPage([]) });
				expect(await turn(solo, fakeCtx().ctx)).toBeUndefined();
			});
		});
	});

	/**
	 * The membership gate (#1252): `/lead` is refused before a word runs, for every word but `drop`.
	 *
	 * The factory is driven rather than `runLead`, because the sentences are `index.ts`'s: which cause a
	 * session is told about, and that a refused call writes nothing, are the wiring's facts.
	 */
	describe("`/lead` before the team", () => {
		/** A session on no team: the bus is loaded, and no record answers for this id. */
		function offTeam(records: Array<{ id: string; label: string; lastSeen: number }> = []) {
			const fake = createFakePi();
			// A loaded bus, so the gate's first question has an answer.
			fake.pi.registerTool({ name: "session" });
			const session: BoardSession = {
				...stubSession({ now: NOW }),
				now: () => NOW,
				// No bus reads anything here: the gate asks the roster, and the roster is the case's.
				roster: async () => records.map((record) => ({ ...record, mode: "tui", mail: 0 })),
				ownRoster: async () => records.map((record) => ({ ...record, mode: "tui", mail: 0 })),
			};
			board(fake.pi, { session, page: stubPage([]) });
			const command = fake.commands.get("lead");
			if (command === undefined) throw new Error("the factory registered no lead door");
			return { fake, command };
		}

		test("answers the join door for every word but `drop`, and writes nothing", async () => {
			await withEnv(ENABLED, async () => {
				const { fake, command } = offTeam();
				for (const words of ["", "take", "steal", "hand kate"]) {
					const made = fakeCtx({ sessionId: MY_ID });
					await command.handler(words, made.ctx);
					expect(made.notifications.at(-1)).toContain("not on the team");
					expect(made.notifications.at(-1)).toContain(
						"lead: not on the team — /team join <label> first: the seat is a role over a member, and the session bus has no record of this session.",
					);
				}
				// The one word that gives back: membership is no obstacle to a release, and with nothing held
				// it says so without writing a record.
				const made = fakeCtx({ sessionId: MY_ID });
				await command.handler("drop", made.ctx);
				expect(made.notifications.at(-1)).toContain("no seat of yours");
				expect(fake.entries).toEqual([]);
			});
		});

		test("names the bus before a team, because there is no team to join without one", async () => {
			await withEnv(ENABLED, async () => {
				const fake = createFakePi();
				board(fake.pi, { session: stubSession(), page: stubPage([]) });
				const command = fake.commands.get("lead");
				if (command === undefined) throw new Error("the factory registered no lead door");
				for (const words of ["", "take", "steal", "hand kate"]) {
					const made = fakeCtx({ sessionId: MY_ID });
					await command.handler(words, made.ctx);
					expect(made.notifications.at(-1)).toBe(
						"lead: the session bus is off — there is no team to lead. /board still serves a solo board.",
					);
				}
				expect(fake.entries).toEqual([]);
			});
		});
	});
});

describe("the door sentence", () => {
	test("names the pair the refusal names, on one line inside the message's ceiling", () => {
		const line = doorContext();
		// One constant, two sentences: a door the refusal names and the line does not is a reader
		// sent at a door their build may not have.
		expect(line).toContain(JOIN_DOORS);
		expect(line.split("\n")).toHaveLength(1);
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
	});
});
