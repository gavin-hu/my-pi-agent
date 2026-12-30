/**
 * Worktree checkout resolution: a linked worktree's pointer file is read at the worktree root even
 * when the session cwd sits in a subdirectory, while an ordinary checkout stops the walk.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectDocumentRoot } from "./config.ts";
import { checkoutRoot, linkedWorktreeCheckout } from "./worktree.ts";

const base = mkdtempSync(join(tmpdir(), "pi-worktree-root-"));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe("linkedWorktreeCheckout", () => {
	test("walks up from a worktree subdirectory to the pointer file and returns the main checkout", () => {
		const main = join(base, "main");
		const worktree = join(base, "linked");
		const nested = join(worktree, "src", "deep");
		mkdirSync(join(main, ".git", "worktrees", "linked"), { recursive: true });
		mkdirSync(nested, { recursive: true });
		writeFileSync(join(worktree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "linked")}\n`);

		expect(linkedWorktreeCheckout(worktree)).toBe(main);
		expect(linkedWorktreeCheckout(nested)).toBe(main);
		expect(checkoutRoot(nested)).toBe(main);
		expect(projectDocumentRoot(nested)).toBe(main);
	});

	test("stops at an ordinary checkout and does not claim a linked worktree above it", () => {
		const main = join(base, "ordinary");
		const nested = join(main, "src");
		mkdirSync(join(main, ".git"), { recursive: true });
		mkdirSync(nested, { recursive: true });

		expect(linkedWorktreeCheckout(main)).toBeUndefined();
		expect(linkedWorktreeCheckout(nested)).toBeUndefined();
		expect(projectDocumentRoot(nested)).toBe(nested);
	});
});
