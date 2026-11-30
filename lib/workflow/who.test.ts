/**
 * Who a board call writes as: the team's name on the card, and the bus's address beside it.
 *
 * Split out of `session.test.ts` when that suite reached its height: the answers here are one
 * question asked in order — the seat, the slot, the team's free name, the id's tail — and the
 * record half now has a second row to consider, the one a `/new` keeps (#915). Since #1059 the
 * two words are separate: `name` is the team's and a card is owned by it, and `address` is the
 * bus's derived word, which no join and no command can choose.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSession, projectWithTeam, recordOnBus } from "../../test/helpers/board-session.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { tempDir } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { agentLabel } from "../session-label.ts";
import { actorOf, busActorOf } from "./session.ts";
import { STANDINGS_DIR_NAME, takeStanding } from "./standing.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A slot on this session's board, held the way a join writes one. */
async function slot(
	agentDir: string,
	cwd: string,
	label: string,
	holder: { id?: string; label: string },
): Promise<void> {
	const runtime = openSession(agentDir);
	const store = await runtime.store(cwd);
	const taken = await takeStanding({
		dir: store.dir,
		lockDir: store.lockDir(),
		now: 1_000,
		label,
		holder: { ...holder, pid: process.pid },
		roster: undefined,
		grants: [],
	});
	if (!taken.ok) throw new Error(taken.error);
}

