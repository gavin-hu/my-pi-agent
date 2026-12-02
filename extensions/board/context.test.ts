/**
 * The first-turn line: the cards this session holds, and what each owes next.
 *
 * The builder's cases read like the message: nothing for a session holding nothing, one bullet
 * per card from the page's own reason rule, and a cap that keeps the line a context budget
 * rather than a listing. The last cases go through the factory, because "once, and only when it
 * changed" is a fact about the handlers rather than about the sentence.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import {
	type ClaimPathsResult,
	type ReleasePathsResult,
	SESSION_CLAIM_REQUEST,
	type SessionClaimRequest,
} from "../../lib/session/client.ts";
import type { Card } from "../../lib/board/card.ts";
import type { Claims } from "../../lib/workflow/claims.ts";
import { boardHarness, cardFile, takeSeatFor, type BoardToolResult } from "../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../test/helpers/board-command.ts";
import { writeJoinedRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { withEnv } from "../../test/helpers/env.ts";
import { billingCard, numberedCard } from "../../test/helpers/fixtures/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import {
	BOARD_CONTEXT_MARKER,
	BOARD_CONTEXT_TYPE,
	buildBoardContext,
	heldCards,
	isBoardContext,
	MAX_BULLET_CHARS,
	MAX_CONTEXT_CARDS,
	MAX_CONTEXT_CHARS,
} from "./context.ts";
import { MAX_ENVELOPE_CHARS } from "./envelope-line.ts";
import board from "./index.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 50_000;
const LEAD = "board-lead";
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

/** A card in one lane, as the line reads it. */
function inLane(lane: Card["lane"], overrides: Partial<Card> = {}): Card {
	const owner = lane === "backlog" ? undefined : { id: "s-1", label: "api-core" };
	// A lane somebody works in has a plan recorded; only the pool has no artifact to name.
	const planPath = lane === "backlog" ? undefined : "plans/one.md";
	return billingCard({ lane, owner, planPath, ...overrides });
}

/**
 * The two tools over a board this suite registered on: `call` is the collection, `callCard` one card.
 *
 * The factory's turn is this suite's subject, so a case wires the factory itself rather than the
 * shared harness; what it still shares is the shape of a call, named here once.
 */
function toolsOf(harness: ReturnType<typeof boardHarness>): {
	call: (args: Record<string, unknown>) => Promise<BoardToolResult>;
	callCard: (args: Record<string, unknown>) => Promise<BoardToolResult>;
} {
	const registered = (name: string) => {
		const tool = harness.fake.pi.tools.get(name);
		if (tool === undefined) throw new Error(`the ${name} tool was not registered`);
		return async (args: Record<string, unknown>) =>
			(await tool.execute("call-1", args, undefined, undefined, harness.ctx)) as BoardToolResult;
	};
	return { call: registered("board"), callCard: registered("card") };
}

/** The bus claims the factory's handler is given: recording, and loading on demand. */
function claims(): Claims & { sent: string[] } {
	const sent: string[] = [];
	return {
		sent,
		loaded: () => true,
		claim: async (_ctx, paths): Promise<ClaimPathsResult> => {
			sent.push(...paths);
			return { ok: true, claimed: [...paths], conflicts: [] };
		},
		release: async (_ctx, paths): Promise<ReleasePathsResult> => {
			sent.push(...paths);
			return { ok: true, released: [...paths], notOwned: [] };
		},
	};
}

