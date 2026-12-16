/**
 * The doors the cards half hands the mail half: the name a join draws, and the facts that hold a leave.
 *
 * `roundDoors` is the wiring itself, so a case drives the functions the tool calls rather than the
 * rule behind them — `roster/name.test.ts` owns the take, `member/leave.ts` owns the blockers — and
 * what this suite pins is the argument between: an unnamed session has no name to keep, and a leave
 * asks the store for the seat and the held cards before anything is changed.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { boardHarness, takeSeatFor } from "../../../../test/helpers/board.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { roundDoors } from "./doors.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 50_000;

/** A board with a stated team and the doors over it, so every case drives the real wiring. */
function doorsAt() {
	const board = boardHarness({ now: NOW, track: temps.track, teammates: ["ada", "tom"] });
	return { board, doors: roundDoors({ session: board.runtime, defer: board.defer, pi: board.fake.pi }) };
}

/** One live roster row wearing a stated name. */
function row(id: string, name: string, startedAt: number): RosterSession {
	return { id, label: name, mode: "tui", startedAt, lastSeen: NOW, mail: 0, details: { team: { name } } };
}

describe("the name a join draws through the door", () => {
	test("an unnamed session draws a free stated name instead of keeping its id's tail", async () => {
		const { board, doors } = doorsAt();
		// `actorOf(who).label` would hand the door the id's tail; the take would keep that tail as a name.
		const session = { ...board.runtime, who: async () => ({ id: "01a27c64-6ae8-76a0-8eb0-465a7f1b3e7c" }) };
		const wired = roundDoors({ session, defer: board.defer, pi: board.fake.pi });
		expect(await wired.name(board.ctx)).toEqual({ kind: "take", name: "ada" });
		// The untouched board's own who answers without a name too: same draw.
		expect(await doors.name(board.ctx)).toEqual({ kind: "take", name: "ada" });
	});

	test("keeps a stated name the session already wears", async () => {
		const { board } = doorsAt();
		const session = { ...board.runtime, who: async () => ({ id: "s-lead", name: "tom" }) };
		const wired = roundDoors({ session, defer: board.defer, pi: board.fake.pi });
		expect(await wired.name(board.ctx)).toEqual({ kind: "kept", name: "tom" });
	});

	test("an unstated worn label is not kept — the model's door draws a stated name", async () => {
		const { board } = doorsAt();
		const session = { ...board.runtime, who: async () => ({ id: "s-lead", name: "old" }) };
		const wired = roundDoors({ session, defer: board.defer, pi: board.fake.pi });
		expect(await wired.name(board.ctx)).toEqual({ kind: "take", name: "ada" });
	});

	test("recognises its own row, so renaming to the name it wears is not a rival's", async () => {
		const { board } = doorsAt();
		const session = {
			...board.runtime,
			who: async () => ({ id: "s-lead", name: "tom" }),
			ownRoster: async () => [row("s-lead", "tom", 10)],
		};
		const wired = roundDoors({ session, defer: board.defer, pi: board.fake.pi });
		expect(await wired.name(board.ctx, "tom")).toEqual({ kind: "take", name: "tom" });
	});

	test("re-takes when an older live row claims the name it wears", async () => {
		const { board } = doorsAt();
		const session = {
			...board.runtime,
			who: async () => ({ id: "s-lead", name: "tom" }),
			ownRoster: async () => [row("s-lead", "tom", 20), row("s-older", "tom", 10)],
		};
		const wired = roundDoors({ session, defer: board.defer, pi: board.fake.pi });
		expect(await wired.name(board.ctx)).toEqual({ kind: "take", name: "ada" });
	});
});

describe("what still holds the session on the round", () => {
	test("answers undefined when the session holds neither a card nor the seat", async () => {
		const { board, doors } = doorsAt();
		expect(await doors.blockers(board.ctx)).toBeUndefined();
	});

	test("refuses in the leave command's words while a card in the hand is open", async () => {
		const { board, doors } = doorsAt();
		const store = await board.runtime.store(board.cwd);
		const mine = { id: "s-lead", label: "sam" };
		await store.create({ title: "Held", paths: [] }, mine, NOW);
		await store.mutate("1", { kind: "claim" }, mine, NOW);
		expect(await doors.blockers(board.ctx)).toBe(
			"team: still on the team — #1 plan is yours.\n  card release 1 — with no record, only the lead can take it back.",
		);
	});

	test("refuses in the leave command's words while the session holds the seat", async () => {
		const { board, doors } = doorsAt();
		await takeSeatFor(board);
		expect(await doors.blockers(board.ctx)).toBe(
			"team: still on the team — this session holds the board's seat.\n  /lead drop — gives the seat back, and the page is not touched.",
		);
	});
});
