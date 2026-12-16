/**
 * The `team` tool's join: a name the team states, and a person's yes.
 *
 * Two rules, one door. A join writes the word peers address and arms the mail that starts turns, so
 * the team's list decides which word a model may take — a session that could rename itself to any
 * word would wear a name no footer draws — and the person answers before anything is written. `name`
 * is the same door's rename half, so it takes both rules; `/team join <label>` typed is a person's
 * own word and takes neither, because typing is the confirmation.
 *
 * The take itself is `lib/record/team/name.test.ts`'s; this suite holds the wiring: which door the
 * tool asks, what a refusal passes through, and the three answers that write nothing. A lease is the
 * join's inverse, so `leave` takes the same person's yes — a turn with nobody to ask names
 * `/team leave` rather than closing a row nobody was told about.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { scratchDir } from "../../../../../test/helpers/env.ts";
import {
	busToolSession as session,
	joinBusSession as joins,
	nameDoors,
} from "../../../../../test/helpers/fixtures/session-bus-tool.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

describe("a join is the team's name and the person's yes", () => {
	test("takes a stated name, asks the person, and says what opened", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: nameDoors(["ada"]),
			confirm: true,
		});
		await me.bus.start(me.ctx);
		const joined = await me.tool.execute("call", { action: "join", name: "ada" }, undefined, undefined, me.ctx);
		expect(joined.isError).toBeFalsy();
		expect(joined.content[0]?.text).toBe("Joined as `ada` · mail wakes this session.");
		expect((await me.bus.status()).onBus).toBe(true);
		await me.bus.stop();
	});

	test("refuses a name the team does not state, in the door's own words", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: nameDoors(["ada"]),
			confirm: true,
		});
		await me.bus.start(me.ctx);
		const refused = await me.tool.execute(
			"call",
			{ action: "join", name: "billing-lead" },
			undefined,
			undefined,
			me.ctx,
		);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("the team's names are ada");
		// Refused before the record is touched, so the retry with a name the team holds is one call away.
		expect((await me.bus.status()).onBus).toBe(false);
		await me.bus.stop();
	});

	test("writes nothing when the person says no", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: nameDoors(["ada"]),
			confirm: false,
		});
		await me.bus.start(me.ctx);
		const joined = await me.tool.execute("call", { action: "join" }, undefined, undefined, me.ctx);
		expect(joined.isError).toBeFalsy();
		expect(joined.content[0]?.text).toBe("Joined nothing: the round is as it was.");
		expect((await me.bus.status()).onBus).toBe(false);
		await me.bus.stop();
	});

	test("with nobody to ask, names the door a person types", async () => {
		// A print or rpc turn has no one to confirm with, and a join nobody answered is the name a peer
		// then addresses: refused, with the typed door in the sentence.
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: nameDoors(["ada"]),
			confirm: true,
			hasUI: false,
		});
		const refused = await me.tool.execute("call", { action: "join", name: "ada" }, undefined, undefined, me.ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("/team join ada");
		expect(refused.content[0]?.text).toContain("asks a person");
	});

	test("a rename takes the same two rules, so neither door is the way around them", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: nameDoors(["ada"]),
			confirm: true,
		});
		await joins(me);
		const renamed = await me.tool.execute("call", { action: "name", name: "ada" }, undefined, undefined, me.ctx);
		expect(renamed.content[0]?.text).toBe("Named `ada`.");
		const unstated = await me.tool.execute("call", { action: "name", name: "tom" }, undefined, undefined, me.ctx);
		expect(unstated.isError).toBe(true);
		expect(unstated.content[0]?.text).toContain("the team's names are ada");
		await me.bus.stop();
	});

	test("a rename leaves the mail watch off, on or waking as it was", async () => {
		for (const [mode, expected] of [
			["off", undefined],
			["on", { armed: true, wake: false }],
			["wake", { armed: true, wake: true }],
		] as const) {
			const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
				doors: nameDoors(["ada"]),
				confirm: true,
			});
			await joins(me);
			if (mode !== "off") await me.bus.watchMode(mode);
			const renamed = await me.tool.execute("call", { action: "name", name: "ada" }, undefined, undefined, me.ctx);
			expect(renamed.isError).toBeFalsy();
			expect((await me.bus.status()).watching).toEqual(expected);
			await me.bus.stop();
		}
	});
});

describe("a leave is the join's inverse and asks the person too", () => {
	test("asks the person and takes the row down when they say yes", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], { confirm: true });
		await joins(me);
		const left = await me.tool.execute("call", { action: "leave" }, undefined, undefined, me.ctx);
		expect(left.isError).toBeFalsy();
		expect(left.content[0]?.text).toBe("Left the round.");
		expect((await me.bus.status()).onBus).toBe(false);
		await me.bus.stop();
	});

	test("writes nothing when the person says no", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], { confirm: false });
		await joins(me);
		const left = await me.tool.execute("call", { action: "leave" }, undefined, undefined, me.ctx);
		expect(left.isError).toBeFalsy();
		expect(left.content[0]?.text).toBe("Left nothing: the round is as it was.");
		expect((await me.bus.status()).onBus).toBe(true);
		await me.bus.stop();
	});

	test("with nobody to ask, names the door a person types", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			confirm: true,
			hasUI: false,
		});
		await joins(me);
		const refused = await me.tool.execute("call", { action: "leave" }, undefined, undefined, me.ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("/team leave");
		expect(refused.content[0]?.text).toContain("asks a person");
		expect((await me.bus.status()).onBus).toBe(true);
		await me.bus.stop();
	});

	test("refuses while the round still holds this session, even when the person would say yes", async () => {
		const blocked =
			"team: still on the team — #935 execute is yours.\n  card release 935 — with no record, only the lead can take it back.";
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: { ...nameDoors(["ada"]), blockers: async () => blocked },
			confirm: true,
		});
		await joins(me);
		const refused = await me.tool.execute("call", { action: "leave" }, undefined, undefined, me.ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("still on the team — #935 execute is yours");
		expect(refused.content[0]?.text).toContain("card release 935");
		expect((await me.bus.status()).onBus).toBe(true);
		await me.bus.stop();
	});

	test("reads the blockers before the person's question, so a turn with no UI is refused by the fact", async () => {
		const me = session(scratchDir(temps, "pi-session-bus-"), "/repo", "s1", "sam", [], {
			doors: {
				...nameDoors(["ada"]),
				blockers: async () => "team: still on the team — this session holds the board's seat.",
			},
			confirm: true,
			hasUI: false,
		});
		await joins(me);
		const refused = await me.tool.execute("call", { action: "leave" }, undefined, undefined, me.ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("holds the board's seat");
		expect(refused.content[0]?.text).not.toContain("asks a person");
		await me.bus.stop();
	});
});
