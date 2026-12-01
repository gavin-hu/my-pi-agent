import { afterAll, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/env.ts";
import { onRailsSuppressed } from "../../lib/rails.ts";
import { type Registered, SESSION_REGISTER_REQUEST } from "../../lib/session/client.ts";
import { fakeCtx, mountCustom } from "../../test/helpers/context.ts";
import { scratchDir, withEnv } from "../../test/helpers/env.ts";
import { createFakePi, emit, emitFirst } from "../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { waitFor } from "../../test/helpers/process.ts";
import { namedFrom } from "../../test/helpers/team-names.ts";
import sessionBus from "./index.ts";
import { createSessionBus, type SessionBus } from "./runtime.ts";
import { createBusStore } from "./store.ts";
import { SessionListComponent } from "./view/session-list.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A session on the bus under the case's name: a word is a fact of the record since #1099. */
async function joined(bus: SessionBus, ctx: ExtensionContext): Promise<void> {
	await bus.start(ctx);
	await bus.register({ listen: false, ...namedFrom(ctx) });
}

function setup(dir: string) {
	const fake = createFakePi();
	const bus = createSessionBus({} as ExtensionAPI, {
		dir,
		repo: { root: "/repo", key: "shared" },
		now: () => 1_000,
		heartbeatMs: 0,
		watchMs: 0,
	});
	sessionBus(fake.pi, { bus });
	const { ctx, notices } = fakeCtx({ cwd: "/repo", sessionId: "s1", sessionName: "frontend" });
	return { ...fake, bus, ctx, notices, command: fake.commands.get("sessions") };
}

describe("a board's register request", () => {
	test("files the record under the id's tail, carrying no word of its own", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx } = setup(dir);
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		const answered = new Promise<Registered>((resolve) => {
			pi.events.emit(SESSION_REGISTER_REQUEST, { ctx, input: {}, respond: resolve });
		});
		// Nothing derives a name from Pi's title since #1099: the id's tail until a team door names it.
		const answer = await answered;
		expect(answer.ok && answer.record.label).toBe("s1");
		expect(answer.ok && answer.record.watching).toEqual({ armed: true, wake: false });
		expect(pi.getSessionName()).toBeUndefined();
		expect((await bus.status()).onBus).toBe(true);
		await bus.stop();
	});

	test("carries the watch the request asks for, and nothing about the address", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx } = setup(dir);
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		const answered = new Promise<Registered>((resolve) => {
			pi.events.emit(SESSION_REGISTER_REQUEST, { ctx, input: { listen: false }, respond: resolve });
		});
		expect(await answered).toMatchObject({ ok: true, record: { watching: { armed: false, wake: false } } });
		// Pi's session name is the transcript owner's: a register leaves it alone (#1057).
		expect(pi.getSessionName()).toBeUndefined();
		await bus.stop();
	});

	test("answers a failure rather than leaving the board waiting", async () => {
		const dir = `${scratchDir(temps, "pi-session-bus-")}/not-a-directory`;
		// A path that is a file: the bus cannot make its store there, so the start throws and the caller
		// gets the sentence instead of a promise nobody settles.
		await Bun.write(dir, "");
		const { pi, bus, ctx } = setup(dir);
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		const result = await new Promise<Registered>((resolve) => {
			pi.events.emit(SESSION_REGISTER_REQUEST, { ctx, input: {}, respond: resolve });
		});
		expect(result.ok).toBe(false);
		expect(pi.getSessionName()).toBeUndefined();
		await bus.stop();
	});
});

