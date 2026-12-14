/**
 * The gate as a session meets it: three surfaces, one refusal, one repair, one index, one command.
 *
 * The two cases worth reading first are the ones a spot-check would make by hand — a `read` passing
 * untouched while the index is the only text injected, and a failed command keeping its own output
 * with the repair appended. The rest pin the surfaces around them: `job` and `watch` judged by the
 * action they name, and the command's three words doing what they say.
 */

import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi, emitFirst } from "../../../../test/helpers/fakes.ts";
import capability, { CAPABILITY_CONTEXT_TYPE, commandOf, existsIn, isCapabilityContext } from "./index.ts";
import { COMMANDS, installLine } from "./register.ts";

/** A session with the gate loaded, its context rooted at this checkout, and the tools it offers. */
function session(tools: readonly string[] = ["read", "bash", "edit", "write", "grep"]) {
	const fake = createFakePi({ allTools: tools.map((name) => ({ name })) });
	capability(fake.pi);
	const { ctx, notifications } = fakeCtx({ cwd: process.cwd() });
	return { fake, ctx, notifications };
}

/** The block a `tool_call` earns, or `undefined` when the call runs. */
async function gate(
	fake: ReturnType<typeof createFakePi>,
	ctx: unknown,
	toolName: string,
	input: Record<string, unknown>,
) {
	const event = { type: "tool_call", toolCallId: "t1", toolName, input };
	return (await emitFirst(fake.pi, "tool_call", event, ctx)) as { block?: boolean; reason?: string } | undefined;
}

/** A finished `bash` result, as Pi reports it. */
function result(text: string, options: { isError?: boolean; exitCode?: number } = {}) {
	const isError = options.isError ?? true;
	return {
		type: "tool_result",
		toolCallId: "t1",
		toolName: "bash",
		input: { command: "x" },
		content: [{ type: "text", text }],
		isError,
		structuredContent: { exit_code: options.exitCode ?? 127 },
	};
}

describe("the gate", () => {
	test("refuses a program, in three lines, and names what to use instead", async () => {
		const { fake, ctx } = session();
		const answer = await gate(fake, ctx, "bash", { command: "python3 -c 'print(1)'" });
		expect(answer?.block).toBe(true);
		const lines = (answer?.reason ?? "").split("\n");
		expect(lines.length).toBe(3);
		expect(lines[1]).toContain("`read`");
		expect(lines[2]).toContain("`question`");
	});

	test("names the search tool the session offers, and drops it when it does not", async () => {
		const wide = session();
		const offered = await gate(wide.fake, wide.ctx, "bash", { command: "python3 -c '1'" });
		expect(offered?.reason).toContain("`grep` to search the tree");

		const narrow = session(["read", "bash", "edit", "write"]);
		const refused = await gate(narrow.fake, narrow.ctx, "bash", { command: "python3 -c '1'" });
		expect(refused?.reason).toContain("`read` to look at a file");
		expect(refused?.reason).not.toContain("grep");
	});

	test("passes a read untouched", async () => {
		const { fake, ctx } = session();
		expect(await gate(fake, ctx, "bash", { command: "rg -n TODO src/" })).toBeUndefined();
		expect(await gate(fake, ctx, "bash", { command: "bun run check" })).toBeUndefined();
	});

	test("refuses a walk over every volume, and passes one with a scope", async () => {
		const { fake, ctx } = session();
		const refused = await gate(fake, ctx, "bash", { command: "find / -name x" });
		expect(refused?.block).toBe(true);
		expect(refused?.reason).toContain("walks every volume.");
		expect(refused?.reason).toContain("`-maxdepth`");
		expect(await gate(fake, ctx, "bash", { command: "find src -name x" })).toBeUndefined();
		expect(await gate(fake, ctx, "bash", { command: "find / -maxdepth 2 -name x" })).toBeUndefined();
	});

	test("passes a script the checkout holds, and refuses one it does not", async () => {
		const { fake, ctx } = session();
		expect(await gate(fake, ctx, "bash", { command: "node package.json" })).toBeUndefined();
		expect(await gate(fake, ctx, "bash", { command: "node /tmp/scratch.js" })).toBeDefined();
	});

	test("judges the action that starts a command, and not the one that reads a log", async () => {
		const { fake, ctx } = session();
		expect(await gate(fake, ctx, "job", { action: "start", command: "python3 -c '1'" })).toBeDefined();
		expect(await gate(fake, ctx, "job", { action: "logs", id: "j1" })).toBeUndefined();
		expect(await gate(fake, ctx, "watch", { action: "add", command: "sed -i 's/a/b/' f.ts" })).toBeDefined();
		expect(await gate(fake, ctx, "watch", { action: "matches", id: "w1" })).toBeUndefined();
	});

	test("reads one field per tool, and nothing else", () => {
		expect(commandOf("bash", { command: "ls" })).toBe("ls");
		expect(commandOf("job", { action: "start", command: "ls" })).toBe("ls");
		expect(commandOf("job", { action: "send", id: "j1", input: "ls" })).toBeUndefined();
		expect(commandOf("watch", { action: "add", command: "ls" })).toBe("ls");
		expect(commandOf("watch", { action: "matches", id: "w1" })).toBeUndefined();
		expect(commandOf("read", { path: "a.ts" })).toBeUndefined();
	});

	test("moves out of the way for the session when the command says so", async () => {
		const { fake, ctx } = session();
		const command = fake.commands.get("capability");
		await command.handler("snippets", ctx);
		expect(await gate(fake, ctx, "bash", { command: "python3 -c '1'" })).toBeUndefined();
		await command.handler("snippets", ctx);
		expect(await gate(fake, ctx, "bash", { command: "python3 -c '1'" })).toBeDefined();
		await command.handler("off", ctx);
		expect(await gate(fake, ctx, "bash", { command: "python3 -c '1'" })).toBeUndefined();
	});

	test("starts a resumed session with the gate on again", async () => {
		const { fake, ctx } = session();
		await fake.commands.get("capability").handler("off", ctx);
		await emitFirst(fake.pi, "session_start", { type: "session_start" }, ctx);
		expect(await gate(fake, ctx, "bash", { command: "python3 -c '1'" })).toBeDefined();
	});

	test("registers nothing at all when the pack disables it", async () => {
		const fake = createFakePi();
		await withEnv({ PI_DISABLED_EXTENSIONS: "capability" }, () => capability(fake.pi));
		expect(fake.handlers.get("tool_call")).toBeUndefined();
		expect(fake.commands.get("capability")).toBeUndefined();
	});
});

