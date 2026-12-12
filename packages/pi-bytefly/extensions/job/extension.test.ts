import { afterEach, describe, expect, jest, test } from "bun:test";
import jobs from "./index.ts";
import { mountDrain } from "../../../../test/helpers/pending.ts";
import { TOOL_NAME } from "./tools.ts";
import { JobListComponent } from "./view/jobs-screen.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { JOB_FINISHED_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { onRailsSuppressed } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi, emit, emitFirst, type AnyHandler, recordSent } from "../../../../test/helpers/fakes.ts";
import { mountCustom } from "../../../../test/helpers/context.ts";
import { makeCtx, jobRecord } from "../../../../test/helpers/fixtures/job.ts";
import { createFakeJobRuntime, type FakeJobRuntime } from "../../../../test/helpers/fixtures/job-runtime.ts";
import { waitFor } from "../../../../test/helpers/process.ts";

/** A context message as the notices case reads it: its source tag and its text. */
interface NoticeMessage {
	content: string;
	details?: { source?: string };
}

const live: FakeJobRuntime[] = [];
afterEach(() => {
	for (const runtime of live.splice(0)) void runtime.shutdown();
});

function setup() {
	const runtime = createFakeJobRuntime();
	live.push(runtime);
	const { pi, tools, commands, handlers } = createFakePi();
	jobs(pi, { runtime });
	// The drain is mounted too: a source no longer sends its own notice, so delivery
	// is the pair's, and these cases prove the pair.
	mountDrain(pi);
	const { ctx, statuses } = makeCtx();
	return { runtime, pi, tools, commands, handlers, ctx, statuses, command: commands.get("jobs") };
}