describe("who", () => {
	const agentDir = temps.track(tempDir("pi-agent-"));

	test("draws the default team's first free name, and derives the address from Pi's title", async () => {
		const runtime = openSession(agentDir);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1", sessionName: "billing-core" });
		// The two words are the split's whole point: the name is the team's — `gavin` is the lead's,
		// so `tom` is free — and the address is what the session *is*, which is the title the person
		// chose. Nothing here is a rename.
		expect(await runtime.who(ctx, "/repo/billing")).toEqual({
			id: "s-1",
			name: "tom",
			address: "billing-core",
		});
		expect((await runtime.who(ctx, "/repo/billing")).name).toBe("tom");
	});

	test("reads the record's label as the address, which no join can choose", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		// A bus start derives an address from the title and writes it on the record; the team's name
		// is not that word, and a record cannot hand one over.
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "core-claims" });
		expect(await runtime.who(ctx, "/repo/billing")).toEqual({
			id: "s-1",
			name: "tom",
			address: "core-claims",
		});
	});

	test("names the session from the slot that holds it, whatever the record is called", async () => {
		const agent = temps.track(tempDir("pi-agent-"));
		const runtime = openSession(agent);
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "core-claims" });
		await slot(agent, "/repo/billing", "billing-core", { id: "s-1", label: "core-claims" });
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		// `/team join billing-core` writes a slot, so the name a card is owned by is the slot's while
		// the bus keeps addressing the session by the word it derived.
		expect(await runtime.who(ctx, "/repo/billing")).toEqual({
			id: "s-1",
			name: "billing-core",
			address: "core-claims",
		});
	});

	test("writes as the record this process serves, not the id a `/new` gave it", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "after-a-new" });
		// A reset keeps the record (#915), so the row is the one the previous transcript wrote, under
		// the id that one had: its address is what a peer sends to and what its card is owned against.
		await recordOnBus(runtime, "/repo/billing", { id: "before-a-new", label: "core-claims", pid: 4_242 });
		expect(await runtime.who(ctx, "/repo/billing")).toMatchObject({
			id: "before-a-new",
			address: "core-claims",
		});
	});

	test("prefers the record its own id names, so a session that did not reset is named as before", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "mine", pid: 4_242 });
		await recordOnBus(runtime, "/repo/billing", { id: "s-older", label: "theirs", pid: 4_242 });
		expect((await runtime.who(ctx, "/repo/billing")).address).toBe("mine");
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
		});
		expect((await runtime.who(ctx, "/repo/billing")).id).toBe("after-a-new");
	});

	test("ignores a row another process wrote in the same name", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")), 4_242);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "after-a-new" });
		// A session that never reset is named by its own id, whatever else the bus holds.
		await recordOnBus(runtime, "/repo/billing", { id: "s-2", label: "peer", pid: 999 });
		expect((await runtime.who(ctx, "/repo/billing")).id).toBe("after-a-new");
	});

	test("draws from the team when the record is somebody else's, or blank", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		await recordOnBus(runtime, "/repo/billing", { id: "s-2", label: "core-claims" });
		expect((await runtime.who(ctx, "/repo/billing")).name).toBe("tom");
		// A label is text from a file, so it is flattened and capped like any other: an empty
		// one names like no record at all instead of leaving a blank address.
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "" });
		const blank = await runtime.who(ctx, "/repo/billing");
		expect(blank.name).toBe("tom");
		expect(blank.address).toBe("billing");
	});

	test("names a session with no record from the first team.teammates name nobody holds", async () => {
		const agent = temps.track(tempDir("pi-agent-"));
		const runtime = openSession(agent);
		const cwd = projectWithTeam(temps.track, ["gavin", "tom", "sam"], "gavin");
		// `gavin` is the lead's own name and `tom` a record's, so `sam` is the first this session may
		// take: the readable word the project already chose, not its id's tail.
		await recordOnBus(runtime, cwd, { id: "s-2", label: "tom" });
		const { ctx } = fakeCtx({ cwd, sessionId: "s-1" });
		const who = await runtime.who(ctx, cwd);
		expect(who).toMatchObject({ id: "s-1", name: "sam" });
		// The address is the directory the project is in, since this session has no title: derived, never
		// the drawn name.
		expect(who.address).not.toBe("sam");
	});

	test("leaves a name a slot already holds out of the draw", async () => {
		const agent = temps.track(tempDir("pi-agent-"));
		const runtime = openSession(agent);
		const cwd = projectWithTeam(temps.track, ["gavin", "tom", "sam"], "gavin");
		// A name is held by a slot or by another session's address, and a pool that read one half
		// would offer a name a join then refuses.
		await slot(agent, cwd, "tom", { id: "s-9", label: "elsewhere" });
		const { ctx } = fakeCtx({ cwd, sessionId: "s-1" });
		expect((await runtime.who(ctx, cwd)).name).toBe("sam");
	});

	test("falls back to the id when the team can give no free name", async () => {
		const agentDir = temps.track(tempDir("pi-agent-"));
		const runtime = openSession(agentDir);
		// Two ways a list gives nothing: it names only the lead, and every name it names is held.
		for (const [names, held] of [
			[["gavin"], []],
			[
				["tom", "sam"],
				["tom", "sam"],
			],
		] as const) {
			const cwd = projectWithTeam(temps.track, names, "gavin");
			for (const label of held) await recordOnBus(runtime, cwd, { id: `s-${label}`, label });
			const { ctx } = fakeCtx({ cwd, sessionId: "s-1" });
			expect((await runtime.who(ctx, cwd)).name).toBe(agentLabel("s-1"));
		}
	});

	test("names it as the seat while it serves the page, and as itself again after", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "core-claims" });
		expect(runtime.serving()).toBeUndefined();
		runtime.serve("team-lead");
		expect(runtime.serving()).toBe("team-lead");
		// The page a session serves is a role, so it outranks the name the team gave it — and it is
		// still not an address: a peer sends to what the bus derived.
		expect(await runtime.who(ctx, "/repo/billing")).toEqual({
			id: "s-1",
			name: "team-lead",
			address: "core-claims",
		});
		runtime.serve(undefined);
		expect((await runtime.who(ctx, "/repo/billing")).name).toBe("tom");
	});

	test("keeps the readable chain for a host that reports no id", async () => {
		const runtime = openSession(agentDir);
		const named = fakeCtx({ cwd: "/repo/billing", sessionId: "", sessionName: "billing-core" });
		// With no id there is no record and no slot, so the two words are one: the title, else the
		// directory.
		expect(await runtime.who(named.ctx, "/repo/billing")).toEqual({
			name: "billing-core",
			address: "billing-core",
		});
		const anonymous = fakeCtx({ cwd: "/repo/billing", sessionId: "" });
		const who = await runtime.who(anonymous.ctx, "/repo/billing");
		expect(who.id).toBeUndefined();
		expect(who.name).toBe("billing");
		expect(who.address).toBe("billing");
	});

	test("fails closed when the slots cannot be read, rather than naming a session nobody answers to", async () => {
		const agent = temps.track(tempDir("pi-agent-"));
		const runtime = openSession(agent);
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1", sessionName: "billing-core" });
		const store = await runtime.store("/repo/billing");
		// `readStandings` answers a *missing* directory with `[]`, so a throw is a board this call cannot
		// read. Naming the session `team-agent-…` over it would record a card nobody can be told about.
		mkdirSync(store.dir, { recursive: true });
		writeFileSync(join(store.dir, STANDINGS_DIR_NAME), "");
		expect(runtime.who(ctx, "/repo/billing")).rejects.toThrow();
	});

	test("carries the seat as a fact, and hands a card op the team's name rather than the address", async () => {
		const runtime = openSession(temps.track(tempDir("pi-agent-")));
		const { ctx } = fakeCtx({ cwd: "/repo/billing", sessionId: "s-1" });
		await recordOnBus(runtime, "/repo/billing", { id: "s-1", label: "core-claims" });
		runtime.serve("team-lead");
		const who = await runtime.who(ctx, "/repo/billing");
		runtime.serve(undefined);
		// The two readers of the two words: `actorOf` is what a card is owned by, `busActorOf` what a
		// standing or a lease records. A call site that swaps them is the bug #1059 exists to expose.
		expect(actorOf({ ...who, seat: true })).toEqual({ id: "s-1", label: "team-lead", seat: true });
		expect(busActorOf(who)).toEqual({ id: "s-1", label: "core-claims" });
	});
});
