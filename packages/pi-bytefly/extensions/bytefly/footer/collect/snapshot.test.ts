/**
 * The snapshot reader the bar asks on every frame: the fields it gathers from
 * the context, the memo that keeps a frame from re-pricing the session, and the
 * delegation totals that stay apart from the session's own.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { homedir } from "node:os";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_BRANCH, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { createDelegationLedger } from "../delegation.ts";
import { DEFAULT_BYTEFLY_CONFIG } from "../price/config.ts";
import type { ByteflyConfig, ModelRates } from "../price/types.ts";
import type { FooterData } from "../types.ts";
import { createSnapshotReader } from "./snapshot.ts";

const RATES: ModelRates = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, offPeakMultiplier: 1 };

const CONFIG: ByteflyConfig = {
	...DEFAULT_BYTEFLY_CONFIG,
	rates: { "p/m": RATES },
	peak: { timezone: "UTC", windows: [] },
};

const USAGE_ENTRY = {
	type: "usage",
	provider: "p",
	model: "m",
	usage: { input: 1_000_000, output: 500_000, cacheRead: 0, cacheWrite: 0 },
	timestamp: "2026-01-01T00:00:00.000Z",
};

interface CtxOptions {
	entries?: unknown[];
	leaf?: string;
	model?: { provider: string; id: string; contextWindow?: number; reasoning?: boolean };
	contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null };
	cwd?: string;
}

interface Ctx {
	ctx: ExtensionContext;
	counts: { entries: number };
	setLeaf(leaf: string): void;
	setModel(model: CtxOptions["model"]): void;
	setEntries(entries: unknown[]): void;
}

function makeCtx(options: CtxOptions = {}): Ctx {
	let entries = options.entries ?? [];
	let leaf = options.leaf ?? "leaf-1";
	let model: CtxOptions["model"] = options.model ?? { provider: "p", id: "m" };
	const counts = { entries: 0 };
	const ctx = {
		cwd: options.cwd ?? "/repo",
		model,
		thinkingLevel: "high",
		sessionManager: {
			getSessionId: () => "session-1",
			getLeafId: () => leaf,
			getEntries: () => {
				counts.entries += 1;
				return entries;
			},
		},
		getContextUsage: () => options.contextUsage,
	} as unknown as ExtensionContext;
	return {
		ctx,
		counts,
		setLeaf: (next) => {
			leaf = next;
		},
		setModel: (next) => {
			model = next;
			(ctx as unknown as { model: CtxOptions["model"] }).model = next;
		},
		setEntries: (next) => {
			entries = next;
		},
	};
}

function footer(overrides: Partial<FooterData> = {}): FooterData {
	return {
		getGitBranch: () => "main",
		getExtensionStatuses: () => new Map([["k", "v"]]),
		getAvailableProviderCount: () => 3,
		onBranchChange: () => () => {},
		...overrides,
	};
}

let previousRoot: string | undefined;
let previousBranch: string | undefined;

beforeEach(() => {
	previousRoot = process.env[ENV_ROOT];
	previousBranch = process.env[ENV_BRANCH];
	delete process.env[ENV_ROOT];
	delete process.env[ENV_BRANCH];
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = previousRoot;
	if (previousBranch === undefined) delete process.env[ENV_BRANCH];
	else process.env[ENV_BRANCH] = previousBranch;
});

describe("createSnapshotReader", () => {
	test("gathers the snapshot from the context, the footer data and the resolvers", () => {
		const { ctx } = makeCtx({ entries: [USAGE_ENTRY], contextUsage: { tokens: 10, contextWindow: 1000, percent: 1 } });
		const delegation = createDelegationLedger();
		const read = createSnapshotReader(
			CONFIG,
			delegation,
			() => "/home/u",
			() => ({ ahead: 1, behind: 0 }),
		);
		expect(read.peek()).toBeUndefined();
		const snapshot = read(ctx, footer());
		expect(snapshot).toMatchObject({
			cwd: "/repo",
			home: "/home/u",
			tracking: { ahead: 1, behind: 0 },
			branch: "main",
			thinkingLevel: "high",
			providerCount: 3,
			currency: { code: "USD", decimals: 3 },
			cacheHitRate: null,
			model: { id: "m", provider: "p", reasoning: false },
			context: { tokens: 10, contextWindow: 1000, percent: 1 },
		});
		expect(snapshot.statuses.get("k")).toBe("v");
		expect(snapshot.usage.cost).toBe(2);
		expect(snapshot.usage.input).toBe(1_000_000);
		expect(snapshot.delegation.runs).toBe(0);
		expect(read.peek()).toEqual(snapshot.usage);
	});

	test("memoizes by session, leaf, model and delegation version", () => {
		const state = makeCtx({ entries: [USAGE_ENTRY] });
		const delegation = createDelegationLedger();
		const read = createSnapshotReader(CONFIG, delegation, () => "/home/u");
		read(state.ctx, footer());
		read(state.ctx, footer());
		expect(state.counts.entries).toBe(1);

		state.setLeaf("leaf-2");
		read(state.ctx, footer());
		expect(state.counts.entries).toBe(2);

		state.setModel({ provider: "p", id: "m2" });
		read(state.ctx, footer());
		expect(state.counts.entries).toBe(3);

		delegation.note({
			agent: "worker",
			provider: "p",
			model: "m",
			input: 10,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			recordedCost: 0,
			at: null,
			exitCode: 0,
		});
		read(state.ctx, footer());
		expect(state.counts.entries).toBe(4);
	});

	test("draws the active worktree root and branch instead of the session checkout", () => {
		process.env[ENV_ROOT] = "/repo/.pi/worktrees/feature";
		process.env[ENV_BRANCH] = "worktree-feature";
		const { ctx } = makeCtx({ cwd: "/repo" });
		const snapshot = createSnapshotReader(CONFIG, createDelegationLedger())(ctx, footer());
		expect(snapshot.cwd).toBe("/repo/.pi/worktrees/feature");
		expect(snapshot.branch).toBe("worktree-feature");
	});

	test("draws detached for an isolated worktree with no branch", () => {
		process.env[ENV_ROOT] = "/repo/.pi/worktrees/detached";
		const { ctx } = makeCtx({ cwd: "/repo" });
		const snapshot = createSnapshotReader(CONFIG, createDelegationLedger())(ctx, footer());
		expect(snapshot.cwd).toBe("/repo/.pi/worktrees/detached");
		expect(snapshot.branch).toBe("detached");
	});

	test("falls back to the model's window when the host reports no context usage", () => {
		const { ctx } = makeCtx({ model: { provider: "p", id: "m", contextWindow: 1000 } });
		const read = createSnapshotReader(CONFIG, createDelegationLedger());
		const snapshot = read(ctx, footer());
		expect(snapshot.context).toEqual({ tokens: null, contextWindow: 1000, percent: null });
		expect(snapshot.home).toBe(homedir());
		expect(snapshot.tracking).toBeNull();
	});

	test("prices the ledger's child runs apart from the session's own spend", () => {
		const { ctx } = makeCtx({ entries: [] });
		const delegation = createDelegationLedger();
		delegation.note({
			agent: "worker",
			provider: "p",
			model: "m",
			input: 1_000_000,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			recordedCost: 0,
			at: null,
			exitCode: 0,
		});
		const read = createSnapshotReader(CONFIG, delegation);
		const snapshot = read(ctx, footer());
		expect(snapshot.usage.cost).toBe(0);
		expect(snapshot.delegation.runs).toBe(1);
		expect(snapshot.delegation.usage.cost).toBe(1);
	});
});
