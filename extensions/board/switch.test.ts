/**
 * The one entry's two switches (#1182).
 *
 * `board` and `team` are one extension with two enable names, because the round is a
 * read of the cards: neither half may take the other with it. The four chips and the
 * two pending sources stay separate for the same reason — a name is a fact.
 */

import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "../../lib/kernel/host/env.ts";
import { stubSession } from "../../test/helpers/board.ts";
import { withEnv } from "../../test/helpers/env.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import board from "./index.ts";

describe("the board entry's two switches", () => {
	test("the round survives the cards being switched off", () => {
		withEnv({ [ENV_DISABLED_EXTENSIONS]: "board" }, () => {
			const fake = createFakePi();
			board(fake.pi, { session: stubSession() });
			expect(fake.tools.size).toBe(0);
			expect([...fake.commands.keys()]).toEqual(["team"]);
		});
	});

	test("the cards survive the round being switched off", () => {
		withEnv({ [ENV_DISABLED_EXTENSIONS]: "team" }, () => {
			const fake = createFakePi();
			board(fake.pi, { session: stubSession() });
			expect([...fake.tools.keys()]).toEqual(["board", "card"]);
			expect([...fake.commands.keys()]).toEqual(["board", "lead"]);
		});
	});
});
