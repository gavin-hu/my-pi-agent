import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { readerFooterData, usageEntry } from "../../../../../test/helpers/fixtures/footer.ts";
import { createSnapshotReader } from "./collect/snapshot.ts";
import { createDelegationLedger } from "./delegation.ts";
import { DEFAULT_BYTEFLY_CONFIG } from "./price/config.ts";
import type { ByteflyConfig } from "./price/types.ts";

describe("snapshot reader", () => {
	const noDelegation = () => createDelegationLedger();
	const assistant = (usage: unknown) => ({ type: "message", message: { role: "assistant", usage } });

	function makeCtx(overrides: Record<string, unknown> = {}): ExtensionContext {
		return {
			cwd: "/home/u/repo/project",
			model: { id: "opus-4.5", provider: "anthropic", contextWindow: 200000, reasoning: true },
			thinkingLevel: "high",
			getContextUsage: () => ({ tokens: 124000, contextWindow: 200000, percent: 62 }),
			sessionManager: {
				getSessionId: () => "sess",
				getLeafId: () => "leaf",
				getSessionName: () => "my-session",
				getEntries: () => [assistant(usageEntry(100, 50, 100, 0, 0.01))],
			},
			...overrides,
		} as unknown as ExtensionContext;
	}

	const footerData = readerFooterData;

	const millionTokens = (): ExtensionContext =>
		makeCtx({
			sessionManager: {
				getSessionId: () => "sess",
				getLeafId: () => "leaf",
				getSessionName: () => "my-session",
				getEntries: () => [assistant(usageEntry(1_000_000, 0, 0, 0, 0))],
			},
		});

	const priced = (overrides: Partial<ByteflyConfig> = {}): ByteflyConfig => ({
		...DEFAULT_BYTEFLY_CONFIG,
		currency: { code: "CNY", decimals: 2 },
		rates: { "anthropic/opus-4.5": { input: 2.5, output: 0, cacheRead: 0, cacheWrite: 0, offPeakMultiplier: 1 } },
		...overrides,
	});

	test("builds a full snapshot", () => {
		const read = createSnapshotReader(DEFAULT_BYTEFLY_CONFIG, noDelegation());
		const snapshot = read(makeCtx(), footerData);

		expect(snapshot.teammateName, "no resolver is installed, so the bar names nobody").toBeNull();
		// The directory and the count are the context's and the resolver's, in that order: neither is a
		// read the reader performs, so a snapshot built with no seams still carries both.
		expect(snapshot.cwd).toBe("/home/u/repo/project");
		expect(snapshot.mail).toBe(0);
		expect(snapshot.branch).toBe("main");
		expect(snapshot.statuses.get("worktree")).toBe("⑂ smoke");
		expect(snapshot.model).toEqual({ id: "opus-4.5", provider: "anthropic", reasoning: true });
		expect(snapshot.thinkingLevel).toBe("high");
		expect(snapshot.context).toEqual({ tokens: 124000, contextWindow: 200000, percent: 62 });
		expect(snapshot.usage.cost).toBe(0);
		expect(snapshot.currency).toEqual({ code: "CNY", decimals: 2 });
		expect(snapshot.cacheHitRate).toBeCloseTo(50);
		expect(snapshot.providerCount).toBe(2);
	});

	test("asks for the home once per reader and the count once per frame", () => {
		// The home decides how a path is spelled and cannot move inside a session, so it costs one
		// question; the count is a held number the tick refreshes, so a frame costs a comparison.
		let homes = 0;
		let reads = 0;
		const read = createSnapshotReader(
			DEFAULT_BYTEFLY_CONFIG,
			noDelegation(),
			undefined,
			() => {
				homes += 1;
				return "/home/u";
			},
			() => {
				reads += 1;
				return 2;
			},
		);

		const first = read(makeCtx(), footerData);
		expect(first.cwd).toBe("/home/u/repo/project");
		expect(first.home).toBe("/home/u");
		expect(first.mail).toBe(2);
		expect(homes).toBe(1);
		expect(read(makeCtx(), footerData).mail).toBe(2);
		expect(homes, "the home is asked once, not once per frame").toBe(1);
		expect(reads).toBe(2);
	});

	test("falls back to the model context window when usage is unknown", () => {
		const read = createSnapshotReader(DEFAULT_BYTEFLY_CONFIG, noDelegation());
		expect(read(makeCtx({ getContextUsage: () => undefined }), footerData).context).toEqual({
			tokens: null,
			contextWindow: 200000,
			percent: null,
		});
	});

	test("reports no model", () => {
		const read = createSnapshotReader(DEFAULT_BYTEFLY_CONFIG, noDelegation());
		const snapshot = read(makeCtx({ model: undefined, getContextUsage: () => undefined }), footerData);

		expect(snapshot.model).toBeNull();
		expect(snapshot.context.contextWindow).toBe(0);
	});

	test("leaves a model with no matching rate out of the total", () => {
		const read = createSnapshotReader(DEFAULT_BYTEFLY_CONFIG, noDelegation());
		expect(read(makeCtx(), footerData).usage.cost).toBe(0);
	});

	test("prices from a configured rate and carries its currency", () => {
		const read = createSnapshotReader(priced(), noDelegation());
		const snapshot = read(millionTokens(), footerData);

		expect(snapshot.usage.cost).toBeCloseTo(2.5);
		expect(snapshot.currency).toEqual({ code: "CNY", decimals: 2 });
	});

	test("memoizes the usage scan until the branch leaf moves", () => {
		let reads = 0;
		const ctx = makeCtx({
			sessionManager: {
				getSessionId: () => "sess",
				getLeafId: () => "leaf-1",
				getSessionName: () => "my-session",
				getEntries: () => {
					reads++;
					return [assistant(usageEntry(100, 50, 0, 0, 0.5))];
				},
			},
		});
		const read = createSnapshotReader(DEFAULT_BYTEFLY_CONFIG, noDelegation());

		read(ctx, footerData);
		read(ctx, footerData);
		expect(reads).toBe(1);

		ctx.sessionManager.getLeafId = () => "leaf-2";
		read(ctx, footerData);
		expect(reads).toBe(2);
	});

	test("memoizes the context estimate until the leaf or the model moves", () => {
		let estimates = 0;
		const ctx = makeCtx({
			getContextUsage: () => {
				estimates++;
				return { tokens: 124000, contextWindow: 200000, percent: 62 };
			},
		});
		const read = createSnapshotReader(DEFAULT_BYTEFLY_CONFIG, noDelegation());

		read(ctx, footerData);
		read(ctx, footerData);
		expect(estimates).toBe(1);

		ctx.sessionManager.getLeafId = () => "leaf-2";
		read(ctx, footerData);
		expect(estimates).toBe(2);

		// The reader prices by the model's id and draws its provider and reasoning flag, which
		// are the three the double carries.
		ctx.model = { ...ctx.model, id: "sonnet-4.5" } as ExtensionContext["model"];
		read(ctx, footerData);
		expect(estimates).toBe(3);
	});

	test("prices child runs separately and leaves the session total alone", () => {
		const ledger = createDelegationLedger();
		ledger.note({
			agent: "explorer",
			provider: "anthropic",
			model: "opus-4.5",
			input: 1_000_000,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			recordedCost: 0,
			at: null,
			exitCode: 0,
		});
		const read = createSnapshotReader(priced(), ledger);
		const snapshot = read(millionTokens(), footerData);

		expect(snapshot.usage.cost).toBeCloseTo(2.5);
		expect(snapshot.delegation).toEqual({
			runs: 1,
			usage: { input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, cost: 2.5 },
		});
	});

	test("re-prices the roll-up when a new child run lands", () => {
		const ledger = createDelegationLedger();
		const read = createSnapshotReader(priced(), ledger);
		const ctx = millionTokens();
		expect(read(ctx, footerData).delegation.runs).toBe(0);

		ledger.note({
			agent: "explorer",
			provider: "anthropic",
			model: "opus-4.5",
			input: 1_000_000,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			recordedCost: 0,
			at: null,
			exitCode: 0,
		});
		const after = read(ctx, footerData);

		expect(after.delegation.runs).toBe(1);
		expect(after.delegation.usage.cost).toBeCloseTo(2.5);
		expect(after.usage.cost).toBeCloseTo(2.5);
	});

	test("a USD reader prices the child's recorded dollars", () => {
		const ledger = createDelegationLedger();
		ledger.note({
			agent: "explorer",
			provider: "other",
			model: "unpriced",
			input: 10,
			output: 10,
			cacheRead: 0,
			cacheWrite: 0,
			recordedCost: 0.4,
			at: null,
			exitCode: 0,
		});
		const read = createSnapshotReader(priced({ currency: { code: "USD", decimals: 2 }, rates: {} }), ledger);

		expect(read(makeCtx(), footerData).delegation.usage.cost).toBeCloseTo(0.4);
	});

	test("peeks the last priced spend, and nothing before the first frame", () => {
		const read = createSnapshotReader(priced(), noDelegation());
		expect(read.peek()).toBeUndefined();

		const snapshot = read(millionTokens(), footerData);
		// The count and the models ride along on the same read, so the unpriced notice
		// never re-prices the session.
		expect(read.peek()).toEqual(snapshot.usage);
		expect(snapshot.usage.unpriced).toBe(0);
		expect(snapshot.usage.unpricedModels).toEqual([]);
	});
});
