/**
 * Team's artifact providers: the moved board scanner reads held and landed plan names from the
 * round beside a plan store, answers the neutral held/landed collects, builds the neutral landing
 * event, and integrates with base plan for retention, live landing close and start-up catch-up.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	ARTIFACT_LANDED_CHANNEL,
	collectArtifactHeld,
	collectArtifactLanded,
} from "@gavin-hu/pi-bytefly/lib/host/artifacts.ts";
import { LEDGER_SCHEMA, readLedger, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import planMode from "@gavin-hu/pi-bytefly/extensions/plan/index.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { planArtifactLanded } from "./event.ts";
import { heldNames, landedPlans, livePlanPaths } from "./plans.ts";
import { registerPlanArtifactProviders } from "./providers.ts";

type Handler = (data: unknown) => void;

function fakeEvents() {
	const handlers = new Map<string, Set<Handler>>();
	return {
		on(channel: string, handler: Handler): () => void {
			const set = handlers.get(channel) ?? new Set<Handler>();
			set.add(handler);
			handlers.set(channel, set);
			return () => set.delete(handler);
		},
		emit(channel: string, data: unknown): void {
			for (const handler of [...(handlers.get(channel) ?? [])]) handler(data);
		},
	};
}

function piOf(events: ReturnType<typeof fakeEvents>): Pick<ExtensionAPI, "events"> {
	return { events } as unknown as Pick<ExtensionAPI, "events">;
}

function writeCard(dir: string, id: string, fields: Record<string, unknown>): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(
		join(dir, `${id.padStart(4, "0")}.json`),
		JSON.stringify({
			v: 3,
			id,
			title: `Card ${id}`,
			paths: [],
			notes: [],
			notesDropped: 0,
			rev: 1,
			createdAt: 1,
			updatedAt: 1,
			by: "tester",
			...fields,
		}),
	);
}

const APPROVED_BODY = [
	"# Provider close test",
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

interface FakeHost {
	pi: ExtensionAPI;
	events: ReturnType<typeof fakeEvents>;
	notices: string[];
	emit(event: string, payload?: unknown): Promise<void>;
}

function createFakeHost(cwd: string): FakeHost {
	const handlers = new Map<string, Array<(payload: unknown, ctx: ExtensionContext) => unknown>>();
	const events = fakeEvents();
	const notices: string[] = [];
	const tools = new Map<string, unknown>();
	const branch: unknown[] = [];
	let activeTools: string[] = [];
	const ui = {
		theme: { fg: (_role: string, text: string) => text, bg: (_role: string, text: string) => text },
		setHeader: () => {},
		setFooter: () => {},
		setStatus: () => {},
		setWidget: () => {},
		notify: (message: string) => notices.push(message),
		select: async (_title: string, labels: string[] = []) => labels[1],
		confirm: async () => false,
		editor: async () => undefined,
		input: async () => undefined,
		getEditorText: () => "",
		setEditorText: () => {},
		custom: async () => undefined,
	};
	const sessionManager = {
		getSessionId: () => "s-integration",
		getLeafId: () => "leaf-1",
		getSessionName: () => "integration-test",
		getCwd: () => cwd,
		getBranch: () => [...branch],
		getEntries: () => [...branch],
	};
	const ctx = {
		mode: "tui",
		hasUI: true,
		cwd,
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
			const named = tool as { name: string };
			tools.set(named.name, tool);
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
		getSessionName: () => "integration-test",
		getAllTools: () => [...tools.values()],
		getSettings: () => ({ compaction: { enabled: true } }),
		events,
		exec: async () => ({ stdout: "", stderr: "", code: 1, killed: false, truncated: false }),
	} as unknown as ExtensionAPI;
	return {
		pi,
		events,
		notices,
		emit: async (event, payload) => {
			for (const handler of handlers.get(event) ?? []) await handler(payload, ctx);
		},
	};
}

describe("team plan artifact scanner", () => {
	let base = "";
	let agentDir = "";
	let storeDir = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-team-artifact-"));
		agentDir = join(base, "agent");
		storeDir = join(agentDir, "repos", "local-e2e", "plans");
		mkdirSync(storeDir, { recursive: true });
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("resolves held and landed plan names from the round beside the store", async () => {
		const round = join(agentDir, "repos", "local-e2e", "team");
		mkdirSync(storeDir, { recursive: true });
		writeCard(join(round, "cards"), "1", { planPath: "held.md" });
		writeCard(join(round, "archive"), "2", {
			owner: { label: "author" },
			planPath: "landed.md",
			landed: { sha: "a".repeat(40), at: 100 },
			by: "author",
			log: [{ lane: "done", at: 100, by: "lander" }],
		});
		writeCard(join(round, "archive"), "3", {
			owner: { label: "author" },
			planPath: "landed.md",
			landed: { sha: "b".repeat(40), at: 200 },
			by: "author",
			log: [{ lane: "done", at: 200, by: "lander-2" }],
		});

		expect(await livePlanPaths(round, storeDir)).toEqual(new Set(["held.md"]));
		expect(await heldNames(storeDir)).toEqual(new Set(["held.md"]));
		expect(await landedPlans(storeDir)).toEqual([
			{
				kind: "plan",
				name: "landed.md",
				merge: "b".repeat(40),
				at: 200,
				by: "lander-2",
			},
		]);
	});

	test("refuses held names when the round is elsewhere but old board cards are present", async () => {
		const oldCards = join(agentDir, "repos", "local-e2e", "board", "cards");
		writeCard(oldCards, "1", { planPath: "held.md" });
		expect(await heldNames(storeDir)).toEqual({
			refused: `the round is not at ${join(agentDir, "repos", "local-e2e", "team")} but its cards are at ${join(agentDir, "repos", "local-e2e", "board")}`,
		});
	});

	test("builds the neutral landing event only for a card that records a plan", () => {
		expect(planArtifactLanded("a.md", "a".repeat(40), 5, "tester")).toEqual({
			kind: "plan",
			name: "a.md",
			merge: "a".repeat(40),
			at: 5,
			by: "tester",
		});
		expect(planArtifactLanded(undefined, "a".repeat(40), 5, "tester")).toBeUndefined();
		expect(planArtifactLanded("  ", "a".repeat(40), 5)).toBeUndefined();
	});

	test("registers both providers and answers the artifact collects", async () => {
		const round = join(agentDir, "repos", "local-e2e", "team");
		writeCard(join(round, "cards"), "1", { planPath: "held.md" });
		writeCard(join(round, "archive"), "2", {
			owner: { label: "author" },
			planPath: "landed.md",
			landed: { sha: "c".repeat(40), at: 50 },
		});
		const pi = piOf(fakeEvents());
		registerPlanArtifactProviders(pi);
		expect(await collectArtifactHeld(pi, { kind: "plan", dir: storeDir })).toEqual(new Set(["held.md"]));
		expect(await collectArtifactLanded(pi, { kind: "plan", dir: storeDir })).toEqual([
			{ kind: "plan", name: "landed.md", merge: "c".repeat(40), at: 50, by: "tester" },
		]);
	});
});

describe("team providers with base plan", () => {
	let base = "";
	let repo = "";
	let agentDir = "";
	let storeDir = "";
	const previousEnv = new Map<string, string | undefined>();

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-team-plan-"));
		repo = join(base, "repo");
		agentDir = join(base, "agent");
		mkdirSync(join(repo, ".git"), { recursive: true });
		mkdirSync(agentDir, { recursive: true });
		storeDir = join(agentDir, "repos", "local-e2e", "plans");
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

	test("team provider keeps a card-held plan through a start sweep and a landing closes it", async () => {
		const oldSeconds = Date.UTC(2000, 0, 1) / 1000;
		mkdirSync(storeDir, { recursive: true });
		for (const name of ["held.md", "old.md"]) {
			const path = join(storeDir, name);
			writeFileSync(path, approvedPlanFile());
			utimesSync(path, oldSeconds, oldSeconds);
		}
		const round = join(agentDir, "repos", "local-e2e", "team");
		writeCard(join(round, "cards"), "1", { planPath: "held.md" });
		const host = createFakeHost(repo);
		registerPlanArtifactProviders(host.pi);
		const repoSeam: StoreRepo = { root: repo, key: "e2e", fromGit: false };
		planMode(host.pi, { repo: repoSeam, startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(existsSync(join(storeDir, "held.md"))).toBe(true);
		expect(existsSync(join(storeDir, "old.md"))).toBe(false);

		host.events.emit(ARTIFACT_LANDED_CHANNEL, {
			kind: "plan",
			name: "held.md",
			merge: "e".repeat(40),
			at: Date.UTC(2026, 0, 4),
			by: "tester",
		});
		await waitUntil(() => closedMergeOf(join(storeDir, "held.md")) === "e".repeat(40));
		expect(host.notices.some((message) => message.includes("closed by landing held.md"))).toBe(true);
	});

	test("start-up catch-up repairs an archived card's historical landing through the team provider", async () => {
		mkdirSync(agentDir, { recursive: true });
		writeFileSync(join(agentDir, "bytefly.json"), JSON.stringify({ plan: { enabled: false } }));
		mkdirSync(storeDir, { recursive: true });
		writeFileSync(join(storeDir, "historical.md"), approvedPlanFile());
		const round = join(agentDir, "repos", "local-e2e", "team");
		writeCard(join(round, "archive"), "9", {
			owner: { label: "author" },
			planPath: "historical.md",
			landed: { sha: "f".repeat(40), at: Date.UTC(2026, 0, 5) },
			by: "author",
			log: [{ lane: "done", at: Date.UTC(2026, 0, 5), by: "lander" }],
		});
		const host = createFakeHost(repo);
		registerPlanArtifactProviders(host.pi);
		planMode(host.pi, { repo: { root: repo, key: "e2e", fromGit: false }, startSweeps: "await" });
		await host.emit("session_start", { reason: "startup" });
		expect(closedMergeOf(join(storeDir, "historical.md"))).toBe("f".repeat(40));
		expect(host.notices.some((message) => message.includes("caught up at this start"))).toBe(true);
	});
});
