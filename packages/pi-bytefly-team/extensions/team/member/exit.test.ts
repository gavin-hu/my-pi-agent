/**
 * `/team leave` — leaving the team, and the two things that hold a session on it.
 *
 * The leave itself belongs to the bus (`extensions/session-bus/leave.test.ts`), so what this suite
 * owns is the command's order: the refusals are read before the bus is asked, each names the door
 * that frees it, and a session that holds nothing is off the team with the line saying what it gave
 * up. A fake seam is the whole point — a case here would otherwise need a bus, and the bus's own
 * cases already drive one.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { Unregistered } from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";
import { actorOf } from "@gavin-hu/pi-bytefly/lib/record/team/who.ts";
import { advance } from "../../../../../test/helpers/board-flow.ts";
import { takeSeatFor } from "../../../../../test/helpers/board.ts";
import { registeredRecord } from "../../../../../test/helpers/bus.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { teamCommandHarness } from "../../../../../test/helpers/team.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_760_000_000_000;

/** The command on a board of this suite's, with the leave it records instead of asking a bus. */
const mount = teamCommandHarness(NOW, temps.track);

/** One mounted command, as the seeding helpers below read it. */
type Mounted = ReturnType<typeof mount>;

/** The seat a mounted session holds: the record `who()` reads, written where `/lead` would write it. */
async function seatOn(mounted: Mounted): Promise<void> {
	await takeSeatFor({ runtime: mounted.board.runtime, ctx: mounted.ctx, cwd: mounted.board.cwd, now: NOW });
}

/** The leave seam, recording that it was asked and answering what the case says. */
function leaving(answer: Unregistered) {
	const asked: string[] = [];
	return { asked, leave: { unregister: async () => (asked.push("unregister"), answer) } };
}

describe("leaving the team", () => {
	test("leaves a session that holds nothing, and names what it gave up", async () => {
		const { asked, leave } = leaving({
			ok: true,
			removed: true,
			record: registeredRecord("billing-lead"),
			released: ["src/billing"],
		});
		const { command, ctx, notifications } = mount({ leave });

		await command.handler("leave", ctx);

		expect(asked).toEqual(["unregister"]);
		expect(notifications.at(-1)).toBe(
			"team: s-lead is off the team — its record is gone and the name is free. Released: src/billing.",
		);
	});

	test("says nothing was given up when there were no claims, and reads it as an ordinary answer", async () => {
		const { leave } = leaving({ ok: true, removed: true, record: registeredRecord("billing-lead"), released: [] });
		const { command, ctx, notifications } = mount({ leave });

		await command.handler("leave", ctx);

		expect(notifications.at(-1)).toBe("team: s-lead is off the team — its record is gone and the name is free.");
	});

	test("asks who once, so one leave reads the standings once", async () => {
		const { leave } = leaving({ ok: true, removed: true, record: registeredRecord("billing-lead"), released: [] });
		const { command, ctx, notifications, window } = mount({ leave });
		// The blockers and the name both need this session's own row, and reading it twice pays the roster
		// twice: `who` is one read, and a leave asks it once.
		let asked = 0;
		const who = window.who;
		window.who = (inner, cwd) => ((asked += 1), who(inner, cwd));

		await command.handler("leave", ctx);

		expect(asked).toBe(1);
		expect(notifications.at(-1)).toBe("team: s-lead is off the team — its record is gone and the name is free.");
	});

	test("reads a session that was on no bus as nothing to leave, not as a failure", async () => {
		const { leave } = leaving({ ok: true, removed: false });
		const { command, ctx, notifications } = mount({ leave });

		await command.handler("leave", ctx);

		expect(notifications.at(-1)).toBe("team: not on the team — nothing to leave");
	});

	test("a bus that refused says why, and nothing about this session changed", async () => {
		const { leave } = leaving({ ok: false, error: "the session bus did not answer." });
		const { command, ctx, notifications } = mount({ leave });

		await command.handler("leave", ctx);

		expect(notifications.at(-1)).toBe("team: still on the team — the session bus did not answer.");
	});
});

describe("what holds a session on the team", () => {
	/** A card this session holds in `plan`, on the mounted board. */
	async function held(board: Mounted["board"], ctx: Mounted["ctx"]): Promise<string> {
		const store = await board.runtime.store(board.cwd);
		const card = await store.create({ title: "Billing webhook", paths: ["src/billing"] }, { label: "s-lead" }, NOW);
		await advance(store, card.id, "plan", { owner: actorOf(await board.runtime.who(ctx, board.cwd)) }, NOW);
		return card.id;
	}

	/**
	 * A card this session holds while it also holds the seat.
	 *
	 * `claim` is what a seat refuses, so the seed writes the holder directly, naming this session's id and
	 * nothing else: the state this case is about is a session that came to the office already holding work.
	 */
	async function handed(board: Mounted["board"], ctx: Mounted["ctx"]): Promise<string> {
		const store = await board.runtime.store(board.cwd);
		const card = await store.create({ title: "Billing webhook", paths: ["src/billing"] }, { label: "s-lead" }, NOW);
		const me = actorOf(await board.runtime.who(ctx, board.cwd));
		await advance(store, card.id, "plan", { owner: { id: me.id, label: me.label } }, NOW);
		return card.id;
	}

	test("refuses while a card is yours, names it, and never asks the bus", async () => {
		const { asked, leave } = leaving({
			ok: true,
			removed: true,
			record: registeredRecord("billing-lead"),
			released: [],
		});
		const { command, ctx, notifications, board } = mount({ leave });
		const id = await held(board, ctx);

		await command.handler("leave", ctx);

		expect(asked).toEqual([]);
		expect(notifications.at(-1)).toBe(
			`team: still on the team — #${id} plan is yours.\n  card release ${id} — with no record, only the lead can take it back.`,
		);
	});

	test("refuses for the seat, because a session that left the team would still hold it", async () => {
		const { asked, leave } = leaving({
			ok: true,
			removed: true,
			record: registeredRecord("billing-lead"),
			released: [],
		});
		const mounted = mount({ leave });
		await seatOn(mounted);
		const { command, ctx, notifications } = mounted;

		await command.handler("leave", ctx);

		expect(asked).toEqual([]);
		expect(notifications.at(-1)).toBe(
			"team: still on the team — this session holds the board's seat.\n  /lead drop — gives the seat back, and the page is not touched.",
		);
	});

	test("names both when the seat and a card hold it, each with its own door", async () => {
		const { leave } = leaving({ ok: true, removed: true, record: registeredRecord("billing-lead"), released: [] });
		const mounted = mount({ leave });
		const { command, ctx, notifications, board } = mounted;
		const id = await handed(board, ctx);
		// Both at once is a state no door builds any more (#1133): the seat refuses a card and a take
		// refuses a session working one. Seeded by hand, because a leave in that state still has an answer.
		await seatOn(mounted);

		await command.handler("leave", ctx);

		const line = notifications.at(-1) ?? "";
		expect(line.split("\n")).toHaveLength(3);
		expect(line).toContain("this session holds the board's seat and");
		expect(line).toContain(`#${id} plan is yours.`);
		expect(line).toContain("/lead drop —");
		expect(line).toContain(`card release ${id}`);
	});
});
