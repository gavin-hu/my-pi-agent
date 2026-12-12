/**
 * A checkout's state, as the two status surfaces derive it — including the answer git can refuse.
 *
 * `git status` exits non-zero for a held index, a permission, or a submodule it cannot walk, and the
 * two callers that act on "clean" both discard work: `enter` resets a reused tree to the fresh base,
 * `exit` removes one. So a refusal is a third state here rather than an empty list, and the marks
 * word it as unread instead of saying the checkout holds nothing.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { tempDir } from "../../../../../test/helpers/env.ts";
import type { CheckoutStatus } from "./registry.ts";
import { statusOf } from "./registry.ts";
import { statusMarks } from "./status.ts";

/** A `pi` whose `git status` answers with the exit code and output a case asks for. */
function statusPi(code: number, stdout = "?? a.txt\n"): ExtensionAPI {
	return {
		exec: async (_command: string, args: string[]) =>
			args[0] === "status" ? { stdout, stderr: "", code } : { stdout: "", stderr: "", code: 1 },
	} as unknown as ExtensionAPI;
}

/** A checkout directory that exists, so the row is a state rather than `missing`. */
function checkoutDir(): string {
	const dir = join(tempDir("worktree-status-"), "tree");
	mkdirSync(dir, { recursive: true });
	return dir;
}

/** A clean status, as a literal, so a case can vary one field and read the marks. */
const CLEAN: CheckoutStatus = {
	path: "/repo/.pi/worktrees/tree",
	state: "clean",
	changed: 0,
	ahead: 0,
	behind: 0,
	merged: false,
	locked: false,
	staleLock: false,
};

describe("a checkout's state", () => {
	test("a clean tree counts nothing", async () => {
		const status = await statusOf(statusPi(0, ""), { path: checkoutDir() });
		expect(status.state).toBe("clean");
		expect(status.changed).toBe(0);
	});

	test("a tree with changes counts them", async () => {
		const status = await statusOf(statusPi(0), { path: checkoutDir() });
		expect(status.state).toBe("dirty");
		expect(status.changed).toBe(1);
	});

	test("a refused status is unknown, and never clean", async () => {
		const status = await statusOf(statusPi(128, ""), { path: checkoutDir() });
		expect(status.state).toBe("unknown");
		expect(status.changed).toBeUndefined();
	});

	test("a directory that is gone is missing, and asks git nothing", async () => {
		let asked = false;
		const pi = {
			exec: async () => {
				asked = true;
				return { stdout: "", stderr: "", code: 0 };
			},
		} as unknown as ExtensionAPI;
		const status = await statusOf(pi, { path: join(tempDir("worktree-status-gone-"), "tree") });
		expect(status.state).toBe("missing");
		expect(asked).toBe(false);
	});

	test("the marks say the changes are unread rather than clean", () => {
		expect(statusMarks(CLEAN, false)).toEqual(["clean"]);
		expect(statusMarks({ ...CLEAN, state: "dirty", changed: 3 }, false)).toEqual(["dirty (3)"]);
		expect(statusMarks({ ...CLEAN, state: "unknown", changed: undefined }, false)).toEqual(["unread (status)"]);
		// The current row keeps its own mark first, because that is the row a reader looks for.
		expect(statusMarks({ ...CLEAN, state: "unknown", changed: undefined }, true)[0]).toBe("current");
	});
});