describe("the repair", () => {
	test("appends the install line after the shell's own output, and keeps it verbatim", async () => {
		const { fake, ctx } = session();
		const before = "bash: ffmpeg: command not found\n\nCommand exited with code 127";
		const patch = (await emitFirst(fake.pi, "tool_result", result(before), ctx)) as
			| { content?: Array<{ text: string }>; structuredContent?: unknown }
			| undefined;
		const text = patch?.content?.[0]?.text ?? "";
		const row = COMMANDS.find((command) => command.name === "ffmpeg");
		expect(text.startsWith(before)).toBe(true);
		// The line is the register's, read for the platform that ran the command: Homebrew on macOS, apt on Linux.
		expect(text).toContain(`\`${row === undefined ? "" : installLine(row, process.platform)}\``);
		expect(patch?.structuredContent).toEqual({ exit_code: 127 });
	});

	test("leaves a successful call exactly as it was", async () => {
		const { fake, ctx } = session();
		expect(await emitFirst(fake.pi, "tool_result", result("ok", { isError: false, exitCode: 0 }), ctx)).toBeUndefined();
	});

	test("fires once, because a second pass sees its own sentence", async () => {
		const { fake, ctx } = session();
		const once = (await emitFirst(fake.pi, "tool_result", result("bash: ffmpeg: command not found"), ctx)) as {
			content: Array<{ text: string }>;
		};
		const twice = await emitFirst(fake.pi, "tool_result", result(once.content[0]?.text ?? ""), ctx);
		expect(twice).toBeUndefined();
	});

	test("is not the read tool's business", async () => {
		const { fake, ctx } = session();
		const event = { ...result("bash: ffmpeg: command not found"), toolName: "read" };
		expect(await emitFirst(fake.pi, "tool_result", event, ctx)).toBeUndefined();
	});

	test("reads a powershell result, whose shell is not bash and whose failure is still this one", async () => {
		const { fake, ctx } = session();
		const output = "'ffmpeg' is not recognized as an internal or external command, operable program or batch file.";
		const event = { ...result(output, { exitCode: 9009 }), toolName: "powershell" };
		const patch = (await emitFirst(fake.pi, "tool_result", event, ctx)) as
			| { content?: Array<{ text: string }>; structuredContent?: unknown }
			| undefined;
		const row = COMMANDS.find((command) => command.name === "ffmpeg");
		const line = row === undefined ? "" : installLine(row, process.platform);
		expect(patch?.content?.[0]?.text).toContain(`\`${line}\``);
		expect(patch?.structuredContent).toEqual({ exit_code: 9009 });
	});
});

