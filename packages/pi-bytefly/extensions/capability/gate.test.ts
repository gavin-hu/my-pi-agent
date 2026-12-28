/**
 * The gate's own hooks: what `tool_call` blocks, what the first TUI selector decides, what
 * `/capability` prints, how the injected context is pruned, and where `existsIn` draws its line.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { GATE_CHOICES } from "./dialog.ts";
import capability, { CAPABILITY_CONTEXT_TYPE, existsIn, isCapabilityContext, temporaryIn } from "./index.ts";

interface RegisteredCommand {
	handler: (args: unknown, ctx: unknown) => unknown;
	getArgumentCompletions?: (prefix: string) => unknown;
}

type RawHandler = (event: unknown, ctx: unknown) => unknown;

interface ToolResult {
	block?: boolean;
	reason?: string;
}

interface Ui {
	select?: (title: string, choices: string[]) => Promise<string | undefined>;
	notify: (text: string, level: string) => void;
}

interface Ctx {
	cwd: string;
	mode: string;
	hasUI: boolean;
	ui: Ui;
}

const ALL_TOOLS = [
	"bash",
	"job",
	"read",
	"grep",
	"find",
	"edit",
	"write",
	"question",
	"git",
	"worktree",
	"tool_search",
].map((name) => ({ name }));

const tempDir = mkdtempSync(join(tmpdir(), "bytefly-capability-gate-"));
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

function harness(select?: (title: string, choices: string[]) => Promise<string | undefined>) {
	const handlers = new Map<string, RawHandler>();
	const commands = new Map<string, RegisteredCommand>();
	const notes: { text: string; level: string }[] = [];
	const titles: { title: string; choices: string[] }[] = [];
	const pi = {
		on: (name: string, fn: RawHandler) => {
			handlers.set(name, fn);
			return () => {};
		},
		registerCommand: (name: string, options: RegisteredCommand) => {
			commands.set(name, options);
		},
		getAllTools: () => ALL_TOOLS,
		getActiveTools: () => ALL_TOOLS.map((tool) => tool.name),
		exec: async () => {
			throw new Error("unexpected exec");
		},
	} as unknown as ExtensionAPI;
	capability(pi);
	const handler = (name: string): RawHandler => {
		const found = handlers.get(name);
		if (found === undefined) throw new Error(`capability registered no ${name} handler`);
		return found;
	};
	const command = (name: string): RegisteredCommand => {
		const found = commands.get(name);
		if (found === undefined) throw new Error(`capability registered no ${name} command`);
		return found;
	};
	const ctx = (overrides: Partial<Ctx> = {}): Ctx => ({
		cwd: process.cwd(),
		mode: "print",
		hasUI: false,
		ui: {
			notify: (text, level) => {
				notes.push({ text, level });
			},
			...(select === undefined
				? {}
				: {
						select: async (title: string, choices: string[]) => {
							titles.push({ title, choices });
							return select(title, choices);
						},
					}),
		},
		...overrides,
	});
	return {
		ctx,
		notes,
		titles,
		handler,
		call: async (event: unknown, context: Ctx = ctx()) =>
			(await Promise.resolve(handler("tool_call")(event, context))) as ToolResult | undefined,
		result: (event: unknown) => handler("tool_result")(event, undefined) as unknown,
		context: (messages: unknown[]) =>
			handler("context")({ messages }, undefined) as { messages: unknown[] } | undefined,
		before: (event: unknown, context: Ctx = ctx()) =>
			Promise.resolve(handler("before_agent_start")(event, context)) as Promise<{ message?: unknown } | undefined>,
		run: async (args: string, context: Ctx = ctx()) =>
			await Promise.resolve(command("capability").handler(args, context)),
		completions: (prefix: string) => command("capability").getArgumentCompletions?.(prefix),
	};
}

const bash = (command: string) => ({ toolName: "bash", input: { command } });

describe("the tool_call gate", () => {
	test("blocks a program headless with the three-line packet", async () => {
		const gate = harness();
		const verdict = await gate.call(bash("python3 -c 'print(1)'"));
		expect(verdict?.block).toBe(true);
		const lines = (verdict?.reason ?? "").split("\n");
		expect(lines).toHaveLength(3);
		expect(lines[0]).toContain("is a program, not a command.");
		expect(lines[1]).toContain("`read` to look at a file");
		expect(lines[2]).toContain("/capability snippets");
		expect(gate.titles).toHaveLength(0);
	});

	test("allows a command and ignores tools that cannot run one", async () => {
		const gate = harness();
		expect(await gate.call(bash("bun test"))).toBeUndefined();
		expect(await gate.call({ toolName: "read", input: { command: "python3 -c '1'" } })).toBeUndefined();
	});

	test("asks existsIn against the active worktree root", async () => {
		const main = mkdtempSync(join(tmpdir(), "bytefly-capability-main-"));
		const worktree = mkdtempSync(join(tmpdir(), "bytefly-capability-worktree-"));
		const previous = process.env[ENV_ROOT];
		try {
			mkdirSync(worktree, { recursive: true });
			writeFileSync(join(worktree, "tool.py"), "print(1)\n");
			process.env[ENV_ROOT] = worktree;
			const gate = harness();
			expect(await gate.call(bash("python3 tool.py"), gate.ctx({ cwd: main }))).toBeUndefined();
		} finally {
			if (previous === undefined) delete process.env[ENV_ROOT];
			else process.env[ENV_ROOT] = previous;
			rmSync(main, { recursive: true, force: true });
			rmSync(worktree, { recursive: true, force: true });
		}
	});

	test("judges job start, and not the other job actions", async () => {
		const gate = harness();
		const start = await gate.call({ toolName: "job", input: { action: "start", command: "node -e '1'" } });
		expect(start?.block).toBe(true);
		expect(await gate.call({ toolName: "job", input: { action: "status" } })).toBeUndefined();
	});

	test("scopes the install hint to the refused fragment, not the whole line", async () => {
		const gate = harness();
		const unrelated = await gate.call(bash("echo ffmpeg && python3 -c 'print(1)'"));
		expect(unrelated?.reason).not.toContain("ffmpeg");
		const related = await gate.call(bash("python3 -c 'resize(\"a.png\", 1, 1)'"));
		expect(related?.reason).toContain("`magick` does that");
	});
});

describe("the first-refusal dialog", () => {
	const tui = (choice: string) => harness(async () => choice);

	test("use-tool and cancel both block, and the dialog opens only once", async () => {
		for (const choice of [GATE_CHOICES[0], GATE_CHOICES[4]]) {
			const gate = tui(choice);
			const first = await gate.call(bash("python3 -c '1'"), gate.ctx({ mode: "tui", hasUI: true }));
			expect(first?.block).toBe(true);
			expect(gate.titles).toHaveLength(1);
			const second = await gate.call(bash("node -e '1'"), gate.ctx({ mode: "tui", hasUI: true }));
			expect(second?.block).toBe(true);
			expect(gate.titles).toHaveLength(1);
		}
	});

	test("allow-once runs this call and blocks the next without asking again", async () => {
		const gate = tui(GATE_CHOICES[1]);
		expect(await gate.call(bash("python3 -c '1'"), gate.ctx({ mode: "tui", hasUI: true }))).toBeUndefined();
		const next = await gate.call(bash("node -e '1'"), gate.ctx({ mode: "tui", hasUI: true }));
		expect(next?.block).toBe(true);
		expect(gate.titles).toHaveLength(1);
	});

	test("allow-session lets fragments through for the rest of the session", async () => {
		const gate = tui(GATE_CHOICES[2]);
		expect(await gate.call(bash("python3 -c '1'"), gate.ctx({ mode: "tui", hasUI: true }))).toBeUndefined();
		expect(await gate.call(bash("node -e '1'"), gate.ctx({ mode: "tui", hasUI: true }))).toBeUndefined();
		await gate.run("", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("gate on, snippets allowed");
	});

	test("gate-off stops blocking, injecting and nudging", async () => {
		const gate = tui(GATE_CHOICES[3]);
		expect(await gate.call(bash("python3 -c '1'"), gate.ctx({ mode: "tui", hasUI: true }))).toBeUndefined();
		expect(await gate.call(bash("python3 -c '1'"))).toBeUndefined();
		const before = await gate.before({ systemPromptOptions: { promptGuidelines: [], hiddenTools: [] } });
		expect(before).toBeUndefined();
		expect(
			gate.result({ toolName: "bash", input: { command: "git status" }, content: [], isError: false }),
		).toBeUndefined();
	});
});

describe("the /capability command and injected context", () => {
	test("prints state, environment and contract, and rejects an unknown verb", async () => {
		const gate = harness();
		await gate.run("", gate.ctx());
		const info = gate.notes.at(-1);
		expect(info?.level).toBe("info");
		expect(info?.text).toContain("gate on, snippets refused");
		expect(info?.text).toContain("env      ");
		expect(info?.text).toContain("Capabilities: use a tool before a shell command.");

		await gate.run("wat", gate.ctx());
		const warning = gate.notes.at(-1);
		expect(warning?.level).toBe("warning");
		expect(warning?.text).toContain("takes on, off or snippets");
	});

	test("off hides the contract, on restores it, and snippets toggles", async () => {
		const gate = harness();
		await gate.run("off", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("gate off");
		expect(gate.notes.at(-1)?.text).not.toContain("Capabilities:");
		await gate.run("on", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("Capabilities:");
		await gate.run("snippets", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("snippets allowed");
		await gate.run("snippets", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("snippets refused");
	});

	test("offers the three verbs and nothing else", () => {
		const gate = harness();
		expect(gate.completions("o")).toEqual([
			{ value: "on", label: "on" },
			{ value: "off", label: "off" },
		]);
		expect(gate.completions("")).toEqual([
			{ value: "on", label: "on" },
			{ value: "off", label: "off" },
			{ value: "snippets", label: "snippets" },
		]);
		expect(gate.completions("on x")).toBeNull();
	});

	test("keeps only the newest capability context, and drops all when the gate is off", async () => {
		const gate = harness();
		const user = { role: "user", content: "hi" };
		const first = { customType: CAPABILITY_CONTEXT_TYPE, content: "one" };
		const second = { customType: CAPABILITY_CONTEXT_TYPE, content: "two" };
		expect(isCapabilityContext(first)).toBe(true);
		expect(isCapabilityContext(user)).toBe(false);
		expect(gate.context([user, first, second])?.messages).toEqual([user, second]);
		expect(gate.context([user])).toBeUndefined();

		await gate.run("off", gate.ctx());
		expect(gate.context([user, first, second])?.messages).toEqual([user]);
		expect(gate.context([user])).toBeUndefined();
	});
});

describe("where a script lives and where output goes", () => {
	test("accepts a file inside the checkout and rejects paths outside it", () => {
		const cwd = process.cwd();
		const inside = existsIn(cwd);
		expect(inside("package.json")).toBe(true);
		expect(inside(join(cwd, "package.json"))).toBe(true);
		expect(inside("-")).toBe(false);
		const outside = process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/hosts";
		expect(inside(outside)).toBe(false);
	});

	test("rejects a script under a temporary root, even when it is the cwd", () => {
		const file = join(tempDir, "scratch.py");
		writeFileSync(file, "print(1)");
		expect(existsIn(process.cwd())(file)).toBe(false);
		expect(existsIn(tempDir)("scratch.py")).toBe(false);
	});

	test("calls a temporary output path temporary, and a checkout path not", () => {
		const temporary = temporaryIn(process.cwd());
		expect(temporary(join(tmpdir(), "out.log"))).toBe(true);
		if (process.platform !== "win32") expect(temporary("/tmp/out.log")).toBe(true);
		expect(temporary(resolve(process.cwd(), "out.log"))).toBe(false);
	});
});
