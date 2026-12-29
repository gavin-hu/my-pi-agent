/**
 * The branch-tracking reader: the off-frame held counts, the change signal a
 * repaint reads, and the rule that a failed read keeps the last answer.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import type { Tracking } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { createTrackingReader } from "./tracking.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-tracking-"));
	roots.push(dir);
	return realpathSync.native(dir);
}

const pi = {} as unknown as Pick<ExtensionAPI, "exec">;

function ctxOf(cwd: string): ExtensionContext {
	return { cwd } as unknown as ExtensionContext;
}

describe("createTrackingReader", () => {
	test("holds nothing before a read, reads at the resolved cwd, and signals a change", async () => {
		const cwd = tempDir();
		const seen: string[] = [];
		let next: Tracking | undefined = { ahead: 2, behind: 1 };
		const reader = createTrackingReader(pi, {
			read: async (asked) => {
				seen.push(asked);
				return next;
			},
		});
		expect(reader.value()).toBeNull();
		expect(await reader.sync(ctxOf(cwd))).toBe(true);
		expect(seen).toEqual([cwd]);
		expect(reader.value()).toEqual({ ahead: 2, behind: 1 });

		expect(await reader.sync(ctxOf(cwd))).toBe(false);
		next = { ahead: 2, behind: 2 };
		expect(await reader.sync(ctxOf(cwd))).toBe(true);
		next = undefined;
		expect(await reader.sync(ctxOf(cwd))).toBe(true);
		expect(reader.value()).toBeNull();
	});

	test("a failed read keeps the last counts and answers no change", async () => {
		const cwd = tempDir();
		let fail = false;
		const reader = createTrackingReader(pi, {
			read: async () => {
				if (fail) throw new Error("git not here");
				return { ahead: 1, behind: 0 };
			},
		});
		await reader.sync(ctxOf(cwd));
		fail = true;
		expect(await reader.sync(ctxOf(cwd))).toBe(false);
		expect(reader.value()).toEqual({ ahead: 1, behind: 0 });
	});

	test("clear forgets the held counts so the next session reads its own", async () => {
		const reader = createTrackingReader(pi, { read: async () => ({ ahead: 1, behind: 0 }) });
		await reader.sync(ctxOf(tempDir()));
		reader.clear();
		expect(reader.value()).toBeNull();
	});

	test("keeps tracking on the session checkout while a worktree is published", async () => {
		const main = tempDir();
		const worktree = tempDir();
		const previous = process.env[ENV_ROOT];
		process.env[ENV_ROOT] = worktree;
		try {
			const seen: string[] = [];
			const reader = createTrackingReader(pi, {
				read: async (asked) => {
					seen.push(asked);
					return { ahead: 1, behind: 0 };
				},
			});
			await reader.sync(ctxOf(main));
			expect(seen).toEqual([main]);
		} finally {
			if (previous === undefined) delete process.env[ENV_ROOT];
			else process.env[ENV_ROOT] = previous;
		}
	});
});
