/**
 * Automatic index management: consent-gated init, dirty-aware sync, interval,
 * read-only skips and per-root serialization.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { DEFAULT_CONFIG, type CodeConfig } from "./config.ts";
import { CODE_INIT_ENV, createCodeManager, SYNC_INTERVAL_MS, type PrepareRequest } from "./manage.ts";
import type { CodeResult, RunCode } from "./runner.ts";
import { indexPath } from "./workspace.ts";

const roots: string[] = [];
const savedRoot = process.env[ENV_ROOT];

function dir(): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-code-manage-"));
	roots.push(root);
	return root;
}

function addIndex(root: string): void {
	mkdirSync(join(root, ".codegraph"), { recursive: true });
	writeFileSync(indexPath(root), "index");
}

beforeEach(() => {
	delete process.env[ENV_ROOT];
});

afterEach(() => {
	delete process.env[ENV_ROOT];
});

afterAll(() => {
	if (savedRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = savedRoot;
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface RecordedCall {
	argv: string[];
	cwd: string;
	timeoutMs?: number;
	env?: Readonly<Record<string, string>>;
}

function fakeRun(
	reply: (argv: string[], root: string) => Partial<CodeResult> | Promise<Partial<CodeResult>> = () => ({}),
): {
	calls: RecordedCall[];
	run: RunCode;
} {
	const calls: RecordedCall[] = [];
	const run: RunCode = async (argv, options) => {
		calls.push({ argv, cwd: options.cwd, timeoutMs: options.timeoutMs, env: options.env });
		const result = await reply(argv, options.cwd);
		return { stdout: "", stderr: "", code: 0, ...result };
	};
	return { calls, run };
}

function request(root: string, patch: Partial<PrepareRequest> = {}): PrepareRequest {
	return {
		cwd: root,
		action: "search",
		config: DEFAULT_CONFIG,
		planMode: false,
		readOnly: false,
		hasUI: false,
		...patch,
	};
}

describe("auto init", () => {
	test("ask confirms once per root and runs init --yes --local-only", async () => {
		const root = dir();
		let confirms = 0;
		const { calls, run } = fakeRun((argv) => {
			if (argv[0] === "init") addIndex(root);
			return {};
		});
		const manager = createCodeManager({ run });
		const first = await manager.prepare(
			request(root, {
				config: { autoIndex: "ask", autoSync: true },
				hasUI: true,
				confirm: async () => {
					confirms += 1;
					return true;
				},
			}),
		);
		expect(first).toMatchObject({ ok: true, root, maintenance: { indexed: true } });
		expect(confirms).toBe(1);
		expect(calls.map((call) => call.argv)).toEqual([["init", "--yes", "--local-only", root]]);
		expect(calls[0]?.env).toEqual(CODE_INIT_ENV);

		const second = await manager.prepare(
			request(root, {
				config: { autoIndex: "ask", autoSync: true },
				hasUI: true,
				confirm: async () => {
					confirms += 1;
					return true;
				},
			}),
		);
		expect(second).toEqual({ ok: true, root });
		expect(confirms).toBe(1);
		expect(calls).toHaveLength(1);
	});

	test("ask remembers a decline for the session and spawns nothing", async () => {
		const root = dir();
		let confirms = 0;
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run });
		const confirm = async (): Promise<boolean> => {
			confirms += 1;
			return false;
		};
		const first = await manager.prepare(
			request(root, { config: { autoIndex: "ask", autoSync: true }, hasUI: true, confirm }),
		);
		expect(first.ok).toBe(false);
		if (!first.ok) expect(first.error).toContain("declined");
		const second = await manager.prepare(
			request(root, { config: { autoIndex: "ask", autoSync: true }, hasUI: true, confirm }),
		);
		expect(second.ok).toBe(false);
		if (!second.ok) expect(second.error).toContain("declined");
		expect(confirms).toBe(1);
		expect(calls).toEqual([]);
	});

	test("ask refuses headless without a UI", async () => {
		const root = dir();
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run });
		const outcome = await manager.prepare(request(root, { config: { autoIndex: "ask", autoSync: true } }));
		expect(outcome.ok).toBe(false);
		if (!outcome.ok) expect(outcome.error).toContain("no interactive UI");
		expect(calls).toEqual([]);
	});

	test("on builds without asking; off refuses with guidance", async () => {
		const root = dir();
		const onRun = fakeRun((argv) => {
			if (argv[0] === "init") addIndex(root);
			return {};
		});
		const on = await createCodeManager({ run: onRun.run }).prepare(
			request(root, { config: { autoIndex: "on", autoSync: true } }),
		);
		expect(on).toMatchObject({ ok: true, maintenance: { indexed: true } });
		expect(onRun.calls[0]?.argv).toEqual(["init", "--yes", "--local-only", root]);

		const offRoot = dir();
		const offRun = fakeRun();
		const off = await createCodeManager({ run: offRun.run }).prepare(
			request(offRoot, { config: { autoIndex: "off", autoSync: true } }),
		);
		expect(off.ok).toBe(false);
		if (!off.ok) {
			expect(off.error).toContain('code.autoIndex is "off"');
			expect(off.error).toContain("codegraph init");
		}
		expect(offRun.calls).toEqual([]);
	});

	test("init from a checkout subdirectory targets the checkout root and suppresses git hooks", async () => {
		const main = dir();
		mkdirSync(join(main, ".git"), { recursive: true });
		const sub = join(main, "packages", "app");
		mkdirSync(sub, { recursive: true });
		const { calls, run } = fakeRun((argv) => {
			if (argv[0] === "init") addIndex(main);
			return {};
		});
		const manager = createCodeManager({ run });
		const config: CodeConfig = { autoIndex: "on", autoSync: true };
		const first = await manager.prepare(request(sub, { config }));
		expect(first).toEqual({ ok: true, root: sub, maintenance: { indexed: true } });
		expect(calls[0]).toMatchObject({
			argv: ["init", "--yes", "--local-only", main],
			cwd: main,
			env: CODE_INIT_ENV,
		});
		manager.markDirty(sub);
		const second = await manager.prepare(request(sub, { config }));
		expect(second).toEqual({ ok: true, root: sub, maintenance: { synced: true } });
		expect(calls[1]).toMatchObject({ argv: ["sync", "-q", main], cwd: main });
	});

	test("a failed init reports a refusal without marking the root indexed", async () => {
		const root = dir();
		const { run } = fakeRun((argv) => (argv[0] === "init" ? { code: 1, stderr: "disk full" } : {}));
		const outcome = await createCodeManager({ run }).prepare(
			request(root, { config: { autoIndex: "on", autoSync: true } }),
		);
		expect(outcome.ok).toBe(false);
		if (!outcome.ok) {
			expect(outcome.error).toContain("CodeGraph init failed");
			expect(outcome.error).toContain("disk full");
			expect(outcome.maintenance?.indexed).toBe(false);
		}
	});
});

describe("auto sync", () => {
	test("syncs on the first query, after a dirty mark and after the interval", async () => {
		const root = dir();
		addIndex(root);
		let clock = 1_000;
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run, now: () => clock });
		const config: CodeConfig = { autoIndex: "ask", autoSync: true };

		const first = await manager.prepare(request(root, { config }));
		expect(first).toMatchObject({ ok: true, maintenance: { synced: true } });
		expect(calls.map((call) => call.argv)).toEqual([["sync", "-q", root]]);

		clock += 1_000;
		const second = await manager.prepare(request(root, { config }));
		expect(second).toEqual({ ok: true, root });
		expect(calls).toHaveLength(1);

		manager.markDirty(root);
		const third = await manager.prepare(request(root, { config }));
		expect(third).toMatchObject({ ok: true, maintenance: { synced: true } });
		expect(calls).toHaveLength(2);

		clock += SYNC_INTERVAL_MS;
		const fourth = await manager.prepare(request(root, { config }));
		expect(fourth).toMatchObject({ ok: true, maintenance: { synced: true } });
		expect(calls).toHaveLength(3);
	});

	test("autoSync false never syncs, even after a dirty mark", async () => {
		const root = dir();
		addIndex(root);
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run });
		const config: CodeConfig = { autoIndex: "ask", autoSync: false };
		manager.markDirty(root);
		expect(await manager.prepare(request(root, { config }))).toEqual({ ok: true, root });
		expect(calls).toEqual([]);
	});

	test("a sync failure is a warning, keeps the root stale and retries on the next query", async () => {
		const root = dir();
		addIndex(root);
		let attempts = 0;
		const { calls, run } = fakeRun((argv) => {
			if (argv[0] !== "sync") return {};
			attempts += 1;
			return attempts === 1 ? { code: 1, stderr: "writer lock held" } : { code: 0 };
		});
		const manager = createCodeManager({ run });
		const config: CodeConfig = { autoIndex: "ask", autoSync: true };
		const outcome = await manager.prepare(request(root, { config }));
		expect(outcome.ok).toBe(true);
		if (outcome.ok) {
			expect(outcome.maintenance?.synced).toBeUndefined();
			expect(outcome.maintenance?.warning).toContain("CodeGraph sync warning");
			expect(outcome.maintenance?.warning).toContain("writer lock held");
		}

		const retried = await manager.prepare(request(root, { config }));
		expect(retried).toEqual({ ok: true, root, maintenance: { synced: true } });
		const recovered = await manager.prepare(request(root, { config }));
		expect(recovered).toEqual({ ok: true, root });
		expect(calls.map((call) => call.argv[0])).toEqual(["sync", "sync"]);
	});

	test("serializes parallel queries per root so only one sync runs", async () => {
		const root = dir();
		addIndex(root);
		let release: (() => void) | undefined;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let markStarted: (() => void) | undefined;
		const started = new Promise<void>((resolve) => {
			markStarted = resolve;
		});
		const { calls, run } = fakeRun(async (argv) => {
			if (argv[0] === "sync") {
				markStarted?.();
				await gate;
			}
			return {};
		});
		const manager = createCodeManager({ run });
		const config: CodeConfig = { autoIndex: "ask", autoSync: true };
		const first = manager.prepare(request(root, { config }));
		await started;
		const second = manager.prepare(request(root, { config }));
		release?.();
		const outcomes = await Promise.all([first, second]);
		expect(outcomes).toEqual([
			{ ok: true, root, maintenance: { synced: true } },
			{ ok: true, root },
		]);
		expect(calls.filter((call) => call.argv[0] === "sync")).toHaveLength(1);
	});
});

describe("plan mode and read-only delegation", () => {
	test("skips init and sync when the mode forbids writes, warning on a marked-dirty root", async () => {
		const root = dir();
		addIndex(root);
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run });
		const config: CodeConfig = { autoIndex: "on", autoSync: true };
		manager.markDirty(root);
		const plan = await manager.prepare(request(root, { config, planMode: true }));
		expect(plan.ok).toBe(true);
		if (plan.ok) {
			expect(plan.maintenance?.warning).toContain("may be stale");
			expect(plan.maintenance?.warning).toContain("plan mode");
		}
		const readOnly = await manager.prepare(request(root, { config, readOnly: true }));
		expect(readOnly.ok).toBe(true);
		if (readOnly.ok) {
			expect(readOnly.maintenance?.warning).toContain("may be stale");
			expect(readOnly.maintenance?.warning).toContain("read-only delegation");
		}
		expect(calls).toEqual([]);
	});

	test("stays silent on a clean skip or when autoSync is off", async () => {
		const root = dir();
		addIndex(root);
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run });
		expect(
			await manager.prepare(request(root, { config: { autoIndex: "on", autoSync: true }, planMode: true })),
		).toEqual({ ok: true, root });
		manager.markDirty(root);
		expect(
			await manager.prepare(request(root, { config: { autoIndex: "on", autoSync: false }, planMode: true })),
		).toEqual({ ok: true, root });
		expect(calls).toEqual([]);
	});

	test("refuses a missing index in plan mode and read-only delegation", async () => {
		const root = dir();
		const { calls, run } = fakeRun();
		const manager = createCodeManager({ run });
		const config: CodeConfig = { autoIndex: "on", autoSync: true };
		const plan = await manager.prepare(request(root, { config, planMode: true }));
		expect(plan.ok).toBe(false);
		if (!plan.ok) expect(plan.error).toContain("plan mode is read-only");
		const readOnly = await manager.prepare(request(root, { config, readOnly: true }));
		expect(readOnly.ok).toBe(false);
		if (!readOnly.ok) expect(readOnly.error).toContain("read-only delegation");
		expect(calls).toEqual([]);
	});
});
