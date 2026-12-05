/**
 * The `git` entry's registration: one tool, no command, no start.
 *
 * What the tool *does* is `tool.test.ts`'s; this suite holds the factory to the rule that makes it
 * an entry — it registers and nothing more — and the switch that takes it away.
 */

import { describe, expect, test } from "bun:test";
import git from "./index.ts";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/kernel/host/env.ts";
import { GIT_TOOL } from "../../lib/kernel/host/tool-names.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { withEnv } from "../../test/helpers/env.ts";

/** A fake Pi with no tool of its own, so the registration is the whole surface. */
function makePi() {
	return createFakePi();
}

describe("registration", () => {
	test("registers `git` and nothing else", async () => {
		const fake = makePi();
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, () => git(fake.pi));
		expect([...fake.tools.keys()]).toEqual([GIT_TOOL]);
		expect(fake.commands.size).toBe(0);
		expect(fake.tools.get(GIT_TOOL)?.defaultActive).toBe(false);
	});

	test("registers nothing when disabled", async () => {
		const fake = makePi();
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "git" }, () => git(fake.pi));
		expect(fake.tools.size).toBe(0);
	});
});
