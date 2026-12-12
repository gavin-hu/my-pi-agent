/**
 * The mail no record holds: what a status names, and the door that clears it.
 *
 * The bus already counted this mail and could do nothing else with it — a person had to delete the
 * JSON by hand. Two things are held here: the status names each message (sender, kind, age, body),
 * and `discard` clears one, refusing any id another record's inbox still carries. The discard is the
 * store's, so the cases drive it where it is decided: the file, and the records read at the moment
 * of the delete.
 *
 * A suite of its own because the three obvious homes are barred: `store.test.ts` sits exactly at
 * the 400-line bar, and `runtime.test.ts` and `extension.test.ts` are named in `LONG_SUITES` at
 * heights that may only fall.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { AgentToolResult, ExtensionAPI, ExtensionContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";
import { fakeCtx } from "../../../../../test/helpers/context.ts";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { resultText } from "../../../../../test/helpers/tools.ts";
import { registerMail as sessionBus } from "./register.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { createBusStore } from "./store.ts";
import type { BusMessage, SessionDetails } from "./types.ts";

/**
 * A bus that is started and has not joined: the pane a board reads from before anyone names it.
 *
 * The pid is its own because a pane is a *process* — two runtimes in one process are one pane by
 * `samePane`, so a reader in this test would otherwise adopt the record the other harness wrote —
 * and the token is stubbed so the start is not degraded on the host's `ps` either.
 */
function readerBus(dir: string): SessionBus {
	return createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => NOW,
		heartbeatMs: 0,
		watchMs: 0,
		alive: () => true,
		pid: 9_001,
		startTokenFn: () => "reader-token",
	});
}

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000;

/** The one orphan the evidence names, written the way a send writes one: through the store. */
const ORPHAN = "1794547913406-450281a3";

/** A message for `to`, through the store — the only writer the bus has. */
async function land(dir: string, to: string, overrides: Partial<BusMessage> = {}): Promise<BusMessage> {
	const message: BusMessage = {
		id: ORPHAN,
		from: "s-gavin",
		fromLabel: "gavin",
		to,
		toLabel: "tina",
		kind: "ask",
		text: "can you take the roster card?",
		at: NOW,
		...overrides,
	};
	await createBusStore({ dir }).writeMessage(to, message);
	return message;
}

/**
 * The registered `session` tool, called with the event-shaped context the harness holds.
 *
 * The tool reads the session's branch through `ctx.sessionManager`; the two fields a tool
 * context adds over an event context (`tools`, `executeTool`) are never reached.
 */
type SessionTool = Omit<ToolDefinition<TSchema, SessionDetails>, "execute"> & {
	execute(
		id: string,
		params: Record<string, unknown>,
		signal: undefined,
		update: undefined,
		ctx: ExtensionContext,
	): Promise<AgentToolResult<SessionDetails>>;
};

/**
 * A started session on a bus of its own directory, with `/mails` registered on its Pi.
 *
 * The session joins as `frontend`, so the bus holds one record — which is what makes an id it does
 * not hold the interesting one.
 */
async function harness(dir: string): Promise<{
	bus: SessionBus;
	ctx: ExtensionContext;
	notices: Array<{ message: string; kind?: string }>;
	command: { handler(args: string, ctx: ExtensionContext): Promise<void> };
	tool: SessionTool;
}> {
	const fake = createFakePi();
	const bus = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => NOW,
		heartbeatMs: 0,
		watchMs: 0,
		alive: () => true,
	});
	sessionBus(fake.pi, { bus });
	const { ctx, notices } = fakeCtx({ cwd: "/repo", sessionId: "s-live", sessionName: "frontend", mode: "json" });
	const command = fake.commands.get("mails");
	if (!command) throw new Error("sessions command not registered");
	const tool = fake.tools.get("team");
	if (!tool) throw new Error("team tool not registered");
	await bus.start(ctx as ExtensionContext);
	await bus.register({ details: { team: { name: "frontend" } } });
	return { bus, ctx: ctx as ExtensionContext, notices, command, tool };
}

describe("the status naming the mail", () => {
	test("answers the message, its sender, its kind and its body", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		await land(dir, "s-gone");
		const status = await bus.status();
		expect(status.unaccounted?.messages.map((entry) => entry.message.id)).toEqual([ORPHAN]);
		expect(status.unaccounted?.count).toBe(1);
		const [entry] = status.unaccounted?.messages ?? [];
		expect(entry?.message.fromLabel).toBe("gavin");
		expect(entry?.message.kind).toBe("ask");
		expect(entry?.message.text).toBe("can you take the roster card?");
		await bus.stop();
	});

	test("says nothing at all when every message has a record", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		await land(dir, "s-live");
		// A record holds it, so it is that session's unread mail and not the bus's unaccounted mail.
		expect((await bus.status()).unaccounted).toBeUndefined();
		await bus.stop();
	});

	test("answers the board's poll with the same read the status makes", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		await land(dir, "s-gone");
		// The count is what a reader can open, so it cannot be answered without opening the files:
		// `snapshot` and `status` are one read, and name the same message behind the same number.
		const polled = (await bus.snapshot()).unaccounted;
		expect(polled?.count).toBe(1);
		expect(polled?.messages.map((entry) => entry.message.id)).toEqual([ORPHAN]);
		expect((await bus.status()).unaccounted?.messages.map((entry) => entry.message.id)).toEqual([ORPHAN]);
		await bus.stop();
	});
});

