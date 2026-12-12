import { afterEach, describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { WATCH_MATCH_CHANNEL } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { NOTICE_TYPE } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { createFakePi, emit, emitFirst, fakeTheme } from "../../../../../../test/helpers/fakes.ts";
import { withEnv } from "../../../../../../test/helpers/env.ts";
import { makeCtx, makeHarnessSuite, makeWatchRecord as record } from "../../../../../../test/helpers/fixtures/watch.ts";
import { waitFor } from "../../../../../../test/helpers/process.ts";
import { DEFAULT_CONFIG } from "../config.ts";
import { registerWatch as watch, watchBurst } from "../register.ts";
import { mountDrain } from "../../../../../../test/helpers/pending.ts";
import { TOOL_NAME } from "../tools.ts";
import { WatchResult } from "../render.ts";
import { WatchListComponent } from "./watch-screen.ts";
import type { PendingMatch } from "../types.ts";
import { createUiController } from "../ui.ts";

const suite = makeHarnessSuite();
afterEach(() => suite.cleanup());

function setup() {
	const h = suite.makeHarness();
	const { pi, tools, commands, handlers, customMessages } = createFakePi();
	watch(pi, { runtime: h.runtime });
	// Delivery is the drain's now, so the pair is what these cases prove.
	mountDrain(pi);
	const { ctx, statuses, notices } = makeCtx();
	return { h, pi, tools, commands, handlers, customMessages, ctx, statuses, notices };
}

describe("watch extension", () => {
	test("registers nothing when disabled", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "watch" }, () => {
			const { pi, tools, commands, handlers } = createFakePi();
			watch(pi);
			expect(tools.size).toBe(0);
			expect(commands.size).toBe(0);
			expect(handlers.size).toBe(0);
		});
	});

	test("registers the tool and the /watchers command", () => {
		const { tools, commands } = setup();
		expect(tools.has(TOOL_NAME)).toBe(true);
		expect(commands.has("watchers")).toBe(true);
	});

	test("injects matched lines before the next turn", async () => {
		const { h, pi, ctx } = setup();
		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL", label: "ci" }, ctx);
		h.children[0].write("FAIL: one\n");

		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.customType).toBe(NOTICE_TYPE);
		expect(result?.message?.display).toBe(true);
		expect(result?.message?.details?.source).toBe("pending");
		// A watched line is never a body: the count plus `watch matches` is the answer.
		expect(result?.message?.content).toContain("- watch: 1 watched line matched — `watch matches <id>`");
		expect(result?.message?.content).not.toContain("FAIL: one");
		expect(result?.message?.details?.items?.[0]?.detail).toBe("FAIL: one");
	});

	test("wakes the agent when a wake watcher matches while idle", async () => {
		const { h, pi, customMessages, ctx } = setup();
		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL", wake: true }, ctx);
		h.children[0].write("FAIL\n");

		expect(customMessages).toHaveLength(1);
		expect(customMessages[0].options).toMatchObject({ triggerTurn: true });
		expect(customMessages[0].message.customType).toBe(NOTICE_TYPE);
	});

	test("a mid-turn match wakes once when the run settles, carrying the burst", async () => {
		const { h, pi, ctx, customMessages } = setup();
		const seen: unknown[] = [];
		pi.events.on(WATCH_MATCH_CHANNEL, (data: unknown) => seen.push(data));

		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL", label: "ci", wake: true }, ctx);

		// Both matches arrive during a run; the settle retry raises one turn for the
		// whole burst, describing its newest match.
		await emit(pi, "agent_start", {}, ctx);
		h.children[0].write("FAIL: one\n");
		h.children[0].write("FAIL: two\n");
		expect(seen).toEqual([]);
		expect(customMessages).toHaveLength(0);

		await emit(pi, "agent_settled", { aborted: false }, ctx);

		expect(customMessages).toHaveLength(1);
		expect(customMessages[0]?.options).toMatchObject({ triggerTurn: true });
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({ count: 2, label: "ci", line: "FAIL: two" });
		expect((seen[0] as { watcherId: string }).watcherId).toMatch(/^w\d+$/);
		// The settle retry already reported it, so the next turn adds nothing.
		expect(await emitFirst(pi, "before_agent_start", {}, ctx)).toBeUndefined();
	});

	test("an aborted run leaves a wake match for the next turn", async () => {
		const { h, pi, ctx, customMessages } = setup();
		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL", wake: true }, ctx);
		await emit(pi, "agent_start", {}, ctx);
		h.children[0].write("FAIL\n");

		await emit(pi, "agent_settled", { aborted: true }, ctx);
		expect(customMessages).toHaveLength(0);

		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.content).toContain("1 watched line matched");
	});

	test("does not announce a match it did not wake for", async () => {
		const { h, pi, ctx } = setup();
		const seen: unknown[] = [];
		pi.events.on(WATCH_MATCH_CHANNEL, (data: unknown) => seen.push(data));

		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("FAIL\n");

		expect(seen).toEqual([]);
	});

	test("a throwing listener still wakes the agent", async () => {
		const { h, pi, customMessages, ctx } = setup();
		pi.events.on(WATCH_MATCH_CHANNEL, () => {
			throw new Error("listener exploded");
		});

		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL", wake: true }, ctx);
		h.children[0].write("FAIL\n");

		expect(customMessages).toHaveLength(1);
	});

	test("does not wake for a non-wake watcher", async () => {
		const { h, pi, customMessages, ctx } = setup();
		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("FAIL\n");
		expect(customMessages).toHaveLength(0);
	});

	test("a failed wake leaves the match for the next turn", async () => {
		const { h, pi, ctx } = setup();
		pi.sendMessage = () => {
			throw new Error("busy");
		};
		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL", wake: true }, ctx);
		h.children[0].write("FAIL\n");

		const result = await emitFirst(pi, "before_agent_start", {}, ctx);
		expect(result?.message?.content).toContain("1 watched line matched");
	});

	test("keeps only the newest injected match note in context", async () => {
		const { pi, ctx } = setup();
		const note = (content: string) => ({
			role: "custom",
			customType: NOTICE_TYPE,
			content,
			display: true,
			details: { source: "pending", title: content },
		});
		const messages = [{ role: "user", content: "hi" }, note("old"), note("new")];
		const result = await emitFirst(pi, "context", { messages }, ctx);
		expect(result.messages).toHaveLength(2);
		expect(
			result.messages
				.filter((message: { details?: { source?: string } }) => message.details?.source === "pending")
				.map((message: { content: string }) => message.content),
		).toEqual(["new"]);
	});

	test("clears the status chips on shutdown", async () => {
		const { h, pi, ctx, statuses } = setup();
		await emit(pi, "session_start", {}, ctx);
		h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("FAIL\n");
		h.runtime.setStatus(ctx);
		expect(statuses.get(STATUS_KEYS.watch)).toBe(`${GLYPHS.target} 1`);
		expect(statuses.get(STATUS_KEYS.watchMatches)).toBe(`${GLYPHS.warn} 1`);

		await emit(pi, "session_shutdown", {}, ctx);
		// The runtime's close is bounded and backgrounded, so the chip clears behind the handler.
		await waitFor(() => !statuses.has(STATUS_KEYS.watch) && !statuses.has(STATUS_KEYS.watchMatches));
		expect(statuses.has(STATUS_KEYS.watch)).toBe(false);
		expect(statuses.has(STATUS_KEYS.watchMatches)).toBe(false);
	});
});

