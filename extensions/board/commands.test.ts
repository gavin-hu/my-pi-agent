/**
 * `/board` — what each word does to the page.
 *
 * The command is a parser over the lifecycle, so a fake page records what it was asked for and the
 * context records what the user is told. The words themselves — the table, the flags, the refusals
 * and the completion — are `words.test.ts`'s, because this suite crossed its bar holding both.
 */

import { describe, expect, test } from "bun:test";
import { fakeCtx } from "../../test/helpers/context.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import {
	fakeBoardPage,
	fakeBoardSession,
	fakeBoardTeam,
	fakeLeadDoor,
	runBoard as run,
} from "../../test/helpers/board-command.ts";
import { BOARD_COMMAND, registerCommands } from "./commands.ts";
import type { BoardPage, StaleDrop } from "./page.ts";

/** A page this session watches rather than serves. */
function attachedPage(): BoardPage {
	return {
		start: async () => ({
			kind: "attached",
			seat: "team-lead",
			port: 4812,
			url: "http://127.0.0.1:4812/?token=view",
			repo: "my-pi-agent",
			where: "~/.pi/agent/board/k",
		}),
		stop: async () => false,
		status: async () => ({ running: false, attached: true, seat: "team-lead", port: 4812 }),
		dropStale: async () => "gone",
		closeAll: async () => {},
	};
}

/** A page this session watched, whose note now answers nobody. */
function stalePage(dropped: StaleDrop = "dropped"): { page: BoardPage; calls: string[] } {
	const calls: string[] = [];
	return {
		calls,
		page: {
			start: async () => ({ kind: "failed", reason: "not started" }),
			stop: async () => false,
			status: async () => ({
				running: false,
				attached: true,
				stale: true,
				seat: "team-lead",
				port: 4812,
				url: "http://127.0.0.1:4812/?token=dead",
			}),
			dropStale: async () => {
				calls.push("dropStale");
				return dropped;
			},
			closeAll: async () => {},
		},
	};
}