describe("the store's discard", () => {
	test("removes the file, and the inbox it emptied", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		await land(dir, "s-gone");
		expect(await bus.discard([ORPHAN])).toEqual({ discarded: [ORPHAN], kept: [] });
		expect((await bus.status()).unaccounted).toBeUndefined();
		await bus.stop();
	});

	test("removes this session's own mail, which is the row the board's x is drawn on", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		await land(dir, "s-live");
		// One door for both kinds: the mail in this inbox is the person's to clear, and the store does
		// not need a scope to know which inbox that is — the runtime names it.
		expect(await bus.discard([ORPHAN])).toEqual({ discarded: [ORPHAN], kept: [] });
		expect((await bus.peek()).unread.size).toBe(0);
		await bus.stop();
	});

	test("keeps the copy another session still has to read, and names its holder", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		// One broadcast, two files: one recipient the bus holds, one it does not. The held one is a
		// peer's, which is the guard — this session's own copy is the person's to clear, and the test
		// below proves it.
		await createBusStore({ dir }).writeSession({
			id: "s-peer",
			label: "backend",
			pid: 1,
			cwd: "/repo",
			repoRoot: "/repo",
			mode: "json",
			startedAt: NOW,
			lastSeen: NOW,
		});
		await land(dir, "s-peer");
		await land(dir, "s-gone");
		expect(await bus.discard([ORPHAN])).toEqual({
			discarded: [ORPHAN],
			kept: [{ id: ORPHAN, reason: "held", holder: "backend" }],
		});
		expect((await bus.peek()).unread.size).toBe(0);
		await bus.stop();
	});

	test("refuses an id the bus holds nowhere", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		expect(await bus.discard(["1794000000000-aaaaaaaa"])).toEqual({
			discarded: [],
			kept: [{ id: "1794000000000-aaaaaaaa", reason: "missing" }],
		});
		await bus.stop();
	});

	test("reads the records at the delete, so a session that came back keeps its mail", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus } = await harness(dir);
		await land(dir, "s-gone");
		// The listing said nobody holds it; between that read and the discard, the id is on the bus
		// again. The attribution is read here rather than by the caller for exactly this window.
		expect((await bus.status()).unaccounted?.count).toBe(1);
		await createBusStore({ dir }).writeSession({
			id: "s-gone",
			label: "tina",
			pid: 1,
			cwd: "/repo",
			repoRoot: "/repo",
			mode: "json",
			startedAt: NOW,
			lastSeen: NOW,
		});
		expect(await bus.discard([ORPHAN])).toEqual({
			discarded: [],
			kept: [{ id: ORPHAN, reason: "held", holder: "tina" }],
		});
		expect((await bus.status()).unaccounted).toBeUndefined();
		await bus.stop();
	});

	test("a bus that never started refuses rather than guessing where the mail is", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const bus = createSessionBus({} as ExtensionAPI, { dir, heartbeatMs: 0, watchMs: 0 });
		await expect(bus.discard([ORPHAN])).rejects.toThrow("session bus is not started.");
	});

	test("ends an unheld message from a pane that never joined, which is the board's read-only case", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		// A reader: started, never registered, so it has no inbox of its own to clear.
		const reader = readerBus(dir);
		const { ctx } = fakeCtx({ cwd: "/repo", sessionId: "s-reader", mode: "json" });
		await reader.start(ctx as ExtensionContext);
		await land(dir, "s-gone");
		expect((await reader.status()).onBus).toBe(false);
		expect((await reader.status()).unaccounted?.count).toBe(1);
		expect(await reader.discard([ORPHAN])).toEqual({ discarded: [ORPHAN], kept: [] });
		expect((await reader.status()).unaccounted).toBeUndefined();
		await reader.stop();
	});

	test("still refuses a copy a live record holds, from a pane that never joined", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus: joined } = await harness(dir);
		await land(dir, "s-live");
		// The membership is what the guard must keep: without one, a mistaken id is still only a refusal
		// naming the reader, because nobody-holds is read off the records rather than off this caller.
		const reader = readerBus(dir);
		const { ctx } = fakeCtx({ cwd: "/repo", sessionId: "s-reader", mode: "json" });
		await reader.start(ctx as ExtensionContext);
		expect(await reader.discard([ORPHAN])).toEqual({
			discarded: [],
			kept: [{ id: ORPHAN, reason: "held", holder: "frontend" }],
		});
		await reader.stop();
		await joined.stop();
	});
});

describe("the tool's side", () => {
	test("status names the mail, with the id a person types back", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus, ctx, tool } = await harness(dir);
		await land(dir, "s-gone");
		const result = await tool.execute("call", { action: "status" }, undefined, undefined, ctx);
		expect(resultText(result)).toContain("Unaccounted (1)");
		expect(resultText(result)).toContain(`- ${ORPHAN} · gavin · ask`);
		expect(result.details.status?.unaccounted?.count).toBe(1);
		await bus.stop();
	});

	test("has no drop action, which is what keeps a bystander's model from clearing evidence", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { bus, ctx, tool } = await harness(dir);
		await land(dir, "s-gone");
		const result = await tool.execute("call", { action: "drop" }, undefined, undefined, ctx);
		expect(result.isError).toBe(true);
		expect(resultText(result)).toContain('unknown action "drop"');
		// The command is the only door: nothing reached through the tool touched the file.
		expect((await bus.status()).unaccounted?.count).toBe(1);
		await bus.stop();
	});
});
