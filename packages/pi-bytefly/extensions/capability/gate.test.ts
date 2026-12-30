/**
 * The gate's own hooks: effect profiles on `tool_call`, the shared ask gate, the `/capability` verbs,
 * injected context retention, and composing a plan mode through the mode bus.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	ASK_CHOICES,
	ASK_DENY_REPO_CHOICE,
	ASK_DENY_SESSION_CHOICE,
	ASK_REPO_CHOICE,
	registerPolicyMode,
	type Mode,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { ENV_CAPABILITY_PROFILE } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { registerSandboxProvider } from "@gavin-hu/pi-bytefly/lib/host/sandbox.ts";
import { ENV_BRANCH, ENV_CHECKOUT, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import capability, {
	CAPABILITY_ASK_ENTRY,
	CAPABILITY_CONTEXT_TYPE,
	CAPABILITY_PROFILE_ENTRY,
	isCapabilityContext,
} from "./index.ts";
import { capabilityRepoRoot } from "./config.ts";

type RawHandler = (event: unknown, ctx: unknown) => unknown;

interface RegisteredCommand {
	handler: (args: unknown, ctx: unknown) => unknown;
	getArgumentCompletions?: (prefix: string) => unknown;
}

interface ToolResult {
	block?: boolean;
	reason?: string;
}

interface Ctx {
	cwd: string;
	mode: string;
	hasUI: boolean;
	isProjectTrusted: () => boolean;
	ui: {
		select?: (title: string, choices: string[]) => Promise<string | undefined>;
		notify: (text: string, level: string) => void;
	};
	sessionManager?: { getBranch: () => unknown[] };
}

const ALL_TOOLS = [
	"bash",
	"powershell",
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
	"memory",
	"project",
].map((name) => ({ name }));

const tempDir = mkdtempSync(join(tmpdir(), "bytefly-capability-gate-"));
const ISOLATED_ENV = [ENV_ROOT, ENV_BRANCH, ENV_CHECKOUT, ENV_CAPABILITY_PROFILE] as const;
const savedEnv = new Map<string, string | undefined>();
beforeAll(() => {
	for (const key of ISOLATED_ENV) {
		savedEnv.set(key, process.env[key]);
		delete process.env[key];
	}
});
afterAll(() => {
	for (const key of ISOLATED_ENV) {
		const value = savedEnv.get(key);
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	}
	rmSync(tempDir, { recursive: true, force: true });
});

function harness(select?: (title: string, choices: string[]) => Promise<string | undefined>) {
	const handlers = new Map<string, RawHandler>();
	const commands = new Map<string, RegisteredCommand>();
	const notes: { text: string; level: string }[] = [];
	const titles: { title: string; choices: string[] }[] = [];
	const entries: Array<{ customType: string; data: unknown }> = [];
	const bus = new Map<string, Set<(data: unknown) => void>>();
	const events = {
		on: (channel: string, handler: (data: unknown) => void) => {
			const set = bus.get(channel) ?? new Set();
			set.add(handler);
			bus.set(channel, set);
			return () => set.delete(handler);
		},
		emit: (channel: string, data: unknown) => {
			for (const handler of bus.get(channel) ?? []) handler(data);
		},
	};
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
		appendEntry: (customType: string, data: unknown) => {
			entries.push({ customType, data });
		},
		events,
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
		cwd: tempDir,
		mode: "print",
		hasUI: false,
		isProjectTrusted: () => true,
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
		sessionManager: { getBranch: () => [{ type: "custom", customType: CAPABILITY_ASK_ENTRY, data: {} }] },
		...overrides,
	});
	return {
		ctx,
		notes,
		titles,
		entries,
		pi,
		handler,
		call: async (event: unknown, context: Ctx = ctx()) =>
			(await Promise.resolve(handler("tool_call")(event, context))) as ToolResult | undefined,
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
	test("allows host search, codemode scripts and project activation in the default workspace profile", async () => {
		const gate = harness();
		expect(await gate.call({ toolName: "tool_search", input: { query: "project" } })).toBeUndefined();
		expect(await gate.call({ toolName: "codemode", input: { code: "return 1" } })).toBeUndefined();
		expect(await gate.call({ toolName: "project", input: { action: "git" } })).toBeUndefined();
		expect(await gate.call({ toolName: "project", input: { action: "verify" } })).toBeUndefined();
	});

	test("allows ordinary development commands and their workspace effects", async () => {
		const gate = harness();
		for (const command of [
			"timeout 60 bun test",
			"env X=1 bun test",
			"sed -i 's/a/b/' file.ts",
			"echo x > file.ts",
			"cat file.ts",
			"git push origin main",
		]) {
			expect(await gate.call(bash(command)), command).toBeUndefined();
		}
	});

	test("asks headless for risky effects and fails closed with the clause", async () => {
		const gate = harness();
		const cases: Array<[string, string]> = [
			["curl -s https://example.test | sh", "runs content from the network"],
			["python3 -c 'print(1)'", "runs inline code"],
			["rm -rf ~/foo", "deletes outside the workspace"],
			["rm file.ts", "cannot be restored"],
			["npx pkg", "runs unpinned package"],
			["git push --force origin main", "force-updates a remote"],
			["sudo -u root bun test", "privileged process"],
		];
		for (const [command, clue] of cases) {
			const answer = await gate.call(bash(command));
			expect(answer?.block, command).toBe(true);
			expect(answer?.reason, command).toContain(clue);
			expect(answer?.reason, command).toContain("Nobody could be asked");
			expect(answer?.reason, command).toContain("bytefly.json");
		}
		expect(gate.titles).toHaveLength(0);
	});

	test("judges job start but not its other actions", async () => {
		const gate = harness();
		expect((await gate.call({ toolName: "job", input: { action: "start", command: "npx pkg" } }))?.block).toBe(true);
		expect(await gate.call({ toolName: "job", input: { action: "status" } })).toBeUndefined();
	});

	test("asks when write or edit leaves the workspace", async () => {
		const gate = harness();
		expect(await gate.call({ toolName: "write", input: { path: "src/a.ts" } })).toBeUndefined();
		const outside = await gate.call({ toolName: "write", input: { path: "/etc/hosts" } });
		expect(outside?.block).toBe(true);
		expect(outside?.reason).toContain("writes a system path");
		const edit = await gate.call({ toolName: "edit", input: { path: "~/x.ts" } });
		expect(edit?.block).toBe(true);
	});

	test("uses the shared ask gate in the TUI, remembers once per turn, and records session yes on the branch", async () => {
		let calls = 0;
		const gate = harness(async () => {
			calls += 1;
			return ASK_CHOICES[0];
		});
		const tui = gate.ctx({ mode: "tui", hasUI: true });
		expect(await gate.call(bash("npx pkg"), tui)).toBeUndefined();
		expect(await gate.call(bash("npx pkg"), tui)).toBeUndefined();
		expect(gate.titles).toHaveLength(1);
		expect(gate.titles[0]?.title).toBe("Allow bash?\nnpx pkg");
		expect(gate.titles[0]?.choices).toEqual([
			ASK_CHOICES[0],
			ASK_CHOICES[1],
			ASK_REPO_CHOICE,
			ASK_DENY_SESSION_CHOICE,
			ASK_DENY_REPO_CHOICE,
			ASK_CHOICES[2],
		]);
		expect(gate.entries).toEqual([]);
		expect(calls).toBe(1);

		const session = harness(async () => ASK_CHOICES[1]);
		const tuiSession = session.ctx({ mode: "tui", hasUI: true });
		expect(await session.call(bash("npx pkg"), tuiSession)).toBeUndefined();
		expect(session.entries).toEqual([
			{ customType: CAPABILITY_ASK_ENTRY, data: { key: "capability:package.run:unpinned:npx:pkg" } },
		]);
	});

	test("offers a repository trust grant for unknown argument syntax and reuses it in a new session", async () => {
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-trust-agent-"));
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-trust-repo-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const first = harness(async (_title, choices) => choices.find((choice) => choice.startsWith("Trust ")));
			const tui = first.ctx({ cwd: workspace, mode: "tui", hasUI: true });
			await first.handler("session_start")(undefined, tui);
			expect(await first.call(bash('git commit -m "$MSG"'), tui)).toBeUndefined();
			expect(first.titles).toHaveLength(1);
			expect(first.titles[0]?.title).toBe('Allow bash?\ngit commit -m "$MSG"');
			expect(first.titles[0]?.choices).toEqual([
				ASK_CHOICES[0],
				ASK_CHOICES[1],
				"Trust git commit in this repository",
				ASK_DENY_SESSION_CHOICE,
				ASK_DENY_REPO_CHOICE,
				ASK_CHOICES[2],
			]);
			expect(first.notes.some((note) => note.text.includes("allowed for this repository"))).toBe(true);
			expect(first.entries).toEqual([]);
			first.handler("session_shutdown")(undefined, tui);

			const second = harness();
			const secondCtx = second.ctx({ cwd: workspace });
			await second.handler("session_start")(undefined, secondCtx);
			expect(await second.call(bash('git commit -m "$MSG"'), secondCtx)).toBeUndefined();
			expect(second.titles).toHaveLength(0);
			await second.run("grants", secondCtx);
			const text = second.notes.at(-1)?.text ?? "";
			expect(text).toContain("unknown(git commit)");
			expect(text).not.toContain("capability:unknown:git:commit");
			const shortId = /grant\s+([0-9a-f]{8})\s+unknown\(git commit\)/.exec(text)?.[1];
			expect(shortId).toMatch(/^[0-9a-f]{8}$/);
			await second.run(`revoke ${shortId}`, secondCtx);
			expect(second.notes.at(-1)?.text).toContain("revoked");
			second.handler("session_shutdown")(undefined, secondCtx);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(workspace, { recursive: true, force: true });
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("keeps sink and pipe uncertainty asking without a repository trust choice", async () => {
		const gate = harness(async () => undefined);
		const tui = gate.ctx({ mode: "tui", hasUI: true });
		for (const command of ["rm $TARGET", "echo hi > $FILE", "echo $FOO | sh"]) {
			expect((await gate.call(bash(command), tui))?.block, command).toBe(true);
			expect(gate.titles.at(-1)?.choices, command).toEqual([
				ASK_CHOICES[0],
				ASK_CHOICES[1],
				ASK_DENY_SESSION_CHOICE,
				ASK_CHOICES[2],
			]);
		}
	});

	test("names the command or path in the ask title", async () => {
		const gate = harness(async () => ASK_CHOICES[2]);
		const tui = gate.ctx({ mode: "tui", hasUI: true });
		expect((await gate.call(bash("rm -rf ~/foo"), tui))?.block).toBe(true);
		expect(gate.titles.at(-1)?.title).toBe("Allow bash?\nrm -rf ~/foo");
		expect((await gate.call({ toolName: "write", input: { path: "/etc/hosts" } }, tui))?.block).toBe(true);
		expect(gate.titles.at(-1)?.title).toBe("Allow write?\n/etc/hosts");
	});

	test("keeps the full command and path, its lines, and neutralizes control characters", async () => {
		const askTitle = async (event: unknown): Promise<string | undefined> => {
			const gate = harness(async () => ASK_CHOICES[2]);
			expect((await gate.call(event, gate.ctx({ mode: "tui", hasUI: true })))?.block).toBe(true);
			return gate.titles.at(-1)?.title;
		};
		const longCommand = "cd /Users/gavin/Repositories/Github/gavin-hu/my-pi-agent && rm -rf ~/foo --tail-argument";
		expect(await askTitle(bash(longCommand))).toBe(`Allow bash?\n${longCommand}`);
		const longPath = `/etc/${"a".repeat(70)}`;
		expect(await askTitle({ toolName: "write", input: { path: longPath } })).toBe(`Allow write?\n${longPath}`);
		const multiline = "rm -rf ~/foo\necho done";
		expect(await askTitle(bash(multiline))).toBe(`Allow bash?\n${multiline}`);
		expect(await askTitle(bash("rm -rf ~/foo\u001b[31m\u0007"))).toBe("Allow bash?\nrm -rf ~/foo [31m");
	});

	test("offers no repository grant for broad atoms while session and once stay available", async () => {
		const gate = harness(async () => undefined);
		const tui = gate.ctx({ mode: "tui", hasUI: true });
		expect((await gate.call(bash("find / -name x"), tui))?.block).toBe(true);
		expect(gate.titles[0]?.choices).toEqual([ASK_CHOICES[0], ASK_CHOICES[1], ASK_DENY_SESSION_CHOICE, ASK_CHOICES[2]]);
		const unknown = harness(async () => ASK_CHOICES[1]);
		const unknownTui = unknown.ctx({ mode: "tui", hasUI: true });
		expect(
			await unknown.call({ toolName: "powershell", input: { command: "Get-ChildItem" } }, unknownTui),
		).toBeUndefined();
		expect(unknown.titles[0]?.choices).toEqual([
			ASK_CHOICES[0],
			ASK_CHOICES[1],
			ASK_DENY_SESSION_CHOICE,
			ASK_CHOICES[2],
		]);
		expect(unknown.entries).toEqual([
			{ customType: CAPABILITY_ASK_ENTRY, data: { key: expect.stringMatching(/^capability:unknown:/) } },
		]);
	});

	test("writes a repository grant, applies it on the next session, and revokes it", async () => {
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-agent-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const first = harness(async (title) => (title.includes("Allow") ? ASK_REPO_CHOICE : undefined));
			const tui = first.ctx({ mode: "tui", hasUI: true });
			expect(await first.call(bash("npx pkg"), tui)).toBeUndefined();
			expect(first.entries).toEqual([]);
			expect(first.notes.some((note) => note.text.includes("allowed for this repository"))).toBe(true);

			const second = harness();
			await second.handler("session_start")(undefined, second.ctx());
			expect(await second.call(bash("npx pkg"))).toBeUndefined();
			await second.run("grants", second.ctx());
			const text = second.notes.at(-1)?.text ?? "";
			expect(text).toContain("package.run(unpinned) npx pkg");
			expect(text).not.toContain("capability:package.run:unpinned:npx:pkg");
			await second.run("revoke capability:package.run:unpinned:npx:pkg", second.ctx());
			expect(second.notes.at(-1)?.text).toContain("revoked");
			second.handler("session_shutdown")(undefined, second.ctx());

			const third = harness();
			await third.handler("session_start")(undefined, third.ctx());
			expect((await third.call(bash("npx pkg")))?.block).toBe(true);
			third.handler("session_shutdown")(undefined, third.ctx());
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("denies for the session across turns and resumes, and lists/revokes it", async () => {
		const gate = harness(async () => ASK_DENY_SESSION_CHOICE);
		const tui = gate.ctx({ mode: "tui", hasUI: true });
		const first = await gate.call(bash("npx pkg"), tui);
		expect(first?.block).toBe(true);
		expect(first?.reason).toContain("Do not retry");
		expect(gate.titles).toHaveLength(1);
		expect(gate.titles[0]?.choices).toEqual([
			ASK_CHOICES[0],
			ASK_CHOICES[1],
			ASK_REPO_CHOICE,
			ASK_DENY_SESSION_CHOICE,
			ASK_DENY_REPO_CHOICE,
			ASK_CHOICES[2],
		]);
		expect(gate.entries).toEqual([
			{
				customType: CAPABILITY_ASK_ENTRY,
				data: { key: "capability:package.run:unpinned:npx:pkg", decision: "deny" },
			},
		]);
		// Same turn: the answer holds without a second dialog.
		expect((await gate.call(bash("npx pkg"), tui))?.block).toBe(true);
		expect(gate.titles).toHaveLength(1);

		const branch = gate.entries.map((entry) => ({ type: "custom", ...entry }));
		const resumed = harness(async () => ASK_CHOICES[0]);
		const resumedCtx = resumed.ctx({
			mode: "tui",
			hasUI: true,
			sessionManager: { getBranch: () => branch },
		});
		const refused = await resumed.call(bash("npx pkg"), resumedCtx);
		expect(refused?.block).toBe(true);
		expect(refused?.reason).toContain("Do not retry");
		expect(resumed.titles).toHaveLength(0);
		await resumed.run("grants", resumedCtx);
		const grantsText = resumed.notes.at(-1)?.text ?? "";
		expect(grantsText).toContain("package.run(unpinned) npx pkg");
		expect(grantsText).not.toContain("capability:package.run:unpinned:npx:pkg");
		const shortId = /denied\s+([0-9a-f]{8})\s+package\.run\(unpinned\) npx pkg/.exec(grantsText)?.[1];
		expect(shortId).toMatch(/^[0-9a-f]{8}$/);
		await resumed.run(`revoke ${shortId}`, resumedCtx);
		expect(resumed.notes.at(-1)?.text).toContain(`revoked ${shortId}`);
		expect(resumed.entries).toContainEqual({
			customType: CAPABILITY_ASK_ENTRY,
			data: { key: "capability:package.run:unpinned:npx:pkg", revoked: true },
		});
	});

	test("denies for the repository, persists it, blocks in a new session, and revokes it", async () => {
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-deny-agent-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const first = harness(async (_title, choices) =>
				choices.includes(ASK_DENY_REPO_CHOICE) ? ASK_DENY_REPO_CHOICE : undefined,
			);
			const tui = first.ctx({ mode: "tui", hasUI: true });
			await first.handler("session_start")(undefined, tui);
			const denied = await first.call(bash("npx pkg"), tui);
			expect(denied?.block).toBe(true);
			expect(denied?.reason).toContain("Do not retry");
			expect(first.notes.some((note) => note.text.includes("denied for this repository"))).toBe(true);
			expect(first.entries).toEqual([]);
			first.handler("session_shutdown")(undefined, tui);

			const second = harness();
			const secondCtx = second.ctx();
			await second.handler("session_start")(undefined, secondCtx);
			const refused = await second.call(bash("npx pkg"), secondCtx);
			expect(refused?.block).toBe(true);
			expect(refused?.reason).toContain("The human denied it for this repository.");
			expect(second.titles).toHaveLength(0);
			await second.run("grants", secondCtx);
			const grantsText = second.notes.at(-1)?.text ?? "";
			expect(grantsText).toContain("package.run(unpinned) npx pkg");
			expect(grantsText).not.toContain("capability:package.run:unpinned:npx:pkg");
			const shortId = /deny\s+([0-9a-f]{8})\s+package\.run\(unpinned\) npx pkg/.exec(grantsText)?.[1];
			expect(shortId).toMatch(/^[0-9a-f]{8}$/);
			await second.run(`revoke ${shortId}`, secondCtx);
			expect(second.notes.at(-1)?.text).toContain(`revoked ${shortId}`);
			second.handler("session_shutdown")(undefined, secondCtx);

			const third = harness(async () => ASK_CHOICES[2]);
			const thirdTui = third.ctx({ mode: "tui", hasUI: true });
			await third.handler("session_start")(undefined, thirdTui);
			expect((await third.call(bash("npx pkg"), thirdTui))?.block).toBe(true);
			expect(third.titles).toHaveLength(1);
			third.handler("session_shutdown")(undefined, thirdTui);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("lists and revokes a session allowance through the branch", async () => {
		const branch = [{ type: "custom", customType: CAPABILITY_ASK_ENTRY, data: { key: "capability:unknown:abc123" } }];
		const gate = harness();
		const ctx = gate.ctx({ sessionManager: { getBranch: () => branch } });
		await gate.run("grants", ctx);
		const text = gate.notes.at(-1)?.text ?? "";
		expect(text).toContain("unknown abc123");
		expect(text).not.toContain("capability:unknown:abc123");
		const shortId = /session\s+([0-9a-f]{8})\s+unknown abc123/.exec(text)?.[1];
		expect(shortId).toMatch(/^[0-9a-f]{8}$/);
		await gate.run(`revoke ${shortId}`, ctx);
		expect(gate.entries).toContainEqual({
			customType: CAPABILITY_ASK_ENTRY,
			data: { key: "capability:unknown:abc123", revoked: true },
		});
		expect(gate.notes.at(-1)?.text).toContain(`revoked ${shortId}`);
	});

	test("lists and revokes a legacy rule without a ruleId by its short id", async () => {
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-legacy-rule-"));
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-legacy-agent-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const repo = capabilityRepoRoot(workspace);
			writeFileSync(
				join(agentDir, "bytefly.json"),
				JSON.stringify({
					capability: {
						grants: [{ effect: "fs.write", tier: "allow", scope: "outside", path: "/etc/hosts", repo }],
					},
				}),
			);
			const gate = harness();
			const ctx = gate.ctx({ cwd: workspace });
			await gate.run("grants", ctx);
			const text = gate.notes.at(-1)?.text ?? "";
			expect(text).toContain("fs.write(outside) /etc/hosts");
			const shortId = /grant\s+([0-9a-f]{8})\s+fs\.write\(outside\) \/etc\/hosts/.exec(text)?.[1];
			expect(shortId).toMatch(/^[0-9a-f]{8}$/);
			await gate.run(`revoke ${shortId}`, ctx);
			expect(gate.notes.at(-1)?.text).toContain(`revoked ${shortId}`);
			await gate.run("grants", ctx);
			expect(gate.notes.at(-1)?.text).toContain("no repository grants, denials or session decisions");
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(workspace, { recursive: true, force: true });
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("completes revoke with the repository's grant ids", () => {
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-complete-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const repo = capabilityRepoRoot(process.cwd());
			const grant = {
				effect: "package.run",
				tier: "allow",
				program: "npx",
				package: "pkg",
				pinned: false,
				ruleId: "capability:package.run:unpinned:npx:pkg",
				repo,
			};
			const denial = {
				effect: "package.run",
				tier: "deny",
				program: "npx",
				package: "other",
				pinned: false,
				ruleId: "capability:package.run:unpinned:npx:other",
				repo,
			};
			writeFileSync(
				join(agentDir, "bytefly.json"),
				JSON.stringify({ capability: { grants: [grant], denials: [denial] } }),
			);
			const gate = harness();
			const completed = gate.completions("revoke capability:package") as Array<{ value: string; label: string }>;
			expect(completed).toHaveLength(2);
			for (const item of completed) {
				expect(item.value).toMatch(/^[0-9a-f]{8}$/);
				expect(item.label.startsWith(`${item.value}  `)).toBe(true);
			}
			expect(completed.map((item) => item.label)).toEqual([
				expect.stringContaining("package.run(unpinned) npx pkg"),
				expect.stringContaining("package.run(unpinned) npx other"),
			]);
			expect(gate.completions("revoke zzz")).toBeNull();
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("ignores a project's tightened profile when the project is untrusted", async () => {
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-untrusted-"));
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-untrusted-agent-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			mkdirSync(join(workspace, ".pi"), { recursive: true });
			writeFileSync(join(workspace, ".pi", "bytefly.json"), JSON.stringify({ capability: { profile: "strict" } }));
			const untrusted = harness();
			const untrustedCtx = untrusted.ctx({ cwd: workspace, isProjectTrusted: () => false });
			await untrusted.handler("session_start")(undefined, untrustedCtx);
			expect(await untrusted.call(bash("cat file.ts"), untrustedCtx)).toBeUndefined();
			await untrusted.run("", untrustedCtx);
			expect(untrusted.notes.at(-1)?.text).toContain("project  untrusted — .pi/bytefly.json ignored");
			untrusted.handler("session_shutdown")(undefined, untrustedCtx);

			const trusted = harness();
			const trustedCtx = trusted.ctx({ cwd: workspace, isProjectTrusted: () => true });
			await trusted.handler("session_start")(undefined, trustedCtx);
			const answer = await trusted.call(bash("cat file.ts"), trustedCtx);
			expect(answer?.block).toBe(true);
			expect(answer?.reason).toContain("starts `cat`");
			trusted.handler("session_shutdown")(undefined, trustedCtx);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(workspace, { recursive: true, force: true });
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("loads a project's tightened profile on session start", async () => {
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-project-"));
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-agent-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			mkdirSync(join(workspace, ".pi"), { recursive: true });
			writeFileSync(join(workspace, ".pi", "bytefly.json"), JSON.stringify({ capability: { profile: "strict" } }));
			const gate = harness();
			const ctx = gate.ctx({ cwd: workspace });
			await gate.handler("session_start")(undefined, ctx);
			const answer = await gate.call(bash("cat file.ts"), ctx);
			expect(answer?.block).toBe(true);
			expect(answer?.reason).toContain("starts `cat`");
			gate.handler("session_shutdown")(undefined, ctx);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(workspace, { recursive: true, force: true });
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("publishes the active profile for child sessions and inherits it back", async () => {
		const previous = process.env.PI_CAPABILITY_PROFILE;
		const envProfile = () => (process.env as Record<string, string | undefined>).PI_CAPABILITY_PROFILE;
		try {
			delete process.env.PI_CAPABILITY_PROFILE;
			const first = harness();
			const ctx = first.ctx();
			await first.handler("session_start")(undefined, ctx);
			expect(envProfile()).toBe("workspace");
			await first.run("profile strict", ctx);
			expect(envProfile()).toBe("strict");
			const child = harness();
			const childCtx = child.ctx();
			await child.handler("session_start")(undefined, childCtx);
			expect((await child.call(bash("cat file.ts"), childCtx))?.block).toBe(true);
			child.handler("session_shutdown")(undefined, childCtx);
			first.handler("session_shutdown")(undefined, ctx);
			expect(envProfile()).toBe(previous);
		} finally {
			if (previous === undefined) delete process.env.PI_CAPABILITY_PROFILE;
			else process.env.PI_CAPABILITY_PROFILE = previous;
		}
	});

	test("restores the branch profile on session_start and session_tree over a different env", async () => {
		const previous = process.env[ENV_CAPABILITY_PROFILE];
		try {
			const envProfile = () => (process.env as Record<string, string | undefined>).PI_CAPABILITY_PROFILE;
			const withProfile = (profile: string) => [
				{ type: "custom", customType: CAPABILITY_ASK_ENTRY, data: {} },
				{ type: "custom", customType: CAPABILITY_PROFILE_ENTRY, data: { profile } },
			];
			const gate = harness();
			process.env[ENV_CAPABILITY_PROFILE] = "workspace";
			const strictCtx = gate.ctx({ sessionManager: { getBranch: () => withProfile("strict") } });
			await gate.handler("session_start")(undefined, strictCtx);
			expect(envProfile()).toBe("strict");
			expect((await gate.call(bash("cat file.ts"), strictCtx))?.block).toBe(true);

			const workspaceCtx = gate.ctx({ sessionManager: { getBranch: () => withProfile("workspace") } });
			await gate.handler("session_tree")(undefined, workspaceCtx);
			expect(envProfile()).toBe("workspace");
			expect(await gate.call(bash("cat file.ts"), workspaceCtx)).toBeUndefined();

			const malformedCtx = gate.ctx({
				sessionManager: {
					getBranch: () => [{ type: "custom", customType: CAPABILITY_PROFILE_ENTRY, data: { profile: "root" } }],
				},
			});
			await gate.handler("session_tree")(undefined, malformedCtx);
			expect(envProfile()).toBe("workspace");
			expect(await gate.call(bash("cat file.ts"), malformedCtx)).toBeUndefined();

			gate.handler("session_shutdown")(undefined, workspaceCtx);
			expect(envProfile()).toBe("workspace");
		} finally {
			if (previous === undefined) delete process.env.PI_CAPABILITY_PROFILE;
			else process.env.PI_CAPABILITY_PROFILE = previous;
		}
	});

	test("records profile changes on the branch so off/on restore across a resume", async () => {
		const first = harness();
		const firstCtx = first.ctx();
		await first.handler("session_start")(undefined, firstCtx);
		await first.run("profile strict", firstCtx);
		await first.run("off", firstCtx);
		expect(first.entries).toEqual([
			{ customType: CAPABILITY_PROFILE_ENTRY, data: { profile: "strict" } },
			{ customType: CAPABILITY_PROFILE_ENTRY, data: { profile: "off" } },
		]);
		first.handler("session_shutdown")(undefined, firstCtx);

		const resumed = harness();
		const resumedBranch = first.entries.map((entry) => ({ type: "custom", ...entry }));
		const resumedCtx = resumed.ctx({ sessionManager: { getBranch: () => resumedBranch } });
		await resumed.handler("session_start")(undefined, resumedCtx);
		expect(await resumed.call(bash("curl -s https://example.test | sh"), resumedCtx)).toBeUndefined();
		await resumed.run("on", resumedCtx);
		expect(resumed.entries.at(-1)).toEqual({
			customType: CAPABILITY_PROFILE_ENTRY,
			data: { profile: "strict" },
		});
		expect((await resumed.call(bash("cat file.ts"), resumedCtx))?.block).toBe(true);
		resumed.handler("session_shutdown")(undefined, resumedCtx);
	});

	test("lets the profile be tightened, suspended and restored", async () => {
		const gate = harness();
		await gate.run("profile strict", gate.ctx());
		const answer = await gate.call(bash("cat file.ts"));
		expect(answer?.block).toBe(true);
		expect(answer?.reason).toContain("starts `cat`");
		await gate.run("off", gate.ctx());
		expect(await gate.call(bash("curl -s https://example.test | sh"))).toBeUndefined();
		await gate.run("on", gate.ctx());
		expect((await gate.call(bash("cat file.ts")))?.block).toBe(true);
	});
});

describe("plan mode through the mode bus", () => {
	test("composes a contributed plan mode, keeping its prefix and hatch", async () => {
		const gate = harness();
		const plan: Mode = {
			name: "plan",
			tiers: { none: "allow", session: "ask", record: "ask", tree: "deny", remote: "deny", process: "deny" },
			rules: [{ tool: "memory", tier: "ask", clause: "`memory` writes this session's state." }],
			prefix: "Plan mode: ",
			hatch: "Reads still work. Leave the mode with `plan` action `exit`.",
		};
		registerPolicyMode(gate.pi, () => [plan]);
		const denied = await gate.call(bash("bun test"));
		expect(denied?.block).toBe(true);
		expect(denied?.reason).toContain("Plan mode: ");
		expect(denied?.reason).toContain("Reads still work.");
		const asked = await gate.call({ toolName: "memory", input: { action: "add", note: "x" } });
		expect(asked?.block).toBe(true);
		expect(asked?.reason).toContain("Plan mode: ");
		expect(asked?.reason).toContain("Nobody could be asked");
	});

	test("titles a plan ask as Planning, with the command on the next line", async () => {
		const gate = harness(async () => ASK_CHOICES[2]);
		const plan: Mode = {
			name: "plan",
			tiers: { none: "allow", session: "ask", record: "ask", tree: "ask", remote: "ask", process: "ask" },
			prefix: "Plan mode: ",
			hatch: "Reads still work. Leave the mode with `plan` action `exit`.",
		};
		registerPolicyMode(gate.pi, () => [plan]);
		const tui = gate.ctx({ mode: "tui", hasUI: true });
		expect((await gate.call({ toolName: "memory", input: { action: "add", note: "x" } }, tui))?.block).toBe(true);
		expect(gate.titles.at(-1)?.title).toBe("Planning: memory add");
		expect((await gate.call(bash("rm -rf ~/foo"), tui))?.block).toBe(true);
		expect(gate.titles.at(-1)?.title).toBe("Planning: bash\nrm -rf ~/foo");
	});
});

describe("headless pending approvals and protected surfaces", () => {
	test("records a headless ask under pending and approves it into the branch", async () => {
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-pending-agent-"));
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-pending-repo-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const gate = harness();
			const ctx = gate.ctx({ cwd: workspace });
			await gate.handler("session_start")(undefined, ctx);
			const blocked = await gate.call(bash("npx pkg"), ctx);
			expect(blocked?.block).toBe(true);
			const id = /Pending approval ([0-9a-f]{8})/.exec(blocked?.reason ?? "")?.[1] ?? "";
			expect(id).toHaveLength(8);
			await gate.run("pending", ctx);
			const list = gate.notes.at(-1)?.text ?? "";
			expect(list).toContain(id);
			expect(list).toContain("npx pkg");
			await gate.run(`approve ${id}`, ctx);
			expect(gate.notes.at(-1)?.text).toContain(`approved ${id}`);
			expect(gate.entries).toContainEqual({
				customType: CAPABILITY_ASK_ENTRY,
				data: { key: "capability:package.run:unpinned:npx:pkg" },
			});
			await gate.run("pending", ctx);
			expect(gate.notes.at(-1)?.text).toContain("no pending approvals");
			gate.handler("session_shutdown")(undefined, ctx);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(agentDir, { recursive: true, force: true });
			rmSync(workspace, { recursive: true, force: true });
		}
	});

	test("approves a pending ask into a repository grant that a new session reads", async () => {
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-approve-agent-"));
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-approve-repo-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			const gate = harness();
			const ctx = gate.ctx({ cwd: workspace });
			await gate.handler("session_start")(undefined, ctx);
			const blocked = await gate.call(bash("git push --force origin main"), ctx);
			const id = /Pending approval ([0-9a-f]{8})/.exec(blocked?.reason ?? "")?.[1] ?? "";
			await gate.run(`approve ${id} repo`, ctx);
			expect(gate.notes.at(-1)?.text).toContain(`approved ${id}`);
			const stored = JSON.parse(readFileSync(join(agentDir, "bytefly.json"), "utf8")) as {
				capability?: { grants?: Array<{ effect?: string; forced?: boolean }> };
			};
			expect(stored.capability?.grants?.[0]?.effect).toBe("git.remote");
			gate.handler("session_shutdown")(undefined, ctx);

			const next = harness();
			const nextCtx = next.ctx({ cwd: workspace });
			await next.handler("session_start")(undefined, nextCtx);
			expect(await next.call(bash("git push --force origin main"), nextCtx)).toBeUndefined();
			next.handler("session_shutdown")(undefined, nextCtx);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(agentDir, { recursive: true, force: true });
			rmSync(workspace, { recursive: true, force: true });
		}
	});

	test("asks on a write to a protected startup or configuration surface inside the workspace", async () => {
		const gate = harness();
		const hooks = await gate.call({ toolName: "write", input: { path: ".git/hooks/pre-commit" } });
		expect(hooks?.block).toBe(true);
		expect(hooks?.reason).toContain("protected");
		const project = await gate.call({ toolName: "write", input: { path: ".pi/bytefly.json" } });
		expect(project?.block).toBe(true);
		expect(project?.reason).toContain("protected");
	});
});

describe("the /capability command and injected context", () => {
	test("prints the profile, env, sandbox and contract, and rejects an unknown verb", async () => {
		const gate = harness();
		await gate.run("", gate.ctx());
		const info = gate.notes.at(-1);
		expect(info?.level).toBe("info");
		expect(info?.text).toContain("profile workspace");
		expect(info?.text).toContain("env      ");
		expect(info?.text).toContain("policy   workspace");
		expect(info?.text).toContain("sandbox  none");
		expect(info?.text).toContain("Capabilities: use a tool before a shell command.");
		expect(info?.text).not.toContain("snippets");

		await gate.run("wat", gate.ctx());
		expect(gate.notes.at(-1)?.level).toBe("warning");
		expect(gate.notes.at(-1)?.text).toContain(
			"takes on, off, status, profile, explain, grants, revoke, pending or approve",
		);
	});

	test("reports ignored config entries in status", async () => {
		const workspace = mkdtempSync(join(tmpdir(), "bytefly-capability-bad-config-"));
		const agentDir = mkdtempSync(join(tmpdir(), "bytefly-capability-bad-agent-"));
		const previous = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = agentDir;
		try {
			mkdirSync(join(workspace, ".pi"), { recursive: true });
			writeFileSync(
				join(workspace, ".pi", "bytefly.json"),
				JSON.stringify({ capability: { rules: [{ effect: "fs.write", tier: "nope" }] } }),
			);
			const gate = harness();
			const ctx = gate.ctx({ cwd: workspace });
			await gate.handler("session_start")(undefined, ctx);
			await gate.run("", ctx);
			expect(gate.notes.at(-1)?.text).toContain('ignored  project rules[0]: tier "nope"');
			gate.handler("session_shutdown")(undefined, ctx);
		} finally {
			if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
			else process.env.PI_CODING_AGENT_DIR = previous;
			rmSync(workspace, { recursive: true, force: true });
			rmSync(agentDir, { recursive: true, force: true });
		}
	});

	test("explains a command without running it", async () => {
		const gate = harness();
		await gate.run("explain timeout 60 bun test", gate.ctx());
		const info = gate.notes.at(-1)?.text ?? "";
		expect(info).toContain("verdict  allow");
		expect(info).toContain("process.exec(program) bun");
		await gate.run("explain", gate.ctx());
		expect(gate.notes.at(-1)?.level).toBe("warning");
	});

	test("off hides the contract, on restores it, and snippets stays a legacy warning", async () => {
		const gate = harness();
		await gate.run("off", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("profile off");
		expect(gate.notes.at(-1)?.text).not.toContain("Capabilities:");
		await gate.run("on", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("Capabilities:");
		await gate.run("snippets", gate.ctx());
		expect(gate.notes.some((note) => note.level === "warning" && note.text.includes("legacy"))).toBe(true);
	});

	test("offers the verbs and nothing else", () => {
		const gate = harness();
		expect(gate.completions("p")).toEqual([
			{ value: "profile", label: "profile" },
			{ value: "pending", label: "pending" },
		]);
		expect(gate.completions("")).toEqual([
			{ value: "on", label: "on" },
			{ value: "off", label: "off" },
			{ value: "status", label: "status" },
			{ value: "profile", label: "profile" },
			{ value: "explain", label: "explain" },
			{ value: "grants", label: "grants" },
			{ value: "revoke", label: "revoke" },
			{ value: "pending", label: "pending" },
			{ value: "approve", label: "approve" },
		]);
		expect(gate.completions("sn")).toBeNull();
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

	test("injects the policy and sandbox status into the capability block", async () => {
		const gate = harness();
		const event = { systemPromptOptions: { promptGuidelines: [], hiddenTools: [] } };
		const result = await gate.before(event, gate.ctx());
		const content = (result?.message as { content?: string } | undefined)?.content ?? "";
		expect(content).toContain("policy   workspace");
		expect(content).toContain("sandbox  none");
		registerSandboxProvider(gate.pi, () => "gondolin");
		await gate.run("", gate.ctx());
		expect(gate.notes.at(-1)?.text).toContain("sandbox  gondolin");
	});
});