describe("watchBurst", () => {
	test("rows are capped at the drawer's budget while the count stays whole", () => {
		const matches: PendingMatch[] = Array.from({ length: 25 }, (_, i) => ({
			watcherId: "w1",
			label: "ci",
			seq: i + 1,
			line: `line ${i + 1}`,
			at: i,
		}));
		const burst = watchBurst(matches, () => false);
		expect(burst.count).toBe(25);
		expect(burst.headline).toBe("25 watched lines matched");
		expect(burst.rows).toHaveLength(20);
		expect(burst.rows.at(-1)?.detail).toBe("line 20");
		// The seq is what a settle names, so those are the ids.
		expect(burst.ids).toHaveLength(25);
		expect(burst.ids[0]).toBe("1");
		// A log line is never a body: the count plus `watch matches` is the whole answer.
		expect(burst.bodies).toBeUndefined();
	});

	test("one wake watcher in the burst asks for the turn, and the oldest match dates it", () => {
		const matches: PendingMatch[] = [
			{ watcherId: "w1", label: "ci", seq: 1, line: "a", at: 30 },
			{ watcherId: "w2", label: "dev", seq: 2, line: "b", at: 10 },
		];
		expect(watchBurst(matches, (match) => match.watcherId === "w2").wake).toBe(true);
		expect(watchBurst(matches, (match) => match.watcherId === "w2").at).toBe(10);
	});
});

