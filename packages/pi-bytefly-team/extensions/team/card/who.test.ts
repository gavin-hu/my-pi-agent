/**
 * Who a board call writes as: the name its own record carries, and the id a card keeps.
 *
 * Split out of `session.test.ts` when that suite reached its height. What is left after #1099 is one
 * read, not a chain: a session's name lives on its bus record (`details.team.name`), so `who` opens no
 * store and no config, and the rows it considers are the ones a `/new` makes ambiguous (#915).
 *
 * A session nobody named is the ordinary case, not a failure: `name` is then absent and every surface
 * prints `wordOf` — the id's tail — while nothing resolves it by that word.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { openSession, recordOnBus } from "../../../../../test/helpers/board-session.ts";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { actorOf, wordOf } from "./session.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("who", () => {
	test("reads the name straight off its own record, and no store or config is opened for it", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		// No project document at all: the identity path touches no board, which is what #1099 bought.
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "tom", name: "tom" });
		expect(await runtime.who(ctx, "/repo/billing")).toEqual({ id: "s-1", name: "tom" });
	});

	test("names nobody when the record carries no name, and the word is the id's tail", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "01a22f1b-a2d2-76de-b517-4679275430dc" });
		await recordOnBus(runtime, "/repo/billing", { id: "01a22f1b-a2d2-76de-b517-4679275430dc", label: "frontend" });
		const who = await runtime.who(ctx, "/repo/billing");
		// A title is not a name since #1099: nothing derives one, so the record's label is the bus's own
		// word and is never handed to a card as the team's.
		expect(who).toEqual({ id: "01a22f1b-a2d2-76de-b517-4679275430dc" });
		expect(wordOf(who)).toBe("5430dc");
	});

	test("writes as the record this process serves, not the id a `/new` gave it", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "after-a-new" });
		// A reset keeps the record (#915), so the row is the one the previous transcript wrote, under
		// the id that one had, and its name with it.
		await recordOnBus(runtime, "/repo/billing", {
			id: "before-a-new",
			label: "core-claims",
			pid: 4_242,
			name: "core-claims",
		});
		expect(await runtime.who(ctx, "/repo/billing")).toMatchObject({ id: "before-a-new", name: "core-claims" });
	});

	test("prefers the record its own id names, so a session that did not reset is named as before", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "mine", pid: 4_242, name: "mine" });
		await recordOnBus(runtime, "/repo/billing", { id: "s-older", label: "theirs", pid: 4_242, name: "theirs" });
		expect((await runtime.who(ctx, "/repo/billing")).name).toBe("mine");
	});

	test("ignores a row this machine did not write, whose pid may coincide", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "after-a-new" });
		// A replicated bus: the record names the other machine, so the number in it is not a local
		// process and the row is not this session's to serve.
		await recordOnBus(runtime, "/repo/billing", {
			id: "elsewhere",
			label: "peer",
			pid: 4_242,
			host: "ffffffffffffffff",
			name: "peer",
		});
		expect((await runtime.who(ctx, "/repo/billing")).id).toBe("after-a-new");
	});

	test("ignores a row another process wrote in the same name", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "after-a-new" });
		// A session that never reset is named by its own id, whatever else the bus holds.
		await recordOnBus(runtime, "/repo/billing", { id: "s-2", label: "peer", pid: 999, name: "peer" });
		expect((await runtime.who(ctx, "/repo/billing")).id).toBe("after-a-new");
	});

	test("answers no name for a block this build cannot read, rather than a word nobody chose", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		// A hand-edited or older block: the record is still this session's, so the id is the answer and the
		// name is not guessed at.
		const dir = await runtime.busDir("/repo/billing");
		const { writeBusRecord } = await import("../../../../../test/helpers/bus.ts");
		writeBusRecord(dir, { id: "s-1", label: "core-claims", lastSeen: 50_000, details: { team: { label: "tom" } } });
		expect(await runtime.who(ctx, "/repo/billing")).toEqual({ id: "s-1" });
	});

	test("a host that reports no id is a session with no record, and the last word a name can be", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const named = fakeCtx({ cwd: "/repo/billing", sessionId: "", sessionName: "billing-core" });
		// No id, no row, and since #1099 no derivation either: a title names nothing.
		expect(await runtime.who(named.ctx, "/repo/billing")).toEqual({});
		expect(wordOf({})).toBe("session");
	});

	test("names an actor with the record's name, and with the id's tail when there is none", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "01a22f1b-a2d2-76de-b517-4679275430dc" });
		await recordOnBus(runtime, "/repo/billing", {
			id: "01a22f1b-a2d2-76de-b517-4679275430dc",
			label: "tom",
			name: "tom",
		});
		const who = await runtime.who(ctx, "/repo/billing");
		// One reader for one word: a card is owned by the name the record carries, and an unnamed session's
		// card by the tail a reader can still match to a row.
		expect(actorOf({ ...who, seat: "held" })).toEqual({ id: who.id, label: "tom", seat: "held" });
		expect(actorOf({ id: who.id as string })).toEqual({ id: who.id, label: "5430dc" });
	});
});
