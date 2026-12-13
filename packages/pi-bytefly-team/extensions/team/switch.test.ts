/**
 * The round's switch, and the two aliases it keeps for one release.
 *
 * Three entries became one (#1607), so the names people already have in their environment have to keep
 * doing what they did: `team` closes the whole round, `board` closes the cards and their page, and
 * `session-bus` closes the mail, the round's tool and the terminal board. The matrix is the point — a
 * switch that closed too much would take a surface a person still uses, and one that closed too little
 * would leave a half registered under a name that says it is off.
 *
 * Each half reads its own old name beside the entry's, which is why this suite drives the factory
 * rather than a half: the entry is the only place the three answers meet.
 */

import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { stubSession } from "../../../../test/helpers/board.ts";
import { useEnv } from "../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { stubWindow } from "../../../../test/helpers/team.ts";
import team from "./index.ts";

/** Everything one run of the factory puts in front of the model and the person. */
function register(disabled: string): { tools: string[]; commands: string[] } {
	const { restore } = useEnv({ [ENV_DISABLED_EXTENSIONS]: disabled });
	try {
		const fake = createFakePi();
		team(fake.pi, { board: { session: stubSession() }, member: { window: stubWindow() } });
		return { tools: [...fake.tools.keys()].sort(), commands: [...fake.commands.keys()].sort() };
	} finally {
		restore();
	}
}

describe("the round's switch", () => {
	test("registers the whole round when nothing is switched off", () => {
		expect(register("")).toEqual({
			tools: ["card", "team"],
			commands: ["board", "lead", "mails", "next", "team"],
		});
	});

	test("nothing at all when the entry's own name is off", () => {
		expect(register("team")).toEqual({ tools: [], commands: [] });
	});

	test("the cards' half alone, when the alias an older build documented is off", () => {
		// `PI_DISABLED_EXTENSIONS=board` is what the docs told a person to type to stop the cards, and it
		// must not take the round or the mail with it — the two halves it never owned.
		expect(register("board")).toEqual({ tools: ["team"], commands: ["mails", "team"] });
	});

	test("the mail's half alone, when its old name is off", () => {
		expect(register("session-bus")).toEqual({ tools: ["card"], commands: ["board", "lead", "next", "team"] });
	});

	test("both aliases together leave exactly the membership", () => {
		expect(register("board,session-bus")).toEqual({ tools: [], commands: ["team"] });
	});
});
