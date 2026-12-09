import { describe, expect, test } from "bun:test";
import { bareCtx } from "../../../test/helpers/context.ts";
import { makeFakePi } from "../../../test/helpers/fakes.ts";
import { createProjectReader, type ProjectDeps } from "./project.ts";

const execOf = (stdout = "") => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });

/**
 * What git prints for this package's own layout: the main checkout first, the worktree the session
 * sits in second. That order is git's promise and the reason the first entry is the name.
 */
const PORCELAIN = [
	"worktree /Users/u/repo/my-pi-agent",
	"HEAD 1111111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
	"branch refs/heads/main",
	"",
	"worktree /Users/u/repo/my-pi-agent/.pi/worktrees/1562-footer-project",
	"HEAD 2222222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
	"branch refs/heads/worktree-1562-footer-project",
	"",
].join("\n");

describe("the project reader", () => {
	test("names the repository a worktree belongs to, not the worktree", async () => {
		const calls: string[][] = [];
		const { pi } = makeFakePi({
			exec: async (command, args) => {
				calls.push([command, ...args]);
				return execOf(PORCELAIN);
			},
		});
		const reader = createProjectReader(pi);

		expect(await reader.sync(bareCtx("/Users/u/repo/my-pi-agent/.pi/worktrees/1562-footer-project"))).toBe(true);
		expect(reader.name()).toBe("my-pi-agent");
		expect(calls).toEqual([["git", "worktree", "list", "--porcelain"]]);
	});

	test("pays one read for a directory that did not move", async () => {
		let reads = 0;
		const read: NonNullable<ProjectDeps["read"]> = async () => {
			reads += 1;
			return "/Users/u/repo/my-pi-agent";
		};
		const reader = createProjectReader({ exec: async () => execOf() }, { read });
		const ctx = bareCtx("/Users/u/repo/my-pi-agent");

		expect(await reader.sync(ctx)).toBe(true);
		// A frame asks the reader for its word; a turn asks it to look again, and looking again from the
		// same directory is not a process.
		expect(await reader.sync(ctx)).toBe(false);
		expect(reads).toBe(1);
		expect(reader.name()).toBe("my-pi-agent");
	});

	test("re-reads when the session moves, and says the word changed", async () => {
		const roots = new Map([
			["/repo/a", "/repo/alpha"],
			["/repo/b", "/repo/beta"],
		]);
		const reader = createProjectReader({ exec: async () => execOf() }, { read: async (cwd) => roots.get(cwd) });

		expect(await reader.sync(bareCtx("/repo/a"))).toBe(true);
		expect(reader.name()).toBe("alpha");
		expect(await reader.sync(bareCtx("/repo/b"))).toBe(true);
		expect(reader.name()).toBe("beta");
	});

	test("draws nothing outside a repository", async () => {
		const reader = createProjectReader({ exec: async () => execOf() }, { read: async () => undefined });

		expect(await reader.sync(bareCtx("/tmp/scratch"))).toBe(false);
		expect(reader.name()).toBeNull();
	});

	test("keeps the last name when a read fails, rather than blinking the cell off", async () => {
		let fail = false;
		const reader = createProjectReader(
			{ exec: async () => execOf() },
			{
				read: async () => {
					if (fail) throw new Error("git is slow");
					return "/repo/my-pi-agent";
				},
			},
		);

		await reader.sync(bareCtx("/repo/one"));
		fail = true;
		// A failed read is not a moved session: the name stands, and nothing is drawn differently.
		expect(await reader.sync(bareCtx("/repo/two"))).toBe(false);
		expect(reader.name()).toBe("my-pi-agent");
	});

	test("asks again after a failed read, because a failure is not remembered", async () => {
		let fail = true;
		let reads = 0;
		const reader = createProjectReader(
			{ exec: async () => execOf() },
			{
				read: async () => {
					reads += 1;
					if (fail) throw new Error("git is slow");
					return "/repo/my-pi-agent";
				},
			},
		);
		const ctx = bareCtx("/repo/my-pi-agent");

		expect(await reader.sync(ctx)).toBe(false);
		expect(reader.name()).toBeNull();

		fail = false;
		expect(await reader.sync(ctx)).toBe(true);
		expect(reader.name()).toBe("my-pi-agent");
		expect(reads).toBe(2);
	});

	test("forgets the name and the directory on clear, so the next session reads its own", async () => {
		let reads = 0;
		const reader = createProjectReader(
			{ exec: async () => execOf() },
			{
				read: async () => {
					reads += 1;
					return "/repo/my-pi-agent";
				},
			},
		);
		const ctx = bareCtx("/repo/my-pi-agent");

		await reader.sync(ctx);
		reader.clear();
		expect(reader.name()).toBeNull();
		expect(await reader.sync(ctx)).toBe(true);
		expect(reads).toBe(2);
	});
});
