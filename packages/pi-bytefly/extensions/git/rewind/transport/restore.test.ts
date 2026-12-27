import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Snapshot } from "../types.ts";
import type { RunGit } from "./git.ts";
import { applyRestore, planRestore } from "./restore.ts";

const cleanup: string[] = [];

afterEach(() => {
	for (const dir of cleanup.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempRoot(): string {
	const root = mkdtempSync(join(tmpdir(), "pi-rewind-restore-"));
	cleanup.push(root);
	return root;
}

function targetFor(root: string): Snapshot {
	return {
		id: "c-1",
		ref: "refs/pi/rewind/c-1",
		commit: "snapshot-commit",
		reason: "auto",
		timestamp: 1,
		root,
		head: "head-1",
		clean: false,
		includeUntracked: true,
		sessionId: "session-1",
		entryId: "entry-1",
	};
}

interface FakeOptions {
	nameStatus?: string;
	failDiff?: boolean;
	busyMarker?: boolean;
	record?: string[][];
}

function ok(stdout = ""): { stdout: string; stderr: string; code: number } {
	return { stdout, stderr: "", code: 0 };
}

function fakeGit(options: FakeOptions): RunGit {
	return async (args) => {
		options.record?.push([...args]);
		if (args[0] === "rev-parse") {
			if (!options.busyMarker) return ok("");
			const names = args.filter((_arg, index) => index >= 2 && index % 2 === 0);
			return ok(names.map((name, index) => (index === 0 ? ".git/MERGE_HEAD" : `.git/${name}`)).join("\n"));
		}
		if (args[0] === "write-tree") return ok("current-tree\n");
		if (args[0] === "add" || args[0] === "read-tree" || args.includes("checkout")) return ok();
		if (args.includes("--name-status")) {
			if (options.failDiff) return { stdout: "", stderr: "fatal: bad revision", code: 1 };
			return ok(options.nameStatus ?? "");
		}
		if (args.includes("--stat")) return ok(" file.txt | 1 +\n");
		return { stdout: "", stderr: `unexpected git args: ${args.join(" ")}`, code: 1 };
	};
}

describe("rewind restore plan and apply", () => {
	test("planRestore parses NUL paths and reports a diff failure instead of an empty plan", async () => {
		const root = tempRoot();
		const record: string[][] = [];
		const result = await planRestore(
			{ runGit: fakeGit({ record, nameStatus: "M\0中文 名.txt\0A\0new.txt\0" }) },
			{ root, indexFile: join(root, ".git", "index"), target: targetFor(root) },
		);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.plan.paths).toEqual([
				{ path: "中文 名.txt", change: "modified" },
				{ path: "new.txt", change: "added" },
			]);
			expect(result.plan.changed).toBe(1);
			expect(result.plan.removed).toBe(1);
		}
		const nameStatusArgs = record.find((args) => args.includes("--name-status"));
		expect(nameStatusArgs).toContain("-z");

		const failed = await planRestore(
			{ runGit: fakeGit({ failDiff: true }) },
			{ root, indexFile: join(root, ".git", "index"), target: targetFor(root) },
		);
		expect(failed).toEqual({ ok: false, reason: "fatal: bad revision" });
	});

	test("partial restore checks out snapshot paths and deletes selected additions including Unicode names", async () => {
		const root = tempRoot();
		mkdirSync(join(root, ".git"), { recursive: true });
		for (const name of ["new.txt", "to.txt", "added 中文.txt"]) writeFileSync(join(root, name), "created\n");
		writeFileSync(join(root, "keep.txt"), "modified\n");
		const record: string[][] = [];
		const runGit = fakeGit({
			record,
			nameStatus: ["M\0keep.txt\0", "A\0new.txt\0", "R100\0from.txt\0to.txt\0", "A\0added 中文.txt\0", ""].join(""),
		});
		const summary = await applyRestore(
			{ runGit },
			{
				root,
				indexFile: join(root, ".git", "index"),
				target: targetFor(root),
				paths: ["keep.txt", "new.txt", "to.txt", "added 中文.txt"],
			},
		);
		const checkout = record.find((args) => args.includes("checkout"));
		expect(checkout).toBeDefined();
		expect(checkout).toContain("keep.txt");
		expect(checkout).toContain("from.txt");
		expect(checkout).not.toContain("to.txt");
		expect(existsSync(join(root, "new.txt"))).toBe(false);
		expect(existsSync(join(root, "to.txt"))).toBe(false);
		expect(existsSync(join(root, "added 中文.txt"))).toBe(false);
		expect(existsSync(join(root, "keep.txt"))).toBe(true);
		expect(summary).toEqual({
			id: "c-1",
			commit: "snapshot-commit",
			root,
			changed: 2,
			removed: 2,
			of: 4,
		});
	});

	test("whole-tree restore uses read-tree reset and removes added paths", async () => {
		const root = tempRoot();
		mkdirSync(join(root, ".git"), { recursive: true });
		writeFileSync(join(root, "new.txt"), "created\n");
		const record: string[][] = [];
		const runGit = fakeGit({ record, nameStatus: "A\0new.txt\0" });
		const summary = await applyRestore(
			{ runGit },
			{ root, indexFile: join(root, ".git", "index"), target: targetFor(root) },
		);
		expect(record.some((args) => args[0] === "read-tree" && args.includes("--reset"))).toBe(true);
		expect(existsSync(join(root, "new.txt"))).toBe(false);
		expect(summary.removed).toBe(1);
		expect(summary.of).toBeUndefined();
	});

	test("both plan and apply refuse while a git operation is in progress", async () => {
		const root = tempRoot();
		mkdirSync(join(root, ".git"), { recursive: true });
		writeFileSync(join(root, ".git", "MERGE_HEAD"), "head\n");
		const runGit = fakeGit({ busyMarker: true, nameStatus: "" });
		const input = { root, indexFile: join(root, ".git", "index"), target: targetFor(root) };
		expect(await planRestore({ runGit }, input)).toEqual({
			ok: false,
			reason: "a git merge is in progress; finish or abort it before restoring.",
		});
		await expect(applyRestore({ runGit }, input)).rejects.toThrow(
			"a git merge is in progress; finish or abort it before restoring.",
		);
	});
});