describe("jobs extension", () => {
	test("each half is switched by its own name", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "watch" }, () => {
			const { pi, tools, commands } = createFakePi();
			jobs(pi);
			expect(tools.has(TOOL_NAME)).toBe(true);
			expect(commands.has("jobs")).toBe(true);
			expect(tools.has("watch")).toBe(false);
			expect(commands.has("watchers")).toBe(false);
		});
		// The other way round: the watch half loads before this half's gate, so a session
		// that turned jobs off keeps its watchers.
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "job" }, () => {
			const { pi, tools, commands } = createFakePi();
			jobs(pi);
			expect(tools.has(TOOL_NAME)).toBe(false);
			expect(commands.has("jobs")).toBe(false);
			expect(tools.has("watch")).toBe(true);
			expect(commands.has("watchers")).toBe(true);
		});
	});

	test("registers the tool and the /jobs command", async () => {
		const { tools, commands } = setup();
		expect(tools.has(TOOL_NAME)).toBe(true);
		expect(commands.has("jobs")).toBe(true);
	});

	test("a /jobs typed before the session load lands lists the primed records", async () => {
		const { runtime, pi, ctx, command } = setup();
		if (!command) throw new Error("the jobs command was not registered");
		const notices: string[] = [];
		ctx.ui.notify = (message: string) => notices.push(message);
		// The load is started, not awaited, so the command is the reader that waits for the cache
		// to prime; holding it proves the command waits rather than listing what is there yet.
		runtime.seed(jobRecord({ label: "build", status: "exited", exitCode: 0, finishedAt: 20, sessionId: "s1" }));
		runtime.holdLoad();
		await emit(pi, "session_start", {}, ctx);
		const typing = command.handler("", ctx);
		await Promise.resolve();
		expect(notices).toHaveLength(0);
		runtime.releaseLoad();
		await typing;
		expect(notices.at(-1)).toContain("build");
	});

	test("loads on session start without painting a chip for an idle table", async () => {
		const { pi, ctx, statuses } = setup();
		for (const handler of (pi.handlers.get("session_start") ?? []) as AnyHandler[]) await handler({}, ctx);
		expect(statuses.has("jobs")).toBe(false);
	});

	test("injects a completion note before the next turn", async () => {
		const { runtime, pi, ctx } = setup();
		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1" }, ctx);
		runtime.finish("j1", 0);

		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.customType).toBe(NOTICE_TYPE);
		expect(result?.message?.display).toBe(true);
		expect(result?.message?.details?.source).toBe("pending");
		// The model reads a count and the command that expands it, not the job's rows.
		expect(result?.message?.content).toContain("- job: 1 background job finished — `job logs <id>`");
		expect(result?.message?.details?.items?.[0]?.label).toBe("job: j1 sleep 1");
	});

	test("publishes a finished job on the event bus", async () => {
		const { runtime, pi, ctx } = setup();
		await emit(pi, "session_start", {}, ctx);
		const seen: unknown[] = [];
		pi.events.on(JOB_FINISHED_CHANNEL, (data: unknown) => seen.push(data));
		await runtime.start({ command: "sleep 1", label: "build" }, ctx);
		runtime.finish("j1", 2);
		expect(seen).toEqual([{ id: "j1", label: "build", status: "failed", exitCode: 2, signal: null }]);
	});

	test("announces and wakes a completion held before the session armed its listeners", async () => {
		const { runtime, pi, ctx } = setup();
		const sent = recordSent(pi);
		const seen: unknown[] = [];
		pi.events.on(JOB_FINISHED_CHANNEL, (data: unknown) => seen.push(data));
		// A store's settled, unreported job arrives with the session's load, before the trigger
		// is armed; the client holds it and replays it once the listener exists.
		runtime.seed(
			jobRecord({ detached: false, wake: true, label: "build", status: "killed", signal: "SIGTERM", finishedAt: 20 }),
		);

		await emit(pi, "session_start", {}, ctx);
		// The held outcome replays while the source is arming, so the drain's answer to
		// that nudge is one microtask behind the session start.
		await Promise.resolve();

		expect(sent).toHaveLength(1);
		expect(sent[0].options.triggerTurn).toBe(true);
		expect(seen).toEqual([{ id: "j1", label: "build", status: "killed", exitCode: null, signal: "SIGTERM" }]);
	});

	test("keeps only the newest injected completion note in context", async () => {
		const { pi, ctx } = setup();
		const note = (source: string, content: string) => ({
			role: "custom",
			customType: NOTICE_TYPE,
			content,
			display: true,
			details: { source, title: content },
		});
		const messages = [
			{ role: "user", content: "hi" },
			note("pending", "old"),
			note("watch", "seen"),
			note("pending", "new"),
		];
		const result = await emitFirst(pi, "context", { messages }, ctx);
		expect(result.messages).toHaveLength(3);
		// Another source's notice is left alone.
		expect(result.messages.some((message: NoticeMessage) => message.details?.source === "watch")).toBe(true);
		expect(
			result.messages
				.filter((message: NoticeMessage) => message.details?.source === "pending")
				.map((message: NoticeMessage) => message.content),
		).toEqual(["new"]);
	});

	test("wakes the agent when a wake job finishes while idle", async () => {
		const { runtime, pi, ctx } = setup();
		const sent = recordSent(pi);

		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1", wake: true }, ctx);
		runtime.finish("j1", 0);

		expect(sent).toHaveLength(1);
		expect(sent[0].options.triggerTurn).toBe(true);
		expect(sent[0].message.customType).toBe(NOTICE_TYPE);
	});

	test("a wake job that finishes during a turn wakes once at settle", async () => {
		const { runtime, pi, ctx } = setup();
		const sent = recordSent(pi);

		await emit(pi, "session_start", {}, ctx);
		await emit(pi, "agent_start", {}, ctx);
		await runtime.start({ command: "sleep 1", wake: true }, ctx);
		runtime.finish("j1", 0);
		expect(sent).toHaveLength(0);

		await emit(pi, "agent_settled", { aborted: false }, ctx);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.options.triggerTurn).toBe(true);
		// The whole line survives as a body only for the job that asked to wake.
		expect(sent[0]?.message.content).toContain("j1 exited");
		// The settle retry already reported it, so the next turn adds nothing.
		expect(await emitFirst(pi, "before_agent_start", {}, ctx)).toBeUndefined();

		// The triggered run starts and settles; a later completion while idle wakes
		// its own turn.
		await emit(pi, "agent_start", {}, ctx);
		await emit(pi, "agent_settled", { aborted: false }, ctx);
		await runtime.start({ command: "sleep 1", wake: true }, ctx);
		runtime.finish("j2", 0);
		expect(sent).toHaveLength(2);
	});

	test("an aborted run leaves a wake job for the next turn", async () => {
		const { runtime, pi, ctx } = setup();
		const sent = recordSent(pi);

		await emit(pi, "session_start", {}, ctx);
		await emit(pi, "agent_start", {}, ctx);
		await runtime.start({ command: "sleep 1", wake: true }, ctx);
		runtime.finish("j1", 0);

		await emit(pi, "agent_settled", { aborted: true }, ctx);
		expect(sent).toHaveLength(0);

		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.content).toContain("j1");
	});

	test("wake reports other pending completions instead of dropping them", async () => {
		const { runtime, pi, ctx } = setup();
		const sent = recordSent(pi);

		await emit(pi, "session_start", {}, ctx);
		// j1 finishes first and is not yet reported; j2 wakes the agent.
		await runtime.start({ command: "a" }, ctx);
		await runtime.start({ command: "b", wake: true }, ctx);
		runtime.finish("j1", 0);
		runtime.finish("j2", 0);

		expect(sent).toHaveLength(1);
		// The count names both completions, and only the waking job carries its line,
		// so the one that finished first is counted rather than dropped.
		expect(sent[0].message.content).toContain("2 background jobs finished");
		expect(sent[0].message.content).toContain("j2 exited");
		const details = sent[0].message.details as { items?: Array<{ label: string }> } | undefined;
		expect(details?.items?.map((item) => item.label)).toEqual(["job: j1 a", "job: j2 b"]);
	});

	test("wakes once when two wake jobs finish in the same tick", async () => {
		const { runtime, pi, ctx } = setup();
		const sent = recordSent(pi);

		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "a", wake: true }, ctx);
		await runtime.start({ command: "b", wake: true }, ctx);
		// Both close before the triggered turn has started, so the second one
		// must queue rather than raise a second turn.
		runtime.finish("j1", 0);
		runtime.finish("j2", 0);

		expect(sent).toHaveLength(1);
		expect(sent[0].options.triggerTurn).toBe(true);
		// The queued completion is still reported when the turn does start.
		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.content).toContain("j2");
	});

	test("a failed wake leaves the completion for the next turn", async () => {
		const { runtime, pi, ctx } = setup();
		pi.sendMessage = () => {
			throw new Error("session busy");
		};
		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1", wake: true }, ctx);
		runtime.finish("j1", 0);

		// The wake send threw, so the completion is still unreported.
		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.content).toContain("j1");
	});

	test("does not wake for a non-wake job", async () => {
		const { runtime, pi, ctx } = setup();
		const sent: unknown[] = [];
		pi.sendMessage = (...args: unknown[]) => sent.push(args);
		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1" }, ctx);
		runtime.finish("j1", 0);
		expect(sent).toHaveLength(0);
	});

	test("re-arms wake handling after a session replacement", async () => {
		const { runtime, pi, ctx } = setup();
		const sent: unknown[] = [];
		pi.sendMessage = (...args: unknown[]) => sent.push(args);
		await emit(pi, "session_start", {}, ctx);
		for (const handler of (pi.handlers.get("session_shutdown") ?? []) as AnyHandler[]) await handler({}, ctx);
		// The runtime is reused on the next session; onFinish must be re-armed.
		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1", wake: true }, ctx);
		runtime.finish("j1", 0);
		expect(sent).toHaveLength(1);
	});

	test("session_tree re-asserts the status chip", async () => {
		const { runtime, pi, ctx, statuses } = setup();
		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1" }, ctx);
		expect(statuses.has("jobs")).toBe(true);
		statuses.delete("jobs");
		await emit(pi, "session_tree", {}, ctx);
		expect(statuses.has("jobs")).toBe(true);
	});

	test("clears the status chips on shutdown", async () => {
		const { runtime, pi, ctx, statuses } = setup();
		await emit(pi, "session_start", {}, ctx);
		await runtime.start({ command: "sleep 1" }, ctx);
		runtime.finish("j1", 1); // unreported failure
		runtime.setStatus(ctx);
		expect(statuses.get("jobs-failure")).toBe("✗ 1");
		for (const handler of (pi.handlers.get("session_shutdown") ?? []) as AnyHandler[]) await handler({}, ctx);
		// The runtime's close is bounded and backgrounded, so the chip clears behind the handler.
		await waitFor(() => !statuses.has("jobs") && !statuses.has("jobs-failure"));
		expect(statuses.has("jobs")).toBe(false);
		expect(statuses.has("jobs-failure")).toBe(false);
	});
});

describe("jobs command", () => {
	test("prints a text summary outside the TUI", async () => {
		const { runtime, ctx, command } = setup();
		await runtime.load(ctx);
		await runtime.start({ command: "sleep 1" }, ctx);
		await command.handler("", ctx);
		expect(ctx.notices.at(-1)?.message).toContain("Jobs (1)");
		expect(ctx.customCalls).toHaveLength(0);
	});

	test("opens the jobs screen in the TUI and restores the rails", async () => {
		const { runtime, pi, ctx, command } = setup();
		ctx.mode = "tui";
		await runtime.load(ctx);
		await runtime.start({ command: "sleep 1" }, ctx);

		const screen = mountCustom(ctx, { rows: 24 });
		const suppressed: boolean[] = [];
		onRailsSuppressed(pi, (value) => suppressed.push(value));

		jest.useFakeTimers();
		try {
			await command.handler("", ctx);
		} finally {
			jest.useRealTimers();
		}

		const component = screen.component();
		expect(component).toBeInstanceOf(JobListComponent);
		expect(component.render(60).join("\n")).toContain("j1");
		expect(suppressed).toEqual([true, false]);
	});
});
