/**
 * The plan entry's start passes: what they resolve, when they run, and the retention they keep.
 *
 * A fresh agent directory has no plan store, so a start asks nothing of git. Once a store exists,
 * one directory resolution feeds both the quiet sweep and the landing catch-up; a write reuses the
 * directory its store already resolved; and `PlanDeps.startSweeps` lets a suite await or opt out of
 * the background passes. The retention cases pin the decisions `sweepQuietly` still makes.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext, ToolLoadout } from "@earendil-works/pi-coding-agent";
import {
	answerArtifactHeld,
	answerArtifactLanded,
	ARTIFACT_LANDED_CHANNEL,
	type ArtifactLandedEvent,
} from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { LEDGER_SCHEMA, readLedger, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import planMode from "./index.ts";
import { planStoresPresent, sweepQuietly } from "./prune.ts";

type ExecResult = { stdout: string; stderr: string; code: number };
type ExecHandler = (command: string, args: string[], cwd?: string) => Promise<ExecResult> | ExecResult;

interface RegisteredTool {
	name: string;
	directCallError?: (toolName: string, loadout: ToolLoadout) => string | undefined;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<{ content: Array<{ type: string; text?: string }>; details?: unknown; isError?: boolean }>;
}

interface FakeHost {
	pi: ExtensionAPI;
	ctx: ExtensionContext;
	calls: string[][];
	notices: Array<{ message: string; kind?: string }>;
	emit(event: string, payload?: unknown): Promise<unknown[]>;
	tool(name: string): RegisteredTool | undefined;
	callTool(
		name: string,
		args: Record<string, unknown>,
	): Promise<ReturnType<RegisteredTool["execute"]> extends Promise<infer R> ? R : never>;
}

const PLAN_BODY = [
	"# Start sweeps test",
	"",
	"## Goal",
	"The store resolves once at a start.",
	"",
	"## Context",
	"A fresh agent directory has no plan store.",
	"",
	"— files: ~ `packages/pi-bytefly/extensions/plan/index.ts`",
	"",
	"## Rules",
	"— none: no invariant moves",
	"",
	"## Contracts",
	"— none: nothing at the boundary moves",
	"",
	"## Risks",
	"- A start could miss a plan — guard: the write sweep still runs",
	"",
	"## Verification",
	"- [ ] The suites pass — run: `bun --version`",
	"",
	"## Steps",
	"1. Resolve the directory once — gate: judged",
	"",
].join("\n");

const OLD_SECONDS = Date.UTC(2000, 0, 1) / 1000;

function ok(stdout: string): ExecResult {
	return { stdout, stderr: "", code: 0 };
}

function failed(): ExecResult {
	return { stdout: "", stderr: "", code: 1 };
}

/** Git answers for a repository whose remote is the identity: three calls per resolution. */
function gitAnswers(root: string): ExecHandler {
	return (command, args) => {
		if (command !== "git") return failed();
		const joined = args.join(" ");
		if (joined === "rev-parse --path-format=absolute --git-common-dir") return ok(`${join(root, ".git")}\n`);
		if (joined === "rev-parse --show-toplevel") return ok(`${root}\n`);
		if (joined === "config --get remote.origin.url") return ok("git@host:owner/repo.git\n");
		if (joined === "rev-list --max-parents=0 HEAD") return failed();
		return failed();
	};
}

