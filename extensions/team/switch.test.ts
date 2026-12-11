/**
 * The cards' entry, and the switch that is its own.
 *
 * The round was this entry's second half until #1553; it is `extensions/team/` now, so what is left to
 * pin here is that the cards never reach for it — no `/team`, whatever the environment says — and that
 * the cards' own switch still turns them off. The round's switch is `extensions/team/extension.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/host/env.ts";
import { stubSession } from "../../test/helpers/board.ts";
import { withEnv } from "../../test/helpers/env.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { registerRound as board } from "./round.ts";

describe("the cards' entry and its switch", () => {
	test("registers no round, whichever extension name is switched off", () => {
		for (const disabled of ["", "team"]) {
			withEnv({ [ENV_DISABLED_EXTENSIONS]: disabled }, () => {
				const fake = createFakePi();
				board(fake.pi, { session: stubSession() });
				expect([...fake.tools.keys()]).toEqual(["board", "card"]);
				expect([...fake.commands.keys()]).toEqual(["board", "lead"]);
			});
		}
	});

	test("registers nothing at all when its own switch is off", () => {
		withEnv({ [ENV_DISABLED_EXTENSIONS]: "board" }, () => {
			const fake = createFakePi();
			board(fake.pi, { session: stubSession() });
			expect(fake.tools.size).toBe(0);
			expect(fake.commands.size).toBe(0);
		});
	});
});
