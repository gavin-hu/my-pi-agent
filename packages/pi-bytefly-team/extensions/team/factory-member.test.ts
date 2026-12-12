/**
 * The factory: one command, no tool, no listener, and silence when the package
 * disables it.
 *
 * `team` is the extension that carries the bus dependency, so the property worth
 * pinning is that it registers without a bus being present — the dependency is a
 * nested request that fails with a message, never a start-up requirement. It also
 * registers no lifecycle handler: the bar's chip is a read of the session's row
 * (`extensions/bytefly/footer`), so a turn here has nothing to announce.
 */

import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { stubWindow } from "../../../../test/helpers/team.ts";
import { registerMember as team } from "./member/register.ts";

/**
 * The environment every test here wants: the empty disable list, so the factory
 * registers.
 */
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

describe("the team extension", () => {
	test("registers one command, no tool, and opens nothing", async () => {
		await withEnv(ENABLED, () => {
			const fake = createFakePi();
			team(fake.pi, { window: stubWindow() });
			// A handoff is `card hand`, a question is `team send`, and the seat is `board seat`: the
			// round needs no verb of its own, so a second tool over the same cards cannot drift from them.
			expect(fake.tools.size).toBe(0);
			// `/team` prints the round; the store and the bus are read when it runs, not now.
			expect([...fake.commands.keys()]).toEqual(["team"]);
		});
	});

	test("registers with the cards' entry switched off, which is the other half of #1182", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "board" }, () => {
			const fake = createFakePi();
			team(fake.pi, { window: stubWindow() });
			// The round is a read of the cards, not a branch inside them: `board` off must not take
			// `/team` with it, and this entry reads no switch but its own.
			expect([...fake.commands.keys()]).toEqual(["team"]);
		});
	});

	test("registers nothing when the package disabled it", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "team" }, () => {
			const fake = createFakePi();
			team(fake.pi, { window: stubWindow() });
			expect(fake.tools.size).toBe(0);
			expect(fake.commands.size).toBe(0);
		});
	});

	test("registers no turn handler, so nothing announces a name", async () => {
		await withEnv(ENABLED, () => {
			const fake = createFakePi();
			team(fake.pi, { window: stubWindow() });
			// The one handler this entry keeps is the cwd a command completes against. The turn's announce
			// is gone: a name is a fact of the record, drawn by whoever reads it, and a handler here would
			// be a second answer to "what is this session called".
			expect([...fake.handlers.keys()]).toEqual(["session_start"]);
		});
	});
});