describe("session-bus extension", () => {
	test("registers a tool and a command", () => {
		const { tools, commands } = setup(scratchDir(temps, "pi-session-bus-"));
		expect(tools.has("session")).toBe(true);
		expect(commands.has("sessions")).toBe(true);
	});

	test("registers nothing when disabled", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "session-bus" }, () => {
			const fake = createFakePi();
			sessionBus(fake.pi);
			expect(fake.tools.size).toBe(0);
			expect(fake.commands.size).toBe(0);
		});
	});

	test("session_start alone lists nobody; joining puts this session on, and shutdown leaves", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx } = setup(dir);
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		const store = createBusStore({ dir });
		// A terminal session is not on the bus because it started.
		expect(await store.sessions()).toEqual([]);
		await joined(bus, ctx);
		expect((await store.sessions()).map((session) => session.label)).toEqual(["frontend"]);
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
		expect(await store.sessions()).toEqual([]);
	});

	test("prints the listing outside the TUI, where reading is not joining", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, notices, command } = setup(dir);
		if (!command) throw new Error("sessions command not registered");
		await bus.start(ctx);
		// Outside the TUI there is no dock, so the command prints the listing — and reading is not joining.
		ctx.mode = "json";
		await command.handler("", ctx);
		expect(notices.at(-1)?.message).toContain("Sessions (0)");
		expect(notices.at(-1)?.message).toContain("not on the bus yet");
		// A stale `/sessions join backend` opens the board and joins nothing: one act, no arguments.
		await command.handler("join backend", ctx);
		expect(notices.at(-1)?.message).toContain("Sessions (0)");
		expect(pi.getSessionName()).toBeUndefined();
		expect((await bus.status()).onBus).toBe(false);
		await bus.stop();
	});

	test("opens the bus board in the TUI and restores the rails", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, command } = setup(dir);
		if (!command) throw new Error("sessions command not registered");
		await joined(bus, ctx);

		const board = mountCustom(ctx, { rows: 24 });
		const suppressed: boolean[] = [];
		onRailsSuppressed(pi, (value) => suppressed.push(value));

		await command.handler("", ctx);
		const mounted = board.component();
		expect(mounted).toBeInstanceOf(SessionListComponent);
		expect(mounted.render(80).join("\n")).toContain("frontend · you");
		expect(suppressed).toEqual([true, false]);
		await bus.stop();
	});

	test("a fresh session is refused by the board's w", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, command } = setup(dir);
		if (!command) throw new Error("sessions command not registered");

		const board = mountCustom(ctx, { rows: 24 });
		onRailsSuppressed(pi, () => {});
		await command.handler("", ctx);
		const mounted = board.component();
		// Opening the board is a read: the bus it draws lists nobody, itself included.
		expect(mounted.render(80).join("\n")).toContain("No sessions on this bus yet. `/team join` puts you on it.");

		// `w` sets how mail reaches a session that is already on the bus. One with no record is
		// refused rather than joined: `/team join` is the door, and a read surface must not put
		// a session there by turning its mail on.
		mounted.handleInput("w");
		await waitFor(() => mounted.render(80).join("\n").includes("not on the bus"));
		expect(await createBusStore({ dir }).sessions()).toEqual([]);
		await bus.stop();
	});

	test("reads unread mail and releases its own claim from the board", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, command } = setup(dir);
		if (!command) throw new Error("sessions command not registered");
		await joined(bus, ctx);
		await bus.claim(["src/api"]);

		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s2", sessionName: "integrator" }).ctx as ExtensionContext;
		await joined(peer, peerCtx);
		await peer.send({ to: "frontend", text: "contract v2 landed" });

		const board = mountCustom(ctx, { rows: 24 });
		onRailsSuppressed(pi, () => {});
		await command.handler("", ctx);
		const mounted = board.component();

		mounted.handleInput("\t");
		expect(mounted.render(80).join("\n")).toContain("contract v2 landed");
		mounted.handleInput("\r");
		expect(mounted.render(80).join("\n")).toContain("integrator · message");
		mounted.handleInput("\x1b");
		for (let i = 0; i < 2; i++) mounted.handleInput("\t"); // Inbox → Unaccounted → Claims.
		mounted.handleInput("x");
		expect(mounted.render(80).join("\n")).toContain("Release src/api? y/N");
		mounted.handleInput("y");
		await waitFor(() => mounted.render(80).join("\n").includes("Released src/api."));

		expect(await createBusStore({ dir }).claims()).toEqual([]);
		expect(mounted.render(80).join("\n")).toContain("Released src/api.");
		await peer.stop();
		await bus.stop();
	});

	test("an armed wake raises exactly one turn for new mail", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, customMessages } = setup(dir);
		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s2", sessionName: "integrator" }).ctx as ExtensionContext;
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await joined(peer, peerCtx);

		await bus.register({ wake: true, ...namedFrom(ctx) });
		await peer.send({ to: "frontend", text: "contract v2 merged" });
		await bus.poll();

		expect(customMessages).toHaveLength(1);
		expect(customMessages[0]?.options).toEqual({ triggerTurn: true });
		const notice = customMessages[0]?.message;
		expect(notice?.details.source).toBe("session-bus");
		expect(notice?.content).toContain("[SESSION BUS]");
		expect(notice?.content).toContain("integrator · message · contract v2 merged");

		// The waking run's turn start has no second preview; the waiting file still says its line.
		await bus.poll();
		expect(customMessages).toHaveLength(1);
		expect((await emitFirst(pi, "before_agent_start", {}, ctx))?.message.content).toContain("message waiting");

		await peer.stop();
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
		expect(bus.pending()).toEqual([]);
	});

	test("without wake the notice waits for the next turn, and arrives once", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, customMessages } = setup(dir);
		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s3", sessionName: "verify-billing" }).ctx as ExtensionContext;
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await joined(peer, peerCtx);

		// An armed watch: this case is what reaches a turn, not what wakes one.
		await bus.register(namedFrom(ctx));
		await peer.send({ to: "frontend", kind: "ask", text: "is checkout.ts free?" });
		await bus.poll();
		expect(customMessages).toEqual([]);

		const first = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(first?.message.content).toContain("verify-billing · ask · is checkout.ts free?");
		expect(first?.message.content).toContain(
			"Read them with `session read`; every file is kept, so the read can be repeated.",
		);
		await bus.read(1);
		expect((await emitFirst(pi, "before_agent_start", {}, ctx))?.message.content).toContain("message waiting");
		// The read keeps the file, so the standing line keeps naming it; clearing the mail is a
		// person's door, and the line goes with the file.
		const [kept] = (await bus.peek()).mail;
		if (!kept) throw new Error("the message was not kept");
		await bus.discard([kept.id]);
		expect(await emitFirst(pi, "before_agent_start", {}, ctx)).toBeUndefined();
		await peer.stop();
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
	});

	test("a wake that arrives mid-turn raises one turn once the run settles", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, customMessages } = setup(dir);
		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s4", sessionName: "integrator" }).ctx as ExtensionContext;
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await joined(peer, peerCtx);
		await bus.register({ wake: true, ...namedFrom(ctx) });

		await emit(pi, "agent_start", {}, ctx);
		await peer.send({ to: "frontend", text: "mid-turn" });
		await bus.poll();
		expect(customMessages).toEqual([]);
		expect(bus.pending()).toHaveLength(1);

		await emit(pi, "agent_settled", { aborted: false }, ctx);
		expect(customMessages).toHaveLength(1);
		expect(customMessages[0]?.options).toEqual({ triggerTurn: true });
		expect(customMessages[0]?.message.content).toContain("mid-turn");
		// The settle retry already reported it; the waiting file still says its line.
		expect((await emitFirst(pi, "before_agent_start", {}, ctx))?.message.content).toContain("message waiting");
		// Announcing never consumes, and the read keeps every file: the file still says its line
		// until a person clears it.
		expect((await bus.peek()).mail).toHaveLength(1);

		await peer.stop();
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
	});

	test("an aborted run leaves the inbox wake for the next turn", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, customMessages } = setup(dir);
		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s7", sessionName: "integrator" }).ctx as ExtensionContext;
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await joined(peer, peerCtx);
		await bus.register({ wake: true, ...namedFrom(ctx) });

		await emit(pi, "agent_start", {}, ctx);
		await peer.send({ to: "frontend", text: "after the abort" });
		await bus.poll();
		await emit(pi, "agent_settled", { aborted: true }, ctx);
		expect(customMessages).toEqual([]);
		// The interruption leaves the burst queued rather than consuming it.
		expect(bus.pending()).toHaveLength(1);

		const reported = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(reported?.message.content).toContain("after the abort");

		await peer.stop();
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
	});

	test("arming mid-turn wakes for mail already waiting once the run settles", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, customMessages } = setup(dir);
		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s5", sessionName: "integrator" }).ctx as ExtensionContext;
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await bus.register({ listen: false, ...namedFrom(ctx) });
		await joined(peer, peerCtx);
		await peer.send({ to: "frontend", text: "already here" });

		// The tool call that arms the watch always runs inside a turn.
		await emit(pi, "agent_start", {}, ctx);
		await bus.register({ wake: true, ...namedFrom(ctx) });
		expect(customMessages).toEqual([]);

		await emit(pi, "agent_settled", { aborted: false }, ctx);
		expect(customMessages).toHaveLength(1);
		expect(customMessages[0]?.options).toEqual({ triggerTurn: true });
		expect(customMessages[0]?.message.content).toContain("already here");

		await peer.stop();
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
	});

	test("a plain armed watch waits for the next turn after a settle", async () => {
		const dir = scratchDir(temps, "pi-session-bus-");
		const { pi, bus, ctx, customMessages } = setup(dir);
		const peer = createSessionBus({} as ExtensionAPI, {
			dir,
			repo: { root: "/repo", key: "shared" },
			now: () => 1_000,
			heartbeatMs: 0,
			watchMs: 0,
		});
		const peerCtx = fakeCtx({ cwd: "/repo", sessionId: "s6", sessionName: "integrator" }).ctx as ExtensionContext;
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await joined(peer, peerCtx);
		await bus.register(namedFrom(ctx));

		await emit(pi, "agent_start", {}, ctx);
		await peer.send({ to: "frontend", text: "next turn" });
		await bus.poll();
		await emit(pi, "agent_settled", { aborted: false }, ctx);
		expect(customMessages).toEqual([]);

		const reported = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(reported?.message.content).toContain("next turn");

		await peer.stop();
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
	});
});