describe("the line", () => {
	test("is nothing at all for a session holding nothing", () => {
		expect(buildBoardContext([])).toBeUndefined();
	});

	test("names each card, its lane, and the next thing it owes", () => {
		expect(buildBoardContext([inLane("execute")])).toBe(
			`${BOARD_CONTEXT_MARKER} 1 card is yours:\n- #4 (execute) executing — no spot-check yet`,
		);
		// The plan's sentence is the page's, from `reason.ts`: a missing contract names its lines.
		expect(buildBoardContext([inLane("plan", { contract: undefined })])).toContain(
			"- #4 (plan) no contract yet — missing goal, acceptance, scopeOut",
		);
	});

	test("caps at three cards, counts the rest, and stays inside its budget", () => {
		const many = [1, 2, 3, 4, 5].map((n) => numberedCard(String(n), { lane: "plan", owner: { label: "api-core" } }));
		const line = buildBoardContext(many);
		expect(line).toContain("- and 2 more");
		expect(line?.split("\n").length).toBe(MAX_CONTEXT_CARDS + 2);
		expect(line?.length ?? 0).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		expect(line).toContain("5 cards are yours");
	});

	test("spends its budget on whole bullets, never on a slice of one", () => {
		// A `blocked` note is up to 200 characters, so its bullet is longer than any one line may
		// be: it is clipped with an ellipsis rather than cut off by the message's own ceiling.
		const longest =
			"waiting on the API owner to confirm the retry cap and the idempotency key for billing, plus the " +
			"error taxonomy the finance team signed off on, and whether a retried order keeps its original id";
		const one = buildBoardContext([inLane("blocked", { blocked: { kind: "decision", note: longest } })]) ?? "";
		expect(one.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		const clipped = one.split("\n")[1] ?? "";
		expect(clipped.length).toBeLessThanOrEqual(MAX_BULLET_CHARS);
		expect(clipped.endsWith("…")).toBe(true);

		// Three notes that each fit on their own: the third is counted rather than half-written.
		const held = [1, 2, 3].map((n) =>
			inLane("blocked", { id: String(n), blocked: { kind: "decision", note: `${n}: ${longest.slice(0, 90)}` } }),
		);
		const line = buildBoardContext(held) ?? "";
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		expect(line.split("\n").at(-1)).toMatch(/^- and \d+ more$/);
		for (const bullet of line.split("\n").slice(1, -1)) expect(bullet.endsWith("…")).toBe(false);
	});

	test("spends the turn start's sentences inside the same ceiling", () => {
		// A bus that refused a path is the fact a resumed session has to hear, and it is spent on a
		// bullet like any other: clipped to one line's height, and never past the message's ceiling.
		const note = "#4: not claimed (the session bus did not answer)";
		const line = buildBoardContext([inLane("execute")], [note]) ?? "";
		expect(line.split("\n").at(-1)).toBe(`- ${note}`);
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);

		const long = buildBoardContext([inLane("execute")], ["#4: not claimed (a bus with a very long story)"]) ?? "";
		expect(long.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		// Three cards and a note cannot all fit: the note wins, because it is the one that failed.
		const many = [1, 2, 3].map((n) => numberedCard(String(n), { lane: "execute", owner: { label: "api-core" } }));
		const clipped = buildBoardContext(many, ["#4: nothing claimed — 2 paths already held by billing-core"]) ?? "";
		expect(clipped.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		expect(clipped.split("\n").at(-1)).toBe("- #4: nothing claimed — 2 paths already held by billing-core");
	});

	test("carries what the sweep released, alone when this session holds nothing", () => {
		// A session that holds no card of its own still has one thing to say when it freed somebody
		// else's: the released clause, which is the whole line rather than a bullet under a headline
		// counting zero cards.
		const swept = "released #4 from a session that stopped answering";
		const alone = buildBoardContext([], [swept]) ?? "";
		expect(alone.startsWith(`${BOARD_CONTEXT_MARKER} `)).toBe(true);
		expect(alone.endsWith(swept)).toBe(true);
		expect(alone).not.toContain("yours");
		expect(alone.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);

		// Nothing held and nothing swept is no message at all, which is the ordinary session and the
		// contract the prompt budget holds: a line saying so would be noise in every other turn.
		expect(buildBoardContext([], [])).toBeUndefined();
	});

	test("spends two turn-start sentences inside one ceiling", () => {
		// Both halves of the turn arrive together — a path the re-claim could not take, and what the
		// sweep released — and each is one bullet: neither may push the other, or the ceiling, out.
		const notes = [
			"#4: not claimed (the session bus did not answer)",
			"released #1 from a session that stopped answering",
		];
		const line = buildBoardContext([inLane("execute")], notes) ?? "";
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
		expect(line.endsWith(`- ${notes[1]}`)).toBe(true);
		expect(line.split("\n").filter((row) => row.startsWith("- #4:"))).toHaveLength(1);
	});

	test("says why the set is short, above the bullets it explains", () => {
		const line = buildBoardContext([inLane("plan")], [], { kind: "move", id: "4" }) ?? "";
		const rows = line.split("\n");
		expect(rows[0]).toBe(`${BOARD_CONTEXT_MARKER} 1 card is yours:`);
		expect(rows[1]).toBe("narrowed: no `execute` card of yours — `card move 4 lane: execute` widens it.");
		expect(rows[2]?.startsWith("- #4 (plan)")).toBe(true);
		// The notice is paid for out of the bullets, so the message's own ceiling does not move.
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
	});

	test("is the whole line for a session holding nothing", () => {
		const line = buildBoardContext([], [], { kind: "take" }) ?? "";
		expect(line.startsWith(`${BOARD_CONTEXT_MARKER} narrowed: `)).toBe(true);
		expect(line.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
	});

	test("keeps the sweep's sentence beside it, rather than behind it", () => {
		const released = "released #4 from a session that stopped answering";
		const line = buildBoardContext([], [released], { kind: "take" }) ?? "";
		const rows = line.split("\n");
		expect(rows).toHaveLength(2);
		expect(rows[0]?.startsWith(`${BOARD_CONTEXT_MARKER} narrowed: `)).toBe(true);
		expect(rows[1]).toBe(`- ${released}`);
	});

	test("fits a long owner word with an ellipsis rather than past the ceiling", () => {
		const line = buildBoardContext([], [], { kind: "release", id: "12345", owner: "w".repeat(40) }) ?? "";
		const sentence = line.slice(BOARD_CONTEXT_MARKER.length + 1);
		expect(sentence.length).toBeLessThanOrEqual(MAX_ENVELOPE_CHARS);
		expect(sentence.endsWith("…")).toBe(true);
	});

	test("is absent when the set is wide", () => {
		expect(buildBoardContext([inLane("execute")])).not.toContain("narrowed");
	});

	test("is recognized by its custom type, and only that", () => {
		expect(isBoardContext({ customType: BOARD_CONTEXT_TYPE })).toBe(true);
		expect(isBoardContext({ customType: "goal-context" })).toBe(false);
		expect(isBoardContext(undefined)).toBe(false);
	});
});

describe("heldCards", () => {
	test("is this session's unfinished cards, in lane order", async () => {
		const harness = boardHarness({ now: NOW, track: temps.track });
		const store = await harness.runtime.store(harness.ctx.cwd);
		const mine = { id: "s-lead", label: "billing-lead" };
		const peer = { id: "s-peer", label: "api-core" };
		await store.create({ title: "Executing", paths: [] }, mine, NOW);
		await store.mutate("1", { kind: "claim" }, mine, NOW);
		await store.create({ title: "Peers", paths: [] }, peer, NOW);
		await store.mutate("2", { kind: "claim" }, peer, NOW);
		// A finished card of this session's is history rather than work it still owes.
		await store.create({ title: "Finished", paths: [] }, mine, NOW);
		await store.mutate("3", { kind: "claim" }, mine, NOW);
		const done = await store.mutate("3", { kind: "move", lane: "blocked", blocker: "decision" }, mine, NOW);
		expect(done.ok).toBe(true);
		// A card still in the pool is nobody's, so it is not this session's to owe — the fact the
		// plan-entry gate rests on, and why a `backlog` card can never be its refusal.
		await store.create({ title: "Pool", paths: [] }, mine, NOW);
		const { cards, skipped } = await store.scan();
		expect(skipped).toEqual([]);
		expect(cards).toHaveLength(4);
		const held = await heldCards(harness.runtime, harness.ctx);
		expect(held?.map((card) => card.id)).toEqual(["1", "3"]);
	});

	test("is nothing when the board cannot be read, rather than a failed turn", async () => {
		const { ctx } = fakeCtx();
		const session = {
			who: async () => ({ id: "s-lead", label: "billing-lead" }),
			store: async () => {
				throw new Error("the board directory is gone");
			},
		};
		expect(await heldCards(session as never, ctx)).toBeUndefined();
	});
});

describe("the factory's turn", () => {
	test("injects one line before the first turn, and not a second while it holds", async () => {
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			const bus = claims();
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims: bus });
			const { call, callCard } = toolsOf(harness);
			await call({ action: "add", title: "One", paths: ["src/api"] });
			await callCard({ action: "take", id: "1" });
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			expect(starters).toHaveLength(1);
			const first = (await starters[0]?.({}, harness.ctx)) as
				| { message: { customType: string; content: string; display?: boolean } }
				| undefined;
			expect(first?.message.customType).toBe(BOARD_CONTEXT_TYPE);
			expect(first?.message.content).toContain("#1 (plan)");
			expect(first?.message.display).toBe(false);
			// The same board, on the next turn: the transcript already has the line — and a card
			// claimed afterwards does not earn a second read or a second line, because the claim's
			// own result already named the next step.
			expect(await starters[0]?.({}, harness.ctx)).toBeUndefined();
			await call({ action: "add", title: "Two", paths: [] });
			await callCard({ action: "take", id: "2" });
			expect(await starters[0]?.({}, harness.ctx)).toBeUndefined();
		});
	});

	test("carries the door with the seat's line when a seated session is on no team", async () => {
		await withEnv(ENABLED, async () => {
			// A real board, because the seat's line reads the cards and the roster.
			const harness = boardHarness({
				now: NOW,
				teammates: [LEAD],
				track: temps.track,
			});
			harness.fake.pi.registerTool({ name: "session" });
			// The seat is a lease now, so a seated case writes one: the branch entry alone arms nothing.
			await takeSeatFor(harness);
			const session = { ...harness.runtime, serving: () => "team-lead" };
			board(harness.fake.pi, { session, page: pageWithNoRecording() });
			const [starter] = harness.fake.handlers.get("before_agent_start") ?? [];
			const message = (await starter?.({}, harness.ctx)) as { message: { content: string } } | undefined;
			// The seat is a role over a member (#1133), so a seated session the bus does not hold is stood
			// down and told which door is the membership.
			expect(message?.message.content).toMatch(/seat: this session is on no team[\s\S]*\/team join/);
		});
	});

	test("re-claims a resumed session's paths by request, because a turn start has no nested call", async () => {
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			// The bus is loaded, as it is in a session that has one; what it is asked for is recorded
			// here rather than written, because this case is about the transport.
			harness.fake.pi.registerTool({ name: "session" });
			// A claim belongs to a session the bus holds, so the record a `/team join` would leave is
			// written first: this case is about the turn start, not about the gate that keeps a claim
			// out of a team this session is not on.
			writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), {
				id: harness.ctx.sessionManager.getSessionId(),
				label: LEAD,
				lastSeen: NOW,
			});
			const asked: string[][] = [];
			harness.fake.pi.events.on(SESSION_CLAIM_REQUEST, (data: unknown) => {
				const request = data as SessionClaimRequest;
				asked.push([...request.paths]);
				request.respond({ ok: true, claimed: [...request.paths], conflicts: [] });
			});
			// No `claims` seam: the production one, which is the thing this case exists to prove.
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
			const { call, callCard } = toolsOf(harness);
			await call({ action: "add", title: "One", paths: ["src/api"] });
			await callCard({ action: "take", id: "1" });
			// The lane the gates put a card in, written straight: this case is about the turn start,
			// and the two signs are proved by their own suites.
			const file = cardFile(harness.agentDir, "1");
			const written = JSON.parse(readFileSync(file, "utf8")) as { rev: number };
			writeFileSync(file, JSON.stringify({ ...written, lane: "execute", rev: written.rev + 1 }));

			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			// The context a turn start gets: an event context, with no `executeTool`. Handing it the
			// tool's context is how the first version of this passed while the shipped path did nothing.
			const { executeTool: _executeTool, ...event } = harness.ctx as Record<string, unknown>;
			const first = (await starters[0]?.({}, event)) as { message: { content: string } } | undefined;
			expect(asked).toEqual([["src/api"]]);
			expect(first?.message.content).toContain("#1 (execute)");
		});
	});

	test("says the one path it could not take, on the line the resumed session reads", async () => {
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			board(harness.fake.pi, {
				session: harness.runtime,
				page: pageWithNoRecording(),
				claims: {
					loaded: () => true,
					claim: async () => ({
						ok: true as const,
						claimed: [],
						conflicts: [{ path: "src/api", owner: "s-2", ownerLabel: "billing-core" }],
					}),
					release: async () => ({ ok: true as const, released: [], notOwned: [] }),
				},
			});
			const { call, callCard } = toolsOf(harness);
			await call({ action: "add", title: "One", paths: ["src/api"] });
			await callCard({ action: "take", id: "1" });
			const file = cardFile(harness.agentDir, "1");
			const written = JSON.parse(readFileSync(file, "utf8")) as { rev: number };
			writeFileSync(file, JSON.stringify({ ...written, lane: "execute", rev: written.rev + 1 }));

			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			const first = (await starters[0]?.({}, harness.ctx)) as { message: { content: string } } | undefined;
			expect(first?.message.content).toContain("- #1: nothing claimed — 1 path already held by billing-core");
		});
	});

	test("tells a narrowed member the write that widens it, and stops once it has", async () => {
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			harness.fake.pi.registerTool({ name: "session" });
			writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), {
				id: harness.ctx.sessionManager.getSessionId(),
				label: LEAD,
				lastSeen: NOW,
			});
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims: claims() });
			const { call, callCard } = toolsOf(harness);
			await call({ action: "add", title: "One", paths: [] });
			await callCard({ action: "take", id: "1" });
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			// A turn start gets an event context, with no `executeTool`, which is the shipped path.
			const { executeTool: _executeTool, ...event } = harness.ctx as Record<string, unknown>;
			const first = (await starters[0]?.({}, event)) as { message: { content: string } } | undefined;
			expect(first?.message.content).toContain("`card move 1 lane: execute`");
			// The set did not move, so the line is not paid twice.
			expect(await starters[0]?.({}, event)).toBeUndefined();

			// The write itself lifts it: the next line is the ordinary card line, with no notice.
			const file = cardFile(harness.agentDir, "1");
			const written = JSON.parse(readFileSync(file, "utf8")) as { rev: number };
			writeFileSync(file, JSON.stringify({ ...written, lane: "execute", rev: written.rev + 1 }));
			const wide = (await starters[0]?.({}, event)) as { message: { content: string } } | undefined;
			expect(wide?.message.content).toContain("#1 (execute)");
			expect(wide?.message.content).not.toContain("narrowed");
		});
	});

	test("reads again after a tree jump, which rebuilds the branch behind the line", async () => {
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims: claims() });
			const { call, callCard } = toolsOf(harness);
			await call({ action: "add", title: "One", paths: [] });
			await callCard({ action: "take", id: "1" });
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			expect(await starters[0]?.({}, harness.ctx)).toBeDefined();
			expect(await starters[0]?.({}, harness.ctx)).toBeUndefined();

			const jump = harness.fake.handlers.get("session_tree") ?? [];
			expect(jump).toHaveLength(1);
			await jump[0]?.({}, harness.ctx);
			expect(await starters[0]?.({}, harness.ctx)).toBeDefined();
		});
	});

	test("reads again after a compaction, which replaces the history behind the line", async () => {
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims: claims() });
			const { call, callCard } = toolsOf(harness);
			await call({ action: "add", title: "One", paths: [] });
			await callCard({ action: "take", id: "1" });
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			expect(await starters[0]?.({}, harness.ctx)).toBeDefined();
			expect(await starters[0]?.({}, harness.ctx)).toBeUndefined();

			const compact = harness.fake.handlers.get("session_compact") ?? [];
			expect(compact).toHaveLength(1);
			await compact[0]?.({}, harness.ctx);
			expect(await starters[0]?.({}, harness.ctx)).toBeDefined();
		});
	});

	test("keeps only the newest injected line, so a resume cannot stack them", async () => {
		const contexts = [
			{ customType: "board-context", content: "old" },
			{ customType: "user", content: "hi" },
			{ customType: "board-context", content: "new" },
		];
		const pruners = (() => {
			const fake = boardHarness({ now: NOW, track: temps.track });
			board(fake.fake.pi, { session: fake.runtime, page: pageWithNoRecording(), claims: claims() });
			return fake.fake.handlers.get("context") ?? [];
		})();
		const answer = (await pruners[0]?.({ messages: contexts }, fakeCtx().ctx)) as
			| { messages: Array<{ content: string }> }
			| undefined;
		expect(answer?.messages.map((message) => message.content)).toEqual(["hi", "new"]);
	});
});
