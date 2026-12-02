/**
 * The factory: what it registers, what it refuses to register, and what a shutdown
 * closes.
 *
 * The two properties that matter are that it registers without a session (a tool and
 * a command, no listener, no socket), and that `PI_DISABLED_EXTENSIONS` still stops it.
 */

import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import { LEAD_MODE_ENTRY_TYPE, PLAN_MODE_ENTRY_TYPE } from "../../lib/host/mode-state.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/tui/glyphs.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import { stubSession } from "../../test/helpers/board.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { tempDir, withEnv } from "../../test/helpers/env.ts";
import { takeSeat } from "../../lib/workflow/seat-lease.ts";
import { JOIN_DOORS } from "../../lib/workflow/join.ts";
import { doorContext, MAX_CONTEXT_CHARS } from "./context.ts";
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

/** The two entries a branch can carry, and the call every guard case makes. */
const SEAT = [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true } }];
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
	test("registers the two tools and the two commands, and starts nothing", async () => {
		await withEnv(ENABLED, () => {
			const fake = createFakePi();
			const calls: string[] = [];
			board(fake.pi, { session: stubSession(), page: stubPage(calls) });
			expect([...fake.tools.keys()]).toEqual(["board", "card", "git"]);
			// Two doors onto one surface: the page, and the mode. Neither starts a server or a store.
			expect([...fake.commands.keys()]).toEqual(["board", "lead"]);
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

	test("registers nothing when the package disabled it", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "board" }, () => {
			const fake = createFakePi();

			board(fake.pi, { session: stubSession(), page: stubPage([]) });
			expect(fake.tools.size).toBe(0);
			expect(fake.commands.size).toBe(0);
		});
	});

	/**
	 * The seat's one reconcile, as the guard a tool call actually meets.
	 *
	 * Every case drives the real `tool_call` handler rather than `isEnabled()`: tonight's defect was
	 * the two disagreeing, and a case written against the runtime alone would have passed while the
	 * model was still refused. The branch is the double's own array, so a case can hold it still
	 * across a write that never landed — which is the state the seat was found in.
	 */
	test("narrows the tools only while the seat is served here", async () => {
		await withEnv(ENABLED, async () => {
			const fake = createFakePi();
			// A loaded bus, so the membership the seat stands on can answer.
			fake.pi.registerTool({ name: "session" });
			const session = seatSession();
			board(fake.pi, { session, page: stubPage([]) });
			const [guard] = fake.handlers.get("tool_call") ?? [];
			if (guard === undefined) throw new Error("the factory registered no tool guard");

			// A seat branch with no lease anywhere — the resume case: no leash, and nothing to explain.
			expect(await guard(CALL, fakeCtx({ branch: SEAT, sessionId: MY_ID }).ctx)).toBeUndefined();

			// The lease taken: the branch is a seat, and the call is refused by its policy.
			await session.seat();
			expect(await guard(CALL, fakeCtx({ branch: SEAT, sessionId: MY_ID }).ctx)).toMatchObject({ block: true });

			// Planning wins over the lease: its guarantee is the stronger one, and the record waits.
			expect(await guard(CALL, fakeCtx({ branch: PLANNING, sessionId: MY_ID }).ctx)).toBeUndefined();
			// Auto is a view the store overwrites: the lease is still this session's, so the call is
			// still refused — the branch entry is the projection, not the decision.
			expect(await guard(CALL, fakeCtx({ sessionId: MY_ID }).ctx)).toMatchObject({ block: true });
		});
	});

	test("`/lead drop` drops the lease, so the next call writes whatever the branch says", async () => {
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

			// Armed: the branch says `lead` and this session holds the lease.
			expect(await guard(CALL, fakeCtx({ branch: SEAT, sessionId: MY_ID }).ctx)).toMatchObject({ block: true });

			// The mode's own door, typed in the session. The branch is this double's array and takes no
			// write — tonight's state, where the off-switch said it worked and the leash stayed on.
			// `drop`: the seat is down first, and the roster is only the mode's to give back when the mode
			// created it — which this session was already on, so the stand-down is all there is.
			const made = fakeCtx({ branch: SEAT, sessionId: MY_ID });
			await command.handler("drop", made.ctx);
			expect(made.notifications.at(-1)).toContain("lead mode off · seat given back");
			expect(await guard(CALL, fakeCtx({ branch: SEAT, sessionId: MY_ID }).ctx)).toBeUndefined();
			expect(fake.entries.at(-1)?.customType).toBe(LEAD_MODE_ENTRY_TYPE);
			expect((fake.entries.at(-1)?.data as { enabled?: unknown }).enabled).toBe(false);
		});
	});

	test("a page that closes itself leaves the lease — and the tools — alone", async () => {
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
			const { ctx } = fakeCtx({ branch: SEAT, sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });

			// The page closes itself (the idle grace) and nobody tells the session: the page is a view,
			// so the turn still finds the seat where it was.
			await turn({}, ctx);
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });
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
			const branch = [...SEAT];
			const { ctx } = fakeCtx({ branch, sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });

			// The branch it lands on never named the seat. The lease is the store's, so the seat
			// stays — and the branch is told again, because the view it landed on is stale.
			branch.splice(0);
			await tree({}, ctx);
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });
			expect(ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead` });
		});
	});

	test("/board stop ends the page and leaves the seat alone", async () => {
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
			const { ctx, notifications } = fakeCtx({ branch: SEAT, sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });

			await command.handler("stop", ctx);
			expect(calls).toContain("stop");
			expect(notifications.at(-1)).toBe("board: stopped");
			// The page is the page: closing it is not the mode's move, and `/lead` is the door that is.
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });
		});
	});

	test("an attached /board leaves the seat this session holds", async () => {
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
			const { ctx, notifications } = fakeCtx({ branch: SEAT, sessionId: MY_ID });
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });

			await command.handler("", ctx);
			expect(notifications.at(-1)).toContain("viewing");
			// The page is somebody else's; the seat is not, and nothing about it moved.
			expect(await guard(CALL, ctx)).toMatchObject({ block: true });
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
