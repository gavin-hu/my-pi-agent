import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { DEFAULT_CONFIG } from "../config/config.ts";
import type { RewindRuntime } from "../state/runtime.ts";
import type { RewindPoint } from "../state/timeline.ts";
import type { RestoreSummary, Snapshot } from "../types.ts";
import { registerCommands } from "./commands.ts";
import { rewindTo } from "./rewind.ts";

function snap(id: string, reason: Snapshot["reason"], overrides: Partial<Snapshot> = {}): Snapshot {
	return {
		id,
		ref: `refs/pi/rewind/${id}`,
		commit: `commit-${id}`,
		reason,
		timestamp: 1_000,
		root: "/repo",
		head: "head-1",
		clean: false,
		includeUntracked: true,
		sessionId: "session-1",
		entryId: "entry-1",
		...overrides,
	};
}

interface Capture {
	notices: Array<{ text: string; level?: string }>;
	confirms: Array<{ title: string; body: string }>;
	restores: Snapshot[];
	treeTargets: string[];
}

function fakeRuntime(snapshots: Snapshot[], capture: Capture): RewindRuntime {
	const summary = (target: Snapshot): RestoreSummary => ({
		id: target.id,
		commit: target.commit,
		root: target.root,
		changed: 0,
		removed: 0,
		safety: "c-safe",
	});
	return {
		rootFor: async () => "/repo",
		configFor: () => DEFAULT_CONFIG,
		snapshot: async () => snapshots[0] ?? snap("c-fallback", "auto"),
		list: async () => snapshots,
		plan: async () => ({ ok: true, plan: { diff: "", changed: 0, removed: 0, paths: [] } }),
		headTree: async () => undefined,
		restore: async (_ctx, _root, target) => {
			capture.restores.push(target);
			return summary(target);
		},
		setStatus: async () => {},
		clearStatus: () => {},
		invalidate: () => {},
		releaseIndexes: () => {},
		sweepStaleIndexes: async () => {},
	};
}

function fakeCtx(
	capture: Capture,
	options: { confirm?: boolean; select?: string; cancelTree?: boolean } = {},
): ExtensionCommandContext {
	return {
		mode: "tui",
		hasUI: true,
		ui: {
			notify: (text: string, level?: string) => capture.notices.push({ text, level }),
			confirm: async (title: string, body: string) => {
				capture.confirms.push({ title, body });
				return options.confirm ?? true;
			},
			select: async (_title: string, labels: string[]) => options.select ?? labels[0],
		},
		isIdle: () => true,
		waitForIdle: async () => {},
		sessionManager: {
			getBranch: () => [],
			getSessionId: () => "session-1",
			getLeafId: () => "entry-1",
		},
		navigateTree: async (entryId: string) => {
			capture.treeTargets.push(entryId);
			return { cancelled: options.cancelTree ?? false };
		},
	} as unknown as ExtensionCommandContext;
}

function register(runtime: RewindRuntime): { handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> } {
	let handler: ((args: string, ctx: ExtensionCommandContext) => Promise<void>) | undefined;
	const pi = {
		registerCommand: (_name: string, definition: { handler: typeof handler }) => {
			handler = definition.handler;
		},
	} as unknown as ExtensionAPI;
	registerCommands(pi, runtime);
	if (!handler) throw new Error("rewind command was not registered");
	return { handler };
}

const pi = {
	registerCommand: () => {},
} as unknown as ExtensionAPI;

describe("/rewind snapshot arguments", () => {
	test("--undo restores the newest pre-restore safety snapshot", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const snapshots = [
			snap("c-safety", "pre-restore", { timestamp: 5_000 }),
			snap("c-auto", "auto", { timestamp: 1_000 }),
		];
		const { handler } = register(fakeRuntime(snapshots, capture));
		await handler("--undo", fakeCtx(capture));
		expect(capture.restores.map((entry) => entry.id)).toEqual(["c-safety"]);
		expect(capture.confirms[0]?.title).toBe("Undo the last rewind?");
		expect(capture.confirms[0]?.body).toContain("pre-restore safety snapshot #c-safety");
		expect(capture.notices.some((notice) => notice.text.includes("/rewind --undo"))).toBe(true);
	});

	test("a snapshot id restores that stored snapshot code-only", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const snapshots = [snap("c-auto", "auto"), snap("c-safety", "pre-restore", { timestamp: 5_000 })];
		const { handler } = register(fakeRuntime(snapshots, capture));
		await handler("#c-auto", fakeCtx(capture));
		expect(capture.restores.map((entry) => entry.id)).toEqual(["c-auto"]);
		expect(capture.confirms[0]?.title).toBe("Restore snapshot #c-auto?");
		expect(capture.treeTargets).toEqual([]);
	});

	test("--undo without a pre-restore snapshot warns and restores nothing", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const { handler } = register(fakeRuntime([snap("c-auto", "auto")], capture));
		await handler("--undo", fakeCtx(capture));
		expect(capture.restores).toEqual([]);
		expect(capture.notices[0]).toEqual({ text: "No rewind to undo.", level: "warning" });
	});

	test("an unknown id or option warns without restoring", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const { handler } = register(fakeRuntime([snap("c-auto", "auto")], capture));
		const ctx = fakeCtx(capture);
		await handler("c-missing", ctx);
		await handler("--bogus", ctx);
		expect(capture.restores).toEqual([]);
		expect(capture.notices.map((notice) => notice.text)).toEqual([
			"No snapshot #c-missing found.",
			"Usage: /rewind [--undo | <snapshot-id>]",
		]);
	});

	test("declining the confirmation cancels without restoring", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const { handler } = register(fakeRuntime([snap("c-auto", "auto")], capture));
		await handler("c-auto", fakeCtx(capture, { confirm: false }));
		expect(capture.restores).toEqual([]);
		expect(capture.notices.at(-1)).toEqual({ text: "Rewind cancelled.", level: "info" });
	});

	test("non-interactive sessions refuse snapshot restore", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const { handler } = register(fakeRuntime([snap("c-auto", "auto")], capture));
		const ctx = fakeCtx(capture);
		(ctx as unknown as { hasUI: boolean }).hasUI = false;
		await handler("c-auto", ctx);
		expect(capture.restores).toEqual([]);
		expect(capture.notices[0]?.text).toContain("interactive session");
	});
});

describe("rewindTo cancellation guidance", () => {
	test("names /rewind --undo when code was restored before navigation was cancelled", async () => {
		const capture: Capture = { notices: [], confirms: [], restores: [], treeTargets: [] };
		const point: RewindPoint = {
			entryId: "entry-1",
			prompt: "edit this",
			summary: "edit this",
			timestamp: 1_000,
			snapshot: snap("c-auto", "auto"),
		};
		const applied = await rewindTo(
			pi,
			fakeRuntime([point.snapshot!], capture),
			fakeCtx(capture, { select: "Code and conversation", cancelTree: true }),
			"/repo",
			point,
		);
		expect(applied).toBe(true);
		expect(capture.restores).toHaveLength(1);
		expect(capture.treeTargets).toEqual(["entry-1"]);
		const warning = capture.notices.find((notice) => notice.level === "warning");
		expect(warning?.text).toContain("Conversation rewind cancelled.");
		expect(warning?.text).toContain("/rewind --undo");
	});
});