describe("watch status chips", () => {
	function controller(getConfig: () => typeof DEFAULT_CONFIG, getUnseen = () => 2) {
		return createUiController({
			getWatches: () => [record(), record({ id: "w2", status: "stopped" })],
			getUnseenMatches: getUnseen,
			getConfig,
		});
	}

	test("counts running watchers and unseen matches", () => {
		const { ctx, statuses } = makeCtx();
		controller(() => DEFAULT_CONFIG).setStatus(ctx);

		expect(statuses.get(STATUS_KEYS.watch)).toBe(`${GLYPHS.target} 1`);
		expect(statuses.get(STATUS_KEYS.watchMatches)).toBe(`${GLYPHS.warn} 2`);
	});

	test("clears both chips when the status is disabled", () => {
		const { ctx, statuses } = makeCtx();
		let config = DEFAULT_CONFIG;
		const ui = controller(() => config);
		ui.attach(ctx);
		ui.paint();
		expect(statuses.has(STATUS_KEYS.watch)).toBe(true);

		config = { ...DEFAULT_CONFIG, showStatus: false };
		ui.paint();
		expect(statuses.has(STATUS_KEYS.watch)).toBe(false);
		expect(statuses.has(STATUS_KEYS.watchMatches)).toBe(false);
	});

	test("notifyMatch names the watcher and the matched line", () => {
		const { ctx, notices } = makeCtx();
		const ui = controller(() => DEFAULT_CONFIG);
		ui.attach(ctx);
		ui.notifyMatch(record(), "error: boom");

		expect(notices.at(-1)).toEqual({ message: "watch w1 (errors) matched: error: boom", kind: "warning" });
	});
});

describe("watch transcript view", () => {
	test("WatchResult list rail carries each watcher's status glyph, id, and label", () => {
		const lines = new WatchResult(
			{ kind: "list", watches: [record(), record({ id: "w2", status: "stopped" })], more: 0 },
			fakeTheme,
		)
			.render(80)
			.join("\n");
		expect(lines).toContain(`${GLYPHS.target} w1`);
		expect(lines).toContain(`${GLYPHS.stopped} w2`);
		expect(lines).toContain("errors");
	});

	test("WatchResult labels the earlier-line note with the caller's kind", () => {
		const lines = new WatchResult({ kind: "lines", label: "output", lines: ["ok"], earlier: 3 }, fakeTheme)
			.render(80)
			.join("\n");
		expect(lines).toContain("3 earlier output");
	});
});

describe("WatchListComponent", () => {
	function build(onDrop: (id: string) => void = () => {}, watch = record()) {
		const watches = [watch];
		return new WatchListComponent(
			() => watches,
			fakeTheme,
			{
				lines: () => ({ lines: ["error: boom"], more: false }),
				drop: async (row) => {
					onDrop(row.id);
					return `Dropped ${row.id}.`;
				},
			},
			() => {},
			() => {},
			24,
		);
	}

	test("renders the header and watcher rows", () => {
		const lines = build().render(80);
		expect(lines[0]).toContain("Watch");
		expect(lines.join("\n")).toContain("w1");
	});

	test("opening a watcher shows its matches", () => {
		const component = build();
		component.handleInput("l");
		expect(component.currentLineId()).toBe("w1");
		expect(component.render(80).join("\n")).toContain("error: boom");
	});

	test("x stops a running watcher after a prompt, and drops a stopped one", () => {
		const dropped: string[] = [];
		const running = build((id) => dropped.push(id));
		running.handleInput("x");
		expect(running.render(80).join("\n")).toContain("Stop w1");
		running.handleInput("y");
		expect(dropped).toEqual(["w1"]);

		const stopped = build((id) => dropped.push(id), record({ id: "w2", status: "stopped" }));
		stopped.handleInput("x");
		expect(stopped.render(80).join("\n")).toContain("Drop w2? Its matches go with it. y/N");
		stopped.handleInput("y");
		expect(dropped).toEqual(["w1", "w2"]);
	});

	test("d and K are not keys: no prompt, no door", () => {
		const dropped: string[] = [];
		for (const key of ["d", "K"]) {
			const component = build((id) => dropped.push(id));
			component.handleInput(key);
			expect(component.render(80).join("\n")).not.toContain("y/N");
		}
		expect(dropped).toEqual([]);
	});
});
