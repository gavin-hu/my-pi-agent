import { afterEach, describe, expect, jest, test } from "bun:test";
import type { ExtensionToolContext, ToolDefinition } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createFakePi, fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { makeCtx, makeHarnessSuite } from "../../../../../test/helpers/fixtures/watch.ts";
import type { SpawnFn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { createWatchRuntime } from "./runtime.ts";
import { registerCommands } from "./commands.ts";
import { registerTools, TOOL_NAME } from "./tools.ts";
import { resultText } from "../../../../../test/helpers/tools.ts";
import type { WatchDetails } from "./types.ts";

const suite = makeHarnessSuite();
afterEach(() => suite.cleanup());

function setup(mode = "print") {
	const h = suite.makeHarness();
	const { pi, tools, commands } = createFakePi();
	registerTools(pi, h.runtime);
	registerCommands(pi, h.runtime);
	const { ctx } = makeCtx({ cwd: h.dir, mode });
	h.runtime.load(ctx);
	return { h, ctx, tool: tools.get(TOOL_NAME), command: commands.get("watchers") };
}

/** The registered `watch` tool: a case passes the fields an action reads, and reads its details. */
type WatchTool = ToolDefinition<TSchema, WatchDetails>;

/**
 * A harness whose spawn throws `thrown`, which is what `children.start` catches and hands back.
 *
 * The fixture's fake child always starts, so a spawn that fails has to be driven from the seam:
 * a function that always throws is assignable to `SpawnFn` because it never returns.
 */
function setupBrokenSpawn(thrown: unknown) {
	const h = suite.makeHarness();
	const spawn: SpawnFn = () => {
		throw thrown;
	};
	const runtime = createWatchRuntime({ spawn, config: DEFAULT_CONFIG, autoClock: false });
	const { pi, tools } = createFakePi();
	registerTools(pi, runtime);
	const { ctx } = makeCtx({ cwd: h.dir });
	runtime.load(ctx);
	return { h, ctx, runtime, tool: tools.get(TOOL_NAME) };
}

/** Execute one `watch` tool call against the harness context. */
function call(tool: WatchTool, ctx: ExtensionToolContext, args: Record<string, unknown>) {
	return tool.execute("t", args, undefined, undefined, ctx);
}

describe("watch tool", () => {
	test("add returns the watcher id and details", async () => {
		const { h, ctx, tool } = setup();
		const path = join(h.dir, "app.log");
		writeFileSync(path, "");
		const result = await call(tool, ctx, { action: "add", path, pattern: "error" });
		expect(result.isError).toBeUndefined();
		expect(result.details.action).toBe("add");
		expect(result.details.watch?.id).toBe("w1");
	});

	test("an add result reads one way for every flag combination", async () => {
		const { ctx, tool } = setup();
		const lines: string[] = [];
		for (const flags of [{}, { caseSensitive: true }, { wake: true }, { caseSensitive: true, wake: true }]) {
			const result = await call(tool, ctx, { action: "add", command: "build", pattern: "FAIL", ...flags });
			expect(result.isError).toBeUndefined();
			lines.push(resultText(result));
		}
		// The pattern line is the one a model copies back, so no badge rides on it; `Wake: on` is the
		// next line, saying the same thing without becoming part of the expression.
		expect(lines[0]).toBe("Watching w1: $ build → /FAIL/i\nRead with `watch matches w1` or `watch logs w1`.");
		expect(lines[1]).toStartWith("Watching w2: $ build → /FAIL/\nRead with");
		expect(lines[2]).toStartWith("Watching w3: $ build → /FAIL/i\nWake: on");
		expect(lines[3]).toStartWith("Watching w4: $ build → /FAIL/\nWake: on");
	});

	test("a rejected add returns an error without state", async () => {
		const { ctx, tool } = setup();
		const result = await call(tool, ctx, { action: "add", pattern: "error" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toMatch(/requires a path or a command/);
	});

	test("an add whose command cannot start answers an error and keeps nothing", async () => {
		// The failure this card exists for: a spawn that throws used to leave an `error` record and
		// answer `Watching w1: …`, so the model read success and then read an empty match list as a
		// clean log. The sentence says which failure happened, because #983's refusals happen before
		// a watcher exists and this one used to happen after.
		const { ctx, runtime, tool } = setupBrokenSpawn(new Error("spawn nope ENOENT"));
		const result = await call(tool, ctx, { action: "add", command: "nope --go", pattern: "x" });
		// The assertion that names the bug first: the reply the model used to read is never built.
		expect(resultText(result)).not.toContain("Watching");
		expect(result.isError).toBe(true);
		expect(resultText(result)).toContain("the command did not start, so nothing is watching: spawn nope ENOENT");
		expect(runtime.list()).toEqual([]);
	});

	test("the same when the spawn throws something that is not an Error", async () => {
		// The seam hands back `String(thrown)` for a non-Error, so the sentence carries whatever it
		// produced rather than a shape this code invented.
		const { ctx, runtime, tool } = setupBrokenSpawn("nope --go: command not found");
		const result = await call(tool, ctx, { action: "add", command: "nope --go", pattern: "x" });
		expect(result.isError).toBe(true);
		expect(resultText(result)).toContain("nothing is watching: nope --go: command not found");
		expect(runtime.list()).toEqual([]);
	});

	test("list reports the watchers", async () => {
		const { h, ctx, tool } = setup();
		const path = join(h.dir, "app.log");
		writeFileSync(path, "");
		await call(tool, ctx, { action: "add", path, pattern: "a" });
		const result = await call(tool, ctx, { action: "list" });
		expect(result.details.watches).toHaveLength(1);
		expect(resultText(result)).toContain("w1");
	});

	test("status reports an unknown id as an error", async () => {
		const { ctx, tool } = setup();
		const result = await call(tool, ctx, { action: "status", id: "w9" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toMatch(/no watcher/);
	});

	test("matches returns appended matches after a tick", async () => {
		const { h, ctx, tool } = setup();
		const path = join(h.dir, "app.log");
		writeFileSync(path, "");
		await call(tool, ctx, { action: "add", path, pattern: "error" });
		appendFileSync(path, "error: boom\n");
		h.runtime.tick();
		const result = await call(tool, ctx, { action: "matches", id: "w1" });
		expect(result.details.matches).toBe("error: boom");
	});

	test("reads a pattern written the way the tool prints one", async () => {
		const { h, ctx, tool } = setup();
		const path = join(h.dir, "app.log");
		writeFileSync(path, "");
		// The reported failure: `/ERROR/` compiled into a regex whose ends are literal slashes,
		// so it matched nothing and an empty `matches` read as a clean log.
		const added = await call(tool, ctx, { action: "add", path, pattern: "/ERROR/" });
		expect(resultText(added).split("\n")[0]).toContain("→ /ERROR/");
		appendFileSync(path, "error: quiet\nERROR: boom\n");
		h.runtime.tick();
		const result = await call(tool, ctx, { action: "matches", id: "w1" });
		expect(result.details.matches).toBe("ERROR: boom");
	});

	test("a flag it cannot honour is refused, rather than matched as text", async () => {
		const { ctx, tool } = setup();
		const result = await call(tool, ctx, { action: "add", command: "build", pattern: "/FAIL/g" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toMatch(/flags are not read/);
	});

	test("logs returns the raw output tail", async () => {
		const { h, ctx, tool } = setup();
		await call(tool, ctx, { action: "add", command: "build", pattern: "FAIL" });
		h.children[0].write("ok\nFAIL: one\n");
		const result = await call(tool, ctx, { action: "logs", id: "w1" });
		expect(result.details.logs).toBe("ok\nFAIL: one");
	});

	test("stop and clear manage watchers", async () => {
		const { ctx, tool } = setup();
		await call(tool, ctx, { action: "add", command: "build", pattern: "x" });
		const stopped = await call(tool, ctx, { action: "stop", id: "w1" });
		expect(stopped.details.stopped).toBe(true);
		const cleared = await call(tool, ctx, { action: "clear" });
		expect(cleared.details.cleared).toBe(1);
	});

	test("status and list name the signal that killed a command", async () => {
		const { h, ctx, tool } = setup();
		await call(tool, ctx, { action: "add", command: "build", pattern: "x" });
		// Node's own account of a killed child: no exit code, and the signal that ended it.
		h.children[0].close(null, "SIGKILL");
		const status = await call(tool, ctx, { action: "status", id: "w1" });
		expect(resultText(status).split("\n")[0]).toBe("w1: exited (SIGKILL)");
		const list = await call(tool, ctx, { action: "list" });
		expect(resultText(list)).toContain("w1  exited (SIGKILL)");
	});

	test("clear refuses a running watcher by id without all", async () => {
		const { ctx, tool } = setup();
		await call(tool, ctx, { action: "add", command: "build", pattern: "x" });
		const result = await call(tool, ctx, { action: "clear", id: "w1" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toMatch(/is running/);
	});

	test("a bare clear names the watcher it left running", async () => {
		const { ctx, tool } = setup();
		await call(tool, ctx, { action: "add", command: "build", pattern: "x" });

		const result = await call(tool, ctx, { action: "clear" });

		// The reply used to answer "Nothing to clear." while w1 kept running, which reads as a tidy table.
		expect(resultText(result)).toBe("w1 is running; pass all:true to stop it.");
		expect(result.details.cleared).toBe(0);
	});

	test("a clear that removed some still names the one it left", async () => {
		const { ctx, tool } = setup();
		await call(tool, ctx, { action: "add", command: "build", pattern: "x" });
		await call(tool, ctx, { action: "add", command: "build", pattern: "y" });
		await call(tool, ctx, { action: "stop", id: "w1" });
		await call(tool, ctx, { action: "stop", id: "w2" });
		await call(tool, ctx, { action: "add", command: "build", pattern: "z" });

		const result = await call(tool, ctx, { action: "clear" });

		// The mixed case is the one the old sentence passed without noticing: a satisfied `Cleared 2`
		// with a third still going, so the reader tidied up and left the watcher they came for.
		expect(resultText(result)).toBe("Cleared 2 watchers. w3 is running; pass all:true to stop it.");
	});

	test("all: false reads exactly as leaving the flag out", async () => {
		const omitted = setup();
		await call(omitted.tool, omitted.ctx, { action: "add", command: "build", pattern: "x" });
		const bare = await call(omitted.tool, omitted.ctx, { action: "clear" });

		const explicit = setup();
		await call(explicit.tool, explicit.ctx, { action: "add", command: "build", pattern: "x" });
		const said = await call(explicit.tool, explicit.ctx, { action: "clear", all: false });

		// The sentence is about what is still running, not about whether the caller typed the flag.
		expect(resultText(said)).toBe(resultText(bare));
	});

	test("a bare clear with nothing running still says nothing to clear", async () => {
		const { ctx, tool } = setup();
		const result = await call(tool, ctx, { action: "clear" });
		expect(resultText(result)).toBe("Nothing to clear.");
	});
});

describe("watch transcript result", () => {
	test("list renders a themed rail with a cap note", () => {
		const { tool } = setup();
		const watches = Array.from({ length: 10 }, (_, i) => ({
			id: `w${i + 1}`,
			label: `watcher ${i + 1}`,
			source: { kind: "file" as const, path: "/tmp/x.log" },
			pattern: "x",
			exclude: [],
			caseSensitive: false,
			wake: false,
			fromStart: false,
			status: "running" as const,
			startedAt: 0,
			linesRead: 0,
			matchCount: 0,
		}));
		const result = { content: [{ type: "text", text: "model" }], details: { action: "list", watches } };
		const lines = tool
			.renderResult(result, { expanded: false, isPartial: false }, fakeTheme, { lastComponent: undefined })
			.render(80);
		expect(lines.some((line: string) => line.includes("w1"))).toBe(true);
		expect(lines.at(-1)).toContain("2 more");
	});

	test("an add result names the watcher and its badges", () => {
		const { tool } = setup();
		const watch = {
			id: "w1",
			label: "ci",
			source: { kind: "file" as const, path: "/tmp/x.log" },
			pattern: "x",
			exclude: [],
			caseSensitive: false,
			wake: true,
			fromStart: true,
			status: "running" as const,
			startedAt: 0,
			linesRead: 0,
			matchCount: 0,
		};
		const result = { content: [{ type: "text", text: "model" }], details: { action: "add", watch } };
		const text = tool
			.renderResult(result, { expanded: false, isPartial: false }, fakeTheme, { lastComponent: undefined })
			.render(80)
			.join("\n");
		expect(text).toContain("w1");
		expect(text).toContain("wake");
		expect(text).toContain("from start");
	});
});

describe("watch command completions", () => {
	test("completes subcommands by prefix", () => {
		const { command } = setup();
		const values = (command.getArgumentCompletions("ma") ?? []).map((item: { value: string }) => item.value);
		expect(values).toEqual(["matches "]);
	});

	test("completes a watcher id after matches", () => {
		const { h, ctx, command } = setup();
		const path = join(h.dir, "app.log");
		writeFileSync(path, "");
		h.runtime.add({ path, pattern: "x", label: "app errors" }, ctx);
		const values = (command.getArgumentCompletions("matches w") ?? []).map((item: { value: string }) => item.value);
		expect(values).toEqual(["w1"]);
	});
});

describe("watch command handler outside the TUI", () => {
	test("lists watchers", async () => {
		const { h, ctx, command } = setup();
		const path = join(h.dir, "app.log");
		writeFileSync(path, "");
		h.runtime.add({ path, pattern: "x" }, ctx);
		await command.handler("list", ctx);
		expect(ctx.notices.at(-1)?.message).toContain("Watchers (1)");
	});

	test("warns when matches has no id", async () => {
		const { ctx, command } = setup();
		await command.handler("matches", ctx);
		expect(ctx.notices.at(-1)?.message).toBe("/watchers matches <id>");
	});

	test("reports an unknown id as an error", async () => {
		const { ctx, command } = setup();
		await command.handler("matches w9", ctx);
		expect(ctx.notices.at(-1)).toEqual({ message: 'no watcher "w9".', kind: "error" });
	});

	test("shows the logged tail", async () => {
		const { h, ctx, command } = setup();
		h.runtime.add({ command: "build", pattern: "FAIL" }, ctx);
		h.children[0].write("ok\nFAIL: one\n");
		await command.handler("logs w1", ctx);
		expect(ctx.notices.at(-1)?.message).toBe("ok\nFAIL: one");
	});

	test("stops a watcher by id", async () => {
		const { h, ctx, command } = setup();
		h.runtime.add({ command: "build", pattern: "x" }, ctx);
		await command.handler("stop w1", ctx);
		expect(ctx.notices.at(-1)?.message).toBe("Stopped w1.");
	});

	test("clears stopped watchers with all", async () => {
		const { h, ctx, command } = setup();
		h.runtime.add({ command: "build", pattern: "x" }, ctx);
		h.runtime.stop("w1");
		await command.handler("clear all", ctx);
		expect(ctx.notices.at(-1)?.message).toBe("Cleared 1.");
	});
});

describe("watch command screen", () => {
	test("the refresh timer does not poll the runtime", async () => {
		const { h, ctx, command } = setup("tui");
		let ticks = 0;
		h.runtime.tick = () => {
			ticks++;
		};

		await command.handler("", ctx);
		const factory = ctx.customCalls.at(-1);
		expect(typeof factory).toBe("function");

		jest.useFakeTimers();
		try {
			const component = factory({ requestRender: () => {}, terminal: { rows: 24 } }, fakeTheme, {}, () => {});
			jest.advanceTimersByTime(5000);
			expect(ticks).toBe(0);
			component.handleInput("q");
		} finally {
			jest.useRealTimers();
		}
	});
});