describe("the temporary directory", () => {
	const temp = tmpdir();

	test("answers no for a script there, and no for its spelling in another case", () => {
		// The file is real, so on a case-insensitive filesystem an unfolded compare would find it: the
		// rule that answers no here is the temp check, not the filesystem's.
		const path = join(temp, `capability-gate-${randomUUID()}.py`);
		writeFileSync(path, "");
		try {
			const exists = existsIn("/", "win32");
			expect(exists(path)).toBe(false);
			expect(exists(path.toUpperCase())).toBe(false);
		} finally {
			rmSync(path, { force: true });
		}
	});

	test("still finds a script the checkout holds, and only one it holds", () => {
		const exists = existsIn(process.cwd(), "win32");
		expect(exists("package.json")).toBe(true);
		expect(exists("missing-script.py")).toBe(false);
	});
});

describe("the index", () => {
	test("is one message per session, carrying the gate's lines under its own type", async () => {
		const { fake, ctx } = session();
		const injected = (await emitFirst(fake.pi, "before_agent_start", { type: "before_agent_start" }, ctx)) as {
			message: { customType: string; content: string; display: boolean };
		};
		expect(injected.message.customType).toBe(CAPABILITY_CONTEXT_TYPE);
		expect(injected.message.display).toBe(false);
		expect(injected.message.content).toContain("ffmpeg");
		expect(injected.message.content).toContain("/capability snippets");
		// The injected text is the contract, so the roster's removal has to reach it too: the tools are
		// the harness's to print, and this message must not name one.
		expect(injected.message.content).not.toContain("read_doc");
	});

	test("is not injected once the person has turned the gate off", async () => {
		const { fake, ctx } = session();
		await fake.commands.get("capability").handler("off", ctx);
		expect(await emitFirst(fake.pi, "before_agent_start", { type: "before_agent_start" }, ctx)).toBeUndefined();
	});

	test("keeps only its newest copy, and keeps a message that quotes it", async () => {
		const { fake, ctx } = session();
		const older = { customType: CAPABILITY_CONTEXT_TYPE, content: "Capabilities: use a tool" };
		const quoted = { role: "user", content: "Capabilities: use a tool before a shell command." };
		const newer = { customType: CAPABILITY_CONTEXT_TYPE, content: "Capabilities: use a tool" };
		const kept = (await emitFirst(fake.pi, "context", { type: "context", messages: [older, quoted, newer] }, ctx)) as {
			messages: unknown[];
		};
		expect(kept.messages.length).toBe(2);
		expect(kept.messages.includes(quoted)).toBe(true);
	});

	test("is pruned away when the gate is off, so nothing stale outlives the switch", async () => {
		const { fake, ctx } = session();
		await fake.commands.get("capability").handler("off", ctx);
		const ours = { customType: CAPABILITY_CONTEXT_TYPE, content: "Capabilities: use a tool" };
		const kept = (await emitFirst(fake.pi, "context", { type: "context", messages: [ours] }, ctx)) as {
			messages: unknown[];
		};
		expect(kept.messages).toEqual([]);
	});

	test("is the same text the command prints", async () => {
		const { fake, ctx, notifications } = session();
		await fake.commands.get("capability").handler("", ctx);
		const injected = (await emitFirst(fake.pi, "before_agent_start", { type: "before_agent_start" }, ctx)) as {
			message: { content: string };
		};
		expect(notifications[0]).toContain(injected.message.content);
	});

	test("tells the person when it does not know the word", async () => {
		const { fake, ctx, notifications } = session();
		await fake.commands.get("capability").handler("bogus", ctx);
		expect(notifications[0]).toContain("takes on, off or snippets");
	});

	test("is recognised by its custom type, never by its text", () => {
		expect(isCapabilityContext({ customType: CAPABILITY_CONTEXT_TYPE })).toBe(true);
		expect(isCapabilityContext({ role: "user", content: "Capabilities: use a tool" })).toBe(false);
	});
});