function createFakeHost(options: {
	cwd: string;
	exec?: ExecHandler;
	select?: (title: string, labels: string[]) => string | undefined | Promise<string | undefined>;
}): FakeHost {
	const calls: string[][] = [];
	const notices: Array<{ message: string; kind?: string }> = [];
	const handlers = new Map<string, Array<(payload: unknown, ctx: ExtensionContext) => unknown>>();
	const tools = new Map<string, RegisteredTool>();
	const listeners = new Map<string, Set<(data: unknown) => void>>();
	const branch: unknown[] = [];
	let activeTools: string[] = [];

	const ui = {
		theme: { fg: (_role: string, text: string) => text, bg: (_role: string, text: string) => text },
		setHeader: () => {},
		setFooter: () => {},
		setStatus: () => {},
		setWidget: () => {},
		notify: (message: string, kind?: string) => {
			notices.push({ message, kind });
		},
		select: async (title: string, labels: string[] = []) =>
			options.select ? await options.select(title, labels) : labels[1],
		confirm: async () => false,
		editor: async () => undefined,
		input: async () => undefined,
		getEditorText: () => "",
		setEditorText: () => {},
		custom: async () => undefined,
	};

	const sessionManager = {
		getSessionId: () => "s-plan-start",
		getLeafId: () => "leaf-1",
		getSessionName: () => "plan-start-test",
		getCwd: () => options.cwd,
		getBranch: () => [...branch],
		getEntries: () => [...branch],
	};

	const ctx = {
		mode: "tui",
		hasUI: true,
		cwd: options.cwd,
		ui,
		sessionManager,
		tools: [],
		isProjectTrusted: () => true,
		isIdle: () => true,
		abort: () => {},
		waitForIdle: async () => {},
		navigateTree: async () => ({ cancelled: false }),
		executeTool: async () => ({ isError: true, toolCall: { name: "", arguments: {} }, result: { content: [] } }),
		newSession: async () => ({ cancelled: true }),
	} as unknown as ExtensionContext;

	const pi = {
		on: (event: string, handler: (payload: unknown, ctx: ExtensionContext) => unknown) => {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
		registerTool: (tool: unknown) => {
			const registered = tool as RegisteredTool;
			tools.set(registered.name, registered);
		},
		registerCommand: () => {},
		registerShortcut: () => {},
		registerEntryRenderer: () => {},
		registerMessageRenderer: () => {},
		registerToolRenderer: () => {},
		registerMarkdownTransformer: () => {},
		registerFlag: () => {},
		getFlag: () => false,
		appendEntry: (type: string, data?: unknown) => {
			branch.push({ type: "custom", customType: type, data });
		},
		sendUserMessage: () => {},
		sendMessage: () => {},
		getActiveTools: () => [...activeTools],
		setActiveTools: (names: string[]) => {
			activeTools = [...new Set(names)];
		},
		setSessionName: () => {},
		getSessionName: () => "plan-start-test",
		getAllTools: () => [...tools.values()],
		getSettings: () => ({ compaction: { enabled: true } }),
		events: {
			on: (channel: string, handler: (data: unknown) => void) => {
				const set = listeners.get(channel) ?? new Set();
				set.add(handler);
				listeners.set(channel, set);
				return () => set.delete(handler);
			},
			emit: (channel: string, data: unknown) => {
				for (const handler of [...(listeners.get(channel) ?? [])]) handler(data);
			},
		},
		exec: async (command: string, args: string[], execOptions?: { cwd?: string }) => {
			calls.push([command, ...args]);
			if (options.exec === undefined) return failed();
			return options.exec(command, args, execOptions?.cwd ?? options.cwd);
		},
	} as unknown as ExtensionAPI;

	return {
		pi,
		ctx,
		calls,
		notices,
		emit: async (event, payload) => {
			const results: unknown[] = [];
			for (const handler of handlers.get(event) ?? []) results.push(await handler(payload, ctx));
			return results;
		},
		tool: (name) => tools.get(name),
		callTool: async (name, args) => {
			const tool = tools.get(name);
			if (tool === undefined) throw new Error(`tool ${name} was not registered`);
			return tool.execute("call-1", args, undefined, undefined, ctx);
		},
	};
}

function writePlanStoreFile(dir: string, name: string, content: string, mtimeSeconds: number): void {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, content);
	utimesSync(path, mtimeSeconds, mtimeSeconds);
}

function writeConfig(agentDir: string, plan: Record<string, unknown>): void {
	mkdirSync(agentDir, { recursive: true });
	writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ plan }));
}

function seedHeldCard(agentDir: string, repoId: string, planPath: string): void {
	const cards = join(agentDir, "repos", repoId, "team", "cards");
	mkdirSync(cards, { recursive: true });
	writeFileSync(
		join(cards, "0001.json"),
		JSON.stringify({
			v: 3,
			id: "1",
			title: "Held plan",
			lane: "backlog",
			paths: [],
			planPath,
			notes: [],
			notesDropped: 0,
			rev: 1,
			createdAt: 0,
			updatedAt: 0,
			by: "test",
		}),
	);
}

const APPROVED_BODY = [
	"# Landed close test",
	"",
	"## Goal",
	"Close the ledger from a landing.",
	"",
	"## Context",
	"A dated plan with no declared files.",
	"",
	"## Verification",
	"- [ ] The suites pass — judged",
	"",
	"## Steps",
	"1. Close the ledger — gate: judged",
	"",
].join("\n");

