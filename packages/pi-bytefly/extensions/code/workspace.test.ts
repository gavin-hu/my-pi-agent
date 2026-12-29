/**
 * Checkout-local index resolution: main-checkout subdirectories keep nearest-index
 * lookup, while a linked worktree uses only its own `.codegraph/` index.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ENV_CHECKOUT, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import {
	checkoutRootOf,
	codegraphDirNameFor,
	hasIndexAt,
	indexPath,
	inspectWorkspace,
	linkedWorktreeRoot,
	nearestIndexRoot,
} from "./workspace.ts";

const roots: string[] = [];
const savedRoot = process.env[ENV_ROOT];
const savedCheckout = process.env[ENV_CHECKOUT];

function dir(...parts: string[]): string {
	const base = mkdtempSync(join(tmpdir(), "bytefly-code-workspace-"));
	roots.push(base);
	const full = join(base, ...parts);
	mkdirSync(full, { recursive: true });
	return full;
}

function addIndex(root: string): void {
	mkdirSync(join(root, ".codegraph"), { recursive: true });
	writeFileSync(indexPath(root), "index");
}

function makeMain(): string {
	const main = dir("main");
	mkdirSync(join(main, ".git", "worktrees", "wt"), { recursive: true });
	return main;
}

function addWorktree(main: string, name = "wt"): string {
	const wt = join(main, ".pi", "worktrees", name);
	mkdirSync(wt, { recursive: true });
	writeFileSync(join(wt, ".git"), `gitdir: ${join(main, ".git", "worktrees", name)}\n`);
	return wt;
}

beforeEach(() => {
	delete process.env[ENV_ROOT];
	delete process.env[ENV_CHECKOUT];
});

afterEach(() => {
	delete process.env[ENV_ROOT];
	delete process.env[ENV_CHECKOUT];
});

afterAll(() => {
	if (savedRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = savedRoot;
	if (savedCheckout === undefined) delete process.env[ENV_CHECKOUT];
	else process.env[ENV_CHECKOUT] = savedCheckout;
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("workspace index resolution", () => {
	test("main-checkout subdirectories resolve the nearest ancestor index", () => {
		const main = dir("main");
		mkdirSync(join(main, ".git"), { recursive: true });
		addIndex(main);
		const deep = join(main, "src", "deep");
		mkdirSync(deep, { recursive: true });
		expect(nearestIndexRoot(deep)).toBe(main);
		const info = inspectWorkspace(deep);
		expect(info.linkedWorktree).toBe(false);
		expect(info.queryRoot).toBe(deep);
		expect(info.indexRoot).toBe(main);
	});

	test("a linked worktree never borrows the main checkout's index", () => {
		const main = makeMain();
		addIndex(main);
		const wt = addWorktree(main);
		const nested = join(wt, "src");
		mkdirSync(nested, { recursive: true });
		expect(linkedWorktreeRoot(wt)).toBe(wt);
		expect(linkedWorktreeRoot(nested)).toBe(wt);
		const info = inspectWorkspace(nested);
		expect(info.linkedWorktree).toBe(true);
		expect(info.queryRoot).toBe(wt);
		expect(info.indexRoot).toBeUndefined();
	});

	test("a linked worktree uses its own local index once present", () => {
		const main = makeMain();
		addIndex(main);
		const wt = addWorktree(main);
		addIndex(wt);
		expect(hasIndexAt(wt)).toBe(true);
		const info = inspectWorkspace(wt);
		expect(info.linkedWorktree).toBe(true);
		expect(info.queryRoot).toBe(wt);
		expect(info.indexRoot).toBe(wt);
	});

	test("an ordinary checkout root is not a linked worktree", () => {
		const main = dir("plain");
		mkdirSync(join(main, ".git"), { recursive: true });
		expect(linkedWorktreeRoot(main)).toBeUndefined();
	});

	test("the active worktree root from the environment decides the effective root", () => {
		const main = makeMain();
		const wt = addWorktree(main);
		addIndex(wt);
		const other = dir("other");
		process.env[ENV_ROOT] = wt;
		const info = inspectWorkspace(other);
		expect(info.linkedWorktree).toBe(true);
		expect(info.queryRoot).toBe(wt);
		expect(info.indexRoot).toBe(wt);
	});

	test("follows a custom CODEGRAPH_DIR and ignores an invalid one", () => {
		const root = dir("custom-dir");
		const custom = { env: { CODEGRAPH_DIR: "graph-cache" } };
		mkdirSync(join(root, "graph-cache"), { recursive: true });
		writeFileSync(indexPath(root, custom), "index");
		expect(hasIndexAt(root, custom)).toBe(true);
		expect(inspectWorkspace(root, custom).indexRoot).toBe(root);
		expect(codegraphDirNameFor(root, { env: { CODEGRAPH_DIR: "../escape" } })).toBe(".codegraph");
		expect(hasIndexAt(root, { env: { CODEGRAPH_DIR: "../escape" } })).toBe(false);
	});

	test("WSL2 Windows drives resolve .codegraph-wsl unless a custom name is set", () => {
		const wsl = { env: { WSL_DISTRO_NAME: "Ubuntu" }, platform: "linux" as const };
		expect(codegraphDirNameFor("/mnt/c/project", wsl)).toBe(".codegraph-wsl");
		expect(indexPath("/mnt/c/project", wsl)).toBe("/mnt/c/project/.codegraph-wsl/codegraph.db");
		expect(codegraphDirNameFor("/home/me/project", wsl)).toBe(".codegraph");
		expect(codegraphDirNameFor("/mnt/c/project", { ...wsl, env: { ...wsl.env, CODEGRAPH_DIR: "graph" } })).toBe(
			"graph",
		);
	});

	test("checkoutRootOf finds the nearest checkout root and leaves a plain directory alone", () => {
		const main = dir("root");
		mkdirSync(join(main, ".git"), { recursive: true });
		const deep = join(main, "src", "deep");
		mkdirSync(deep, { recursive: true });
		expect(checkoutRootOf(deep)).toBe(main);
		const wt = addWorktree(main);
		const wtSrc = join(wt, "src");
		mkdirSync(wtSrc, { recursive: true });
		expect(checkoutRootOf(wtSrc)).toBe(wt);
		const plain = dir("plain", "nested");
		expect(checkoutRootOf(plain)).toBe(plain);
	});
});
