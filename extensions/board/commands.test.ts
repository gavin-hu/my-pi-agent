/**
 * `/board` — what each word does to the page.
 *
 * The command is a parser over the lifecycle, so a fake page records what it was asked for and the
 * context records what the user is told. The words themselves — the table, the flags, the refusals
 * and the completion — are `words.test.ts`'s, because this suite crossed its bar holding both.
 *
 * What this suite now also holds is the cut this card made: the page is a **view**. Opening it joins no
 * team, seats nobody and stands nothing down, so every case here that used to read a seat's calls now
 * reads an empty list — the seat's own door is `lead-command.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { fakeBoardPage, fakeBoardSession, runBoard as run } from "../../test/helpers/board-command.ts";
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
	test("opens the page on the Board tab, and is a view", async () => {
		const session = fakeBoardSession();
		const { notifications } = await run("", { page: fakeBoardPage().page, session });
		// The line says only what the page is and how to reach it: no seat, because the seat is `/lead`'s
		// (#1065), and no team clause because this board has no bus — a solo board is a work list first, and
		// a door the build does not have is not advice. The case below is the bus one.
		expect(notifications.at(-1)).toBe(
			"board: team-lead serving my-pi-agent on :4812 · open http://127.0.0.1:4812/?token=abc",
		);
	});

	test("names the door a session on no team is sent to", async () => {
		// The half #1053 is for: a page that opens joins nobody, so the line says where the team's own
		// door is — the pair `NOT_ON_TEAM` refuses a claim with, so a reader meets one wording twice.
		const { notifications } = await run("", { bus: true });
		expect(notifications.at(-1)).toBe(
			"board: team-lead serving my-pi-agent on :4812 · open http://127.0.0.1:4812/?token=abc · not on the team — join with `/team join <label>`, or `/lead` to hold the seat",
		);
	});

	test("says which team this session is on, by the team's word", async () => {
		const session = fakeBoardSession();
		session.recorded("team-agent-slead");
		const { notifications } = await run("", { session, bus: true });
		expect(notifications.at(-1)).toContain(" · on the team as team-agent-slead, listening");
	});

	test("opens it on the Team tab", async () => {
		const { calls } = await run("team");
		expect(calls).toEqual(["start team"]);
	});

	test("tells a viewer whose page it is", async () => {
		const { notifications } = await run("", { page: attachedPage() });
		expect(notifications.at(-1)).toBe(
			"board: team-lead is serving this repository on :4812 — viewing · open http://127.0.0.1:4812/?token=view",
		);
	});

	test("prints the address, so a page can be opened by hand", async () => {
		const started = await run("");
		expect(started.notifications.at(-1)).toContain("open http://127.0.0.1:4812/?token=abc");
	});

	test("prints one line for status", async () => {
		const { calls, notifications } = await run("status");
		expect(calls).toEqual(["status"]);
		expect(notifications.at(-1)).toContain("board: not running");
	});

	test("status reads the record a join left, and the page does not need to be open", async () => {
		// The record a real join writes is what a peer resolves; the page is not required for it.
		const session = fakeBoardSession();
		session.recorded("team-agent-slead");
		const { notifications } = await run("status", { session, bus: true });
		expect(notifications.at(-1)).toBe(
			"board: not running — /board opens it · on the team as team-agent-slead, listening",
		);
	});

	test("does not repeat a join the bus no longer holds, and names the door instead", async () => {
		// The standing is this process's memory; with no record behind it, naming a team would
		// tell the person a peer can reach a session the bus has forgotten — so the line sends
		// them to the door that would put a record back.
		const session = fakeBoardSession();
		session.team.record({ ok: true, label: "team-agent-slead", watching: { armed: true, wake: false } });
		const { notifications } = await run("status", { session, bus: true });
		expect(notifications.at(-1)).toBe(
			"board: not running — /board opens it · not on the team — join with `/team join <label>`, or `/lead` to hold the seat",
		);
	});

	test("says why there is no team, on the same line", async () => {
		const session = fakeBoardSession();
		session.team.record({ ok: false, error: "the session bus is not loaded" });
		const { notifications } = await run("status", { session, bus: true });
		expect(notifications.at(-1)).toContain("· no team (the session bus is not loaded)");
	});

	test("says what a watching session may not stop, and whose page it is", async () => {
		const { notifications } = await run("stop", { page: attachedPage() });
		expect(notifications.at(-1)).toBe("board: nothing to stop here — team-lead serves this repository on :4812");
		const status = await run("status", { page: attachedPage() });
		expect(status.notifications.at(-1)).toBe("board: watching team-lead on :4812 — nothing to stop here");
	});

	test("names a watched note that answers nobody, and drops it on stop", async () => {
		const stale = stalePage();
		const status = await run("status", { page: stale.page });
		expect(status.notifications.at(-1)).toBe(
			"board: watching team-lead on :4812 — that note answers nobody; /board stop drops it",
		);

		const stopped = await run("stop", { page: stale.page });
		expect(stale.calls).toEqual(["dropStale"]);
		expect(stopped.notifications.at(-1)).toBe("board: dropped team-lead's note for :4812 — it answered nobody");
	});

	test("keeps the note of a page that came back before stop", async () => {
		const stale = stalePage("live");
		const { notifications } = await run("stop", { page: stale.page });
		expect(notifications.at(-1)).toBe("board: nothing to stop here — team-lead is answering on :4812");
	});

	test("says the note is already gone instead of calling its page alive", async () => {
		// The owner's clean close took the note with it: there is nothing left to drop, and the page this
		// session watched is not one that came back — the status line had already proved it dead, so "is
		// answering" was the one sentence that could not be true.
		const stale = stalePage("gone");
		const { notifications } = await run("stop", { page: stale.page });
		expect(stale.calls).toEqual(["dropStale"]);
		expect(notifications.at(-1)).toBe("board: nothing to stop here — team-lead's note for :4812 is already gone");
	});

	test("stops a running page, and says when there was none", async () => {
		// One page, opened and then stopped twice: the first stop closes it, the second has nothing to close.
		const { page } = fakeBoardPage();
		await run("", { page });
		const first = await run("stop", { page });
		expect(first.notifications.at(-1)).toBe("board: stopped");
		const second = await run("stop", { page });
		expect(second.notifications.at(-1)).toBe("board: not running");
	});

	test("closes the page without standing the seat down", async () => {
		// The cut this card makes: `/board stop` is the page's word, and the seat is `/lead`'s business —
		// so a seated session that closes the page keeps its place in the round.
		const { page } = fakeBoardPage();
		await run("", { page });
		const stopped = await run("stop", { page });
		expect(stopped.notifications.at(-1)).toBe("board: stopped");
	});
});