describe("/board", () => {
	test("opens the page on the Board tab, and joins the team as the seat", async () => {
		const { team, inputs } = fakeBoardTeam();
		const { notifications } = await run("", { page: fakeBoardPage().page, team });
		// Opening the page is the lead's one action, and the join asks for the watch: the seat's name
		// is the board's role, and no request carries it (card #1059).
		expect(inputs).toEqual([{ wake: true }]);
		expect(notifications.at(-1)).toBe(
			"board: team-lead serving my-pi-agent on :4812 · open http://127.0.0.1:4812/?token=abc · on the team as team-agent-slead, listening",
		);
	});

	test("opening the page again asks the bus once, now that it holds the seat", async () => {
		const session = fakeBoardSession();
		const { team, inputs } = fakeBoardTeam();
		await run("", { session, team });
		// What the first join wrote on the bus: from here the record, not the page, is the fact.
		session.recorded("team-lead");
		await run("", { session, team });
		expect(inputs).toEqual([{ wake: true }]);
	});

	test("repeats a disarmed join, so opening the page cannot turn mail back on", async () => {
		const session = fakeBoardSession();
		session.team.record({ ok: true, label: "team-lead", watching: { armed: false, wake: false } });
		const { team, inputs } = fakeBoardTeam(() => ({
			ok: true,
			label: "team-lead",
			watching: { armed: false, wake: false },
		}));
		const { notifications } = await run("", { session, team });
		expect(inputs).toEqual([{ listen: false }]);
		// And the line says what the bus holds, rather than claiming a watch nobody has.
		expect(notifications.at(-1)).toContain("on the team as team-lead, not listening");
	});

	test("a viewer joins under its own address, because the seat is somebody else's", async () => {
		const { team, inputs } = fakeBoardTeam(() => ({
			ok: true,
			label: "team-agent-slead",
			watching: { armed: true, wake: false },
		}));
		const { notifications, session } = await run("", { page: attachedPage(), team });
		// A page somebody else serves is nobody's seat here: the session keeps its own name.
		expect(inputs).toEqual([{ wake: true }]);
		expect(session.serving()).toBeUndefined();
		expect(notifications.at(-1)).toBe(
			"board: team-lead is serving this repository on :4812 — viewing · open http://127.0.0.1:4812/?token=view · on the team as team-agent-slead, listening",
		);
	});

	test("serves the page anyway when there is no team, and says so", async () => {
		const { team } = fakeBoardTeam(() => ({ ok: false, error: "the session bus is not loaded" }));
		const { notifications } = await run("", { page: fakeBoardPage().page, team });
		expect(notifications.at(-1)).toContain("board: team-lead serving");
		expect(notifications.at(-1)).toContain("no team (the session bus is not loaded)");
	});

	test("status names the team the last open left on the bus", async () => {
		const { team } = fakeBoardTeam();
		const fake = createFakePi();
		const { page: target } = fakeBoardPage();
		const session = fakeBoardSession();
		registerCommands(fake.pi, session, target, { team });
		const command = fake.commands.get(BOARD_COMMAND);
		if (!command) throw new Error("the board command was not registered");
		const { ctx, notifications } = fakeCtx({ sessionId: "s-lead" });
		await command.handler("", ctx);
		// The record the open's join writes; from here the bus, not the standing, is the word.
		session.recorded("team-lead");
		await command.handler("status", ctx);
		expect(notifications.at(-1)).toContain("on the team as team-lead, listening");
	});

	test("status reads the record a claim's join left, and the page does not need to be open", async () => {
		// The record a real join writes is what a peer resolves; the page is not required for it.
		const session = fakeBoardSession();
		session.recorded("team-agent-slead");
		const { notifications } = await run("status", { session });
		expect(notifications.at(-1)).toBe(
			"board: not running — /board opens it · on the team as team-agent-slead, listening",
		);
	});

	test("does not repeat a join the bus no longer holds", async () => {
		// The standing is this process's memory; with no record behind it, naming a team would
		// tell the person a peer can reach a session the bus has forgotten.
		const session = fakeBoardSession();
		session.team.record({ ok: true, label: "team-agent-slead", watching: { armed: true, wake: false } });
		const { notifications } = await run("status", { session });
		expect(notifications.at(-1)).toBe("board: not running — /board opens it");
	});

	test("says why there is no team, on the same line", async () => {
		const session = fakeBoardSession();
		session.team.record({ ok: false, error: "the session bus is not loaded" });
		const { notifications } = await run("status", { session });
		expect(notifications.at(-1)).toContain("· no team (the session bus is not loaded)");
	});

	test("stands the seat down when the page stops", async () => {
		const session = fakeBoardSession();
		const started = await run("", { session });
		expect(started.session.serving()).toBe("team-lead");
		const stopped = await run("exit", { session });
		expect(stopped.session.serving()).toBeUndefined();
	});

	test("opens it on the Team tab", async () => {
		const { calls } = await run("team");
		expect(calls).toEqual(["start team"]);
	});

	test("prints one line for status", async () => {
		const { calls, notifications } = await run("status");
		expect(calls).toEqual(["status"]);
		expect(notifications.at(-1)).toContain("board: not running");
	});

	test("says what a watching session may not stop, and whose page it is", async () => {
		const { notifications } = await run("exit", { page: attachedPage() });
		expect(notifications.at(-1)).toBe("board: nothing to stop here — team-lead serves this repository on :4812");
		const status = await run("status", { page: attachedPage() });
		expect(status.notifications.at(-1)).toBe("board: watching team-lead on :4812 — nothing to stop here");
	});

	test("tells a viewer whose page it is, and that it is on the team", async () => {
		const { notifications } = await run("", { page: attachedPage(), team: fakeBoardTeam().team });
		expect(notifications.at(-1)).toContain(
			"board: team-lead is serving this repository on :4812 — viewing · open http://127.0.0.1:4812/?token=view · on the team",
		);
	});

	test("names a watched note that answers nobody, and drops it on exit", async () => {
		const stale = stalePage();
		const status = await run("status", { page: stale.page });
		expect(status.notifications.at(-1)).toBe(
			"board: watching team-lead on :4812 — that note answers nobody; /board exit drops it",
		);

		const stopped = await run("exit", { page: stale.page });
		expect(stale.calls).toEqual(["dropStale"]);
		expect(stopped.notifications.at(-1)).toBe("board: dropped team-lead's note for :4812 — it answered nobody");
	});

	test("keeps the note of a page that came back before exit", async () => {
		const stale = stalePage("live");
		const { notifications } = await run("exit", { page: stale.page });
		expect(notifications.at(-1)).toBe("board: nothing to stop here — team-lead is answering on :4812");
	});

	test("says the note is already gone instead of calling its page alive", async () => {
		// The owner's clean exit took the note with it: there is nothing left to drop, and the
		// page this session watched is not one that came back — the status line had already
		// proved it dead, so "is answering" was the one sentence that could not be true.
		const stale = stalePage("gone");
		const { notifications } = await run("exit", { page: stale.page });
		expect(stale.calls).toEqual(["dropStale"]);
		expect(notifications.at(-1)).toBe("board: nothing to stop here — team-lead's note for :4812 is already gone");
	});

	test("prints the address, so a page can be opened by hand", async () => {
		const started = await run("");
		expect(started.notifications.at(-1)).toContain("open http://127.0.0.1:4812/?token=abc");
	});

	test("stops a running page, and says when there was none", async () => {
		const first = await run("exit");
		expect(first.calls).toEqual(["status", "stop"]);
		expect(first.notifications.at(-1)).toBe("board: not running");
	});

	test("ends the seat with the page, and says so on the line", async () => {
		const lead = fakeLeadDoor(true);
		const { page } = fakeBoardPage();
		await run("", { page, lead });
		const stopped = await run("exit", { page, lead });
		expect(lead.calls).toEqual(["enter", "exit"]);
		expect(stopped.notifications.at(-1)).toBe("board: stopped · lead mode off");
	});

	test("ends a seat whose page was already closed", async () => {
		// The seat a branch re-arms on resume has no page behind it: `stop` is the hatch that
		// used to be `exit`'s, and the line must not claim it closed a page.
		const lead = fakeLeadDoor(true);
		const stopped = await run("exit", { lead });
		expect(lead.calls).toEqual(["exit"]);
		expect(stopped.notifications.at(-1)).toBe("board: not running · lead mode off");
	});

	test("stops the page without claiming a seat that was not on", async () => {
		const lead = fakeLeadDoor(false);
		const { page } = fakeBoardPage();
		await run("", { page, lead });
		const stopped = await run("exit", { page, lead });
		expect(stopped.notifications.at(-1)).toBe("board: stopped");
	});

	test("ends the seat even when the page is another session's", async () => {
		// Leaving the seat was `exit`'s other job, and `stop` is now the only word that does it: a
		// watching session that kept the seat would have no way out of it.
		const lead = fakeLeadDoor(true);
		const { notifications } = await run("exit", { page: attachedPage(), lead });
		expect(lead.calls).toEqual(["exit"]);
		expect(notifications.at(-1)).toBe(
			"board: nothing to stop here — team-lead serves this repository on :4812 · lead mode off",
		);
	});

	test("ends the seat when it drops a note nobody answers", async () => {
		const lead = fakeLeadDoor(true);
		const stale = stalePage();
		const { notifications } = await run("exit", { page: stale.page, lead });
		expect(lead.calls).toEqual(["exit"]);
		expect(notifications.at(-1)).toBe("board: dropped team-lead's note for :4812 — it answered nobody · lead mode off");
	});
});
