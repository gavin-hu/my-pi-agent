/**
 * The `git` entry's registration: one repository, three surfaces, and one switch each.
 *
 * What the tool *does* is `tool.test.ts`'s, and the areas keep their own suites; this suite holds the
 * factory to the rule that makes it an entry — it registers and starts nothing — and to the two ways a
 * person turns a surface off: the entry's own name, and the name an area answered to before the merge.
 */

import { describe, expect, test } from "bun:test";
import git from "./index.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { GIT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { WORKTREE_TOOL } from "./worktree/tools.ts";

/** A fake Pi with no tool of its own, so the registration is the whole surface. */
function makePi() {
	return createFakePi();
}

/** The three surfaces this one entry registers, as a person switches them. */
const AREAS = { tool: GIT_TOOL, checkout: WORKTREE_TOOL, undo: "rewind" } as const;

describe("registration", () => {
	test("registers the tool, the checkout and the undo, and starts nothing", async () => {
		const fake = makePi();
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, () => git(fake.pi));
		// The tool invents nothing at start, and hides nothing either: it is registered active, and what a
		// session may run is the mode's judge and the round's gate, per call (#1621).
		expect(fake.tools.get(GIT_TOOL)?.defaultActive).toBeUndefined();
		expect(fake.tools.has(WORKTREE_TOOL)).toBe(true);
		expect([...fake.commands.keys()].sort()).toEqual(["rewind", "worktree"]);
		expect([...fake.flags.keys()]).toEqual(["worktree"]);
		// The long-lived work is each area's own `session_start`, not the factory's.
		expect(fake.handlers.size).toBeGreaterThan(0);
	});

	test("registers nothing when the entry is disabled by its own name", async () => {
		const fake = makePi();
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "git" }, () => git(fake.pi));
		expect(fake.tools.size).toBe(0);
		expect(fake.commands.size).toBe(0);
		expect(fake.handlers.size).toBe(0);
	});

	test("keeps the tool when only an area's old name is disabled", async () => {
		// The switch a person already had: `worktree` removes the checkout and leaves the readers and
		// writers of `git`, and `rewind` removes the undo alone.
		for (const [area, gone] of [
			["worktree", AREAS.checkout],
			["rewind", AREAS.undo],
		] as const) {
			const fake = makePi();
			await withEnv({ [ENV_DISABLED_EXTENSIONS]: area }, () => git(fake.pi));
			expect(fake.tools.has(GIT_TOOL), area).toBe(true);
			expect(fake.tools.has(gone), area).toBe(false);
			expect(fake.commands.has(gone), area).toBe(false);
		}
	});
});