function approvedPlanFile(): string {
	return `${APPROVED_BODY}\n${renderLedger({
		schema: LEDGER_SCHEMA,
		revision: 1,
		sections: {},
		approved: { at: "2026-12-01T00:00:00.000Z", sections: {} },
		deviations: [],
	})}`;
}

function closedMergeOf(path: string): string | undefined {
	const read = readLedger(readFileSync(path, "utf8"));
	return read.ok ? read.ledger.closed?.merge : undefined;
}

async function waitUntil(check: () => boolean, turns = 200): Promise<void> {
	for (let turn = 0; turn < turns; turn += 1) {
		if (check()) return;
		await new Promise<void>((resolve) => setImmediate(resolve));
	}
	throw new Error("the condition was not met");
}

describe("plan start sweeps", () => {
	let base = "";
	let repo = "";
	let agentDir = "";
	const previousEnv = new Map<string, string | undefined>();

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-plan-start-"));
		repo = join(base, "repo");
		agentDir = join(base, "agent");
		mkdirSync(join(repo, ".git"), { recursive: true });
		mkdirSync(agentDir, { recursive: true });
		for (const key of ["PI_CODING_AGENT_DIR", "PI_WORKTREE_ROOT", "PI_WORKTREE_MAIN"]) {
			previousEnv.set(key, process.env[key]);
		}
		process.env.PI_CODING_AGENT_DIR = agentDir;
		delete process.env.PI_WORKTREE_ROOT;
		delete process.env.PI_WORKTREE_MAIN;
	});

	afterEach(() => {
		for (const [key, value] of previousEnv) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		rmSync(base, { recursive: true, force: true });
	});

	test("explains a hidden tool's direct call in the plan refusal's words once the mode is on", async () => {
		writeConfig(agentDir, { enter: "auto" });
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		planMode(host.pi, { startSweeps: "off" });
		await host.emit("session_start", { reason: "startup" });
		const planTool = host.tool("plan");
		expect(typeof planTool?.directCallError).toBe("function");
		const loadout = (declared: string[], registered: string[]): ToolLoadout =>
			({
				declared: declared.map((name) => ({ name })),
				registered: registered.map((name) => ({ name })),
			}) as unknown as ToolLoadout;
		const registered = ["read", "plan", "write"];
		expect(planTool?.directCallError?.("write", loadout(["read", "plan"], registered))).toBeUndefined();
		await host.callTool("plan", { action: "enter" });
		expect(planTool?.directCallError?.("write", loadout(["read", "plan"], registered))).toBe(
			'Plan mode: "write" is not read-only. Reads still work. Leave the mode with `plan` action `exit`.',
		);
	});

	test("session_start spawns no git when no plan store exists", async () => {
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		planMode(host.pi, { startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(host.calls).toHaveLength(0);
	});

	test("planStoresPresent reports either store layout and not a sibling store", async () => {
		expect(await planStoresPresent(agentDir)).toBe(false);
		mkdirSync(join(agentDir, "repos", "abc", "board"), { recursive: true });
		expect(await planStoresPresent(agentDir)).toBe(false);
		mkdirSync(join(agentDir, "repos", "abc", "plans"), { recursive: true });
		expect(await planStoresPresent(agentDir)).toBe(true);

		const legacyAgent = join(base, "legacy-agent");
		mkdirSync(join(legacyAgent, "plans"), { recursive: true });
		expect(await planStoresPresent(legacyAgent)).toBe(true);
	});

	test("one plan write resolves repository identity once and sweeps its resolved directory", async () => {
		writeConfig(agentDir, { enter: "auto" });
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		planMode(host.pi, { startSweeps: "off" });
		await host.emit("session_start", { reason: "startup" });
		expect(host.calls).toHaveLength(0);

		await host.callTool("plan", { action: "enter" });
		// Enter reads the tree state for its unborn/detached note; the store identity is still not resolved.
		const enterCalls = host.calls.length;
		expect(enterCalls).toBeGreaterThan(0);
		const result = await host.callTool("plan", { action: "write", title: "Start sweeps test", body: PLAN_BODY });
		expect(result.details).toMatchObject({ action: "write" });
		expect(result.content[0]?.text).toContain("Wrote the plan to");
		// common dir + root + remote: identity once, and the post-write sweep reuses the directory.
		expect(host.calls).toHaveLength(enterCalls + 3);
	});

	test("startSweeps off runs neither start pass", async () => {
		const storeDir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(storeDir, "old.md", PLAN_BODY, OLD_SECONDS);
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		planMode(host.pi, { repo: repoSeam, startSweeps: "off" });
		await host.emit("session_start", { reason: "startup" });
		expect(existsSync(join(storeDir, "old.md"))).toBe(true);
		expect(host.calls).toHaveLength(0);
	});

	test("startSweeps await prunes normally with no provider and never reads a sibling team board", async () => {
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		const storeDir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(storeDir, "held.md", PLAN_BODY, OLD_SECONDS);
		writePlanStoreFile(storeDir, "old.md", PLAN_BODY, OLD_SECONDS);
		seedHeldCard(agentDir, "local-e2e", "held.md");
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		planMode(host.pi, { repo: repoSeam, startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(existsSync(join(storeDir, "held.md"))).toBe(false);
		expect(existsSync(join(storeDir, "old.md"))).toBe(false);
		expect(host.calls).toHaveLength(0);
	});

	test("startSweeps await spares the plan a holder provider reports", async () => {
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		const storeDir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(storeDir, "held.md", PLAN_BODY, OLD_SECONDS);
		writePlanStoreFile(storeDir, "old.md", PLAN_BODY, OLD_SECONDS);
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		let askedDir = "";
		answerArtifactHeld(host.pi, "plan", (query) => {
			askedDir = query.dir;
			return new Set(["held.md"]);
		});
		planMode(host.pi, { repo: repoSeam, startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(askedDir).toBe(storeDir);
		expect(existsSync(join(storeDir, "held.md"))).toBe(true);
		expect(existsSync(join(storeDir, "old.md"))).toBe(false);
		expect(host.calls).toHaveLength(0);
	});

	test("startSweeps await refuses the pass when a holder provider refuses", async () => {
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		const storeDir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(storeDir, "held.md", PLAN_BODY, OLD_SECONDS);
		writePlanStoreFile(storeDir, "old.md", PLAN_BODY, OLD_SECONDS);
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		answerArtifactHeld(host.pi, "plan", () => ({ refused: "the round could not be read" }));
		planMode(host.pi, { repo: repoSeam, startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(existsSync(join(storeDir, "held.md"))).toBe(true);
		expect(existsSync(join(storeDir, "old.md"))).toBe(true);
		expect(host.calls).toHaveLength(0);
	});

	test("an artifact.landed event of kind plan closes the ledger and another kind is ignored", async () => {
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		const storeDir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(storeDir, "landed.md", approvedPlanFile(), OLD_SECONDS);
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		planMode(host.pi, { repo: repoSeam, startSweeps: "off" });
		await host.emit("session_start", { reason: "startup" });
		host.pi.events.emit(ARTIFACT_LANDED_CHANNEL, {
			kind: "other",
			name: "landed.md",
			merge: "b".repeat(40),
			at: Date.UTC(2026, 0, 1),
		});
		await new Promise<void>((resolve) => setImmediate(resolve));
		expect(closedMergeOf(join(storeDir, "landed.md"))).toBeUndefined();

		host.pi.events.emit(ARTIFACT_LANDED_CHANNEL, {
			kind: "plan",
			name: "landed.md",
			merge: "a".repeat(40),
			at: Date.UTC(2026, 0, 2),
			by: "tester",
		} satisfies ArtifactLandedEvent);
		await waitUntil(() => closedMergeOf(join(storeDir, "landed.md")) === "a".repeat(40));
		expect(host.notices.some((notice) => notice.message.includes("closed by landing landed.md"))).toBe(true);
	});

	test("start-up catch-up closes historical landings a landed-artifact provider reports", async () => {
		writeConfig(agentDir, { enabled: false });
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		const storeDir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(storeDir, "historical.md", approvedPlanFile(), OLD_SECONDS);
		const host = createFakeHost({ cwd: repo, exec: gitAnswers(repo) });
		answerArtifactLanded(host.pi, "plan", () => [
			{
				kind: "plan",
				name: "historical.md",
				merge: "d".repeat(40),
				at: Date.UTC(2026, 0, 3),
				by: "tester",
			} satisfies ArtifactLandedEvent,
		]);
		planMode(host.pi, { repo: repoSeam, startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(closedMergeOf(join(storeDir, "historical.md"))).toBe("d".repeat(40));
		expect(host.notices.some((notice) => notice.message.includes("caught up at this start"))).toBe(true);
	});

	test("sweepQuietly keeps an old plan when plan.enabled is false", async () => {
		writeConfig(agentDir, { enabled: false });
		const dir = join(agentDir, "repos", "local-e2e", "plans");
		writePlanStoreFile(dir, "old.md", PLAN_BODY, OLD_SECONDS);
		await sweepQuietly(dir, { cwd: repo, nowMs: Date.UTC(2026, 0, 1) });
		expect(existsSync(join(dir, "old.md"))).toBe(true);
	});

	test("sweepQuietly keeps the newest count and removes the rest under the age cutoff", async () => {
		writeConfig(agentDir, { keep: 1, maxAgeDays: 3650 });
		const dir = join(agentDir, "repos", "local-e2e", "plans");
		const nowMs = 2_000_000_000_000;
		const nowSeconds = nowMs / 1000;
		writePlanStoreFile(dir, "newest.md", PLAN_BODY, nowSeconds - 2);
		writePlanStoreFile(dir, "older.md", PLAN_BODY, nowSeconds - 10);
		await sweepQuietly(dir, { cwd: repo, nowMs });
		expect(existsSync(join(dir, "newest.md"))).toBe(true);
		expect(existsSync(join(dir, "older.md"))).toBe(false);
	});

	test("entry consent offers three outcome-named answers and only the session label remembers", async () => {
		const asks: Array<{ title: string; labels: string[] }> = [];
		const host = createFakeHost({
			cwd: repo,
			exec: gitAnswers(repo),
			select: (title, labels) => {
				asks.push({ title, labels });
				return labels[1];
			},
		});
		planMode(host.pi, { startSweeps: "off" });
		await host.emit("session_start", { reason: "startup" });

		const entered = await host.callTool("plan", { action: "enter" });
		expect(entered.details).toMatchObject({ action: "enter", entered: true });
		expect(asks).toHaveLength(1);
		expect(asks[0]?.labels).toEqual([
			"Enter plan mode",
			"Enter and don't ask again this session",
			"No, stay in normal mode",
		]);
		const consent = host.ctx.sessionManager
			.getBranch()
			.filter((entry) => (entry as { customType?: string }).customType === "plan-enter-consent");
		expect(consent).toHaveLength(1);

		await host.callTool("plan", { action: "exit" });
		const reentered = await host.callTool("plan", { action: "enter" });
		expect(reentered.details).toMatchObject({ action: "enter", entered: true });
		expect(asks).toHaveLength(1);
	});

	test("entry consent once enters but asks again on a later entry", async () => {
		let asks = 0;
		const host = createFakeHost({
			cwd: repo,
			exec: gitAnswers(repo),
			select: (_title, labels) => {
				asks += 1;
				return labels[0];
			},
		});
		planMode(host.pi, { startSweeps: "off" });
		await host.emit("session_start", { reason: "startup" });

		expect((await host.callTool("plan", { action: "enter" })).details).toMatchObject({ entered: true });
		await host.callTool("plan", { action: "exit" });
		expect((await host.callTool("plan", { action: "enter" })).details).toMatchObject({ entered: true });
		expect(asks).toBe(2);
		const consent = host.ctx.sessionManager
			.getBranch()
			.filter((entry) => (entry as { customType?: string }).customType === "plan-enter-consent");
		expect(consent).toHaveLength(0);
	});

	test("entry consent fails closed on No, dismissal and free-form Other text", async () => {
		const replies: Array<(labels: string[]) => string | undefined> = [
			() => undefined,
			(labels) => labels[2],
			() => "no",
			() => "不要",
		];
		for (const reply of replies) {
			const host = createFakeHost({
				cwd: repo,
				exec: gitAnswers(repo),
				select: (_title, labels) => reply(labels),
			});
			planMode(host.pi, { startSweeps: "off" });
			await host.emit("session_start", { reason: "startup" });

			const result = await host.callTool("plan", { action: "enter" });
			expect(result.details).toMatchObject({ action: "enter", entered: false });
			expect(result.details).not.toHaveProperty("unavailable");
			const consent = host.ctx.sessionManager
				.getBranch()
				.filter((entry) => (entry as { customType?: string }).customType === "plan-enter-consent");
			expect(consent).toHaveLength(0);
		}
	});
});
