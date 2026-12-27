import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { RewindConfig } from "../config/config.ts";
import { DEFAULT_CONFIG } from "../config/config.ts";
import type { Snapshot } from "../types.ts";
import type { RewindRuntime, SnapshotOptions } from "./runtime.ts";
import { createSnapshotRun } from "./snapshot-run.ts";

const snapshot: Snapshot = {
	id: "c-1",
	ref: "refs/pi/rewind/c-1",
	commit: "commit-1",
	reason: "auto",
	timestamp: 1,
	root: "/repo",
	head: "head-1",
	clean: false,
	includeUntracked: true,
	sessionId: "session-1",
	entryId: "entry-1",
};

function fakePi(): ExtensionAPI {
	return {
		events: { emit: () => {} },
		getAllTools: () => [
			{ name: "read", parameters: { properties: { path: { type: "string" } } } },
			{ name: "write", parameters: { properties: { path: { type: "string" } } } },
		],
	} as unknown as ExtensionAPI;
}

function fakeCtx(notices: string[]): ExtensionContext {
	return {
		ui: {
			notify: (text: string) => notices.push(text),
		},
	} as unknown as ExtensionContext;
}

function fakeRuntime(options: {
	calls: SnapshotOptions[];
	failFirst?: boolean;
	config?: Partial<RewindConfig>;
}): RewindRuntime {
	const config = { ...DEFAULT_CONFIG, ...options.config };
	let attempts = 0;
	return {
		rootFor: async () => "/repo",
		configFor: () => config,
		snapshot: async (_ctx, snapshotOptions) => {
			options.calls.push(snapshotOptions);
			attempts += 1;
			if (options.failFirst && attempts === 1) throw new Error("no commits");
			return snapshot;
		},
		list: async () => [],
		plan: async () => ({ ok: false, reason: "unused" }),
		headTree: async () => undefined,
		restore: async () => {
			throw new Error("unused");
		},
		setStatus: async () => {},
		clearStatus: () => {},
		invalidate: () => {},
		releaseIndexes: () => {},
		sweepStaleIndexes: async () => {},
	};
}

describe("automatic snapshot run", () => {
	test("takes one snapshot before the first mutating call and skips a reader", async () => {
		const calls: SnapshotOptions[] = [];
		const notices: string[] = [];
		const run = createSnapshotRun(fakePi(), fakeRuntime({ calls }));
		const ctx = fakeCtx(notices);
		run.start(ctx);
		await run.beginRun("fix the bug", ctx);

		await run.onToolCall("read", { path: "a" }, ctx);
		await run.onToolCall("write", { path: "a" }, ctx);
		await run.onToolCall("write", { path: "b" }, ctx);

		expect(calls).toEqual([{ reason: "auto", prompt: "fix the bug", anchor: true }]);
	});

	test("parallel tool calls share one claim", async () => {
		const calls: SnapshotOptions[] = [];
		const run = createSnapshotRun(fakePi(), fakeRuntime({ calls }));
		const ctx = fakeCtx([]);
		run.start(ctx);
		await run.beginRun("parallel", ctx);

		await Promise.all([
			run.onToolCall("write", { path: "a" }, ctx),
			run.onToolCall("write", { path: "b" }, ctx),
		]);
		expect(calls).toHaveLength(1);
	});

	test("a wake run carries no prompt and no conversation anchor", async () => {
		const calls: SnapshotOptions[] = [];
		const run = createSnapshotRun(fakePi(), fakeRuntime({ calls }));
		const ctx = fakeCtx([]);
		run.start(ctx);
		await run.beginRun(undefined, ctx);
		await run.onToolCall("write", { path: "a" }, ctx);

		expect(calls).toEqual([{ reason: "auto", prompt: undefined, anchor: false }]);
	});

	test("a failed snapshot warns once and a later call retries", async () => {
		const calls: SnapshotOptions[] = [];
		const notices: string[] = [];
		const run = createSnapshotRun(fakePi(), fakeRuntime({ calls, failFirst: true }));
		const ctx = fakeCtx(notices);
		run.start(ctx);
		await run.beginRun("retry", ctx);

		await run.onToolCall("write", { path: "a" }, ctx);
		await run.onToolCall("write", { path: "b" }, ctx);
		await run.onToolCall("write", { path: "c" }, ctx);

		expect(calls).toHaveLength(2);
		expect(notices).toHaveLength(1);
		expect(notices[0]).toContain("Snapshot skipped");
	});

	test("snapshots nothing when automatic snapshots are off", async () => {
		const calls: SnapshotOptions[] = [];
		const run = createSnapshotRun(fakePi(), fakeRuntime({ calls, config: { autoSnapshots: false } }));
		const ctx = fakeCtx([]);
		run.start(ctx);
		await run.beginRun("off", ctx);
		await run.onToolCall("write", { path: "a" }, ctx);
		expect(calls).toEqual([]);
	});
});
