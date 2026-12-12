/**
 * `/board` — what each word does: the bare read, then the page's pair.
 *
 * The command is a parser over the surface, so a fake page records what it was asked for and the
 * context records what the user is told. The words themselves — the table, the flags, the refusals
 * and the completion — are `words.test.ts`'s, because this suite crossed its bar holding both.
 *
 * Two cuts this suite holds. The page is a **view**: opening it joins no team, seats nobody and
 * stands nothing down, so every case here that used to read a seat's calls now reads an empty list —
 * the seat's own door is `lead-command.test.ts`'s. And the bare word is the **read**: it opens a store
 * and starts no page, so its cases take `boardHarness` rather than the fake session, which refuses to
 * open one.
 */

import { describe, expect, test } from "bun:test";
import { boardHarness, boardTool } from "../../../../test/helpers/board.ts";
import { fakeBoardPage, fakeBoardSession, runBoard as run } from "../../../../test/helpers/board-command.ts";
import type { BoardStore } from "./card/door.ts";
import type { BoardPage, StaleDrop } from "./page.ts";

/** The moment these cases write at, so an age in a row is a number rather than a race. */
const NOW = 1_000;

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
		const { notifications } = await run("open", { page: fakeBoardPage().page, session });
		// The line says only what the page is and how to reach it: no seat, because the seat is `/lead`'s
		// (#1065), and no team clause because this board has no bus — a solo board is a work list first, and
		// a door the build does not have is not advice. The case below is the bus one.
		expect(notifications.at(-1)).toBe("board: serving my-pi-agent on :4812 · open http://127.0.0.1:4812/?token=abc");
	});

	test("names the door a session on no team is sent to", async () => {
		// The half #1053 is for: a page that opens joins nobody, so the line says where the team's own
		// door is — the pair `NOT_ON_TEAM` refuses a claim with, so a reader meets one wording twice.
		const { notifications } = await run("open", { bus: true });
		expect(notifications.at(-1)).toBe(
			"board: serving my-pi-agent on :4812 · open http://127.0.0.1:4812/?token=abc · not on the team — the session bus has no record of this session; join with /team join <label>, or /lead take to hold the seat",
		);
	});

	test("says which team this session is on, by the team's word", async () => {
		const session = fakeBoardSession();
		session.recorded("agent-slead");
		const { notifications } = await run("open", { session, bus: true });
		expect(notifications.at(-1)).toContain(" · on the team as agent-slead, listening");
	});

	test("tells a viewer whose page it is", async () => {
		const { notifications } = await run("open", { page: attachedPage() });
		expect(notifications.at(-1)).toBe(
			"board: this repository is served on :4812 — viewing · open http://127.0.0.1:4812/?token=view",
		);
	});

	test("prints the address, so a page can be opened by hand", async () => {
		const started = await run("open");
		expect(started.notifications.at(-1)).toContain("open http://127.0.0.1:4812/?token=abc");
	});

	test("does not repeat a join the bus no longer holds, and names the door instead", async () => {
		// The standing is this process's memory; with no record behind it, naming a team would
		// tell the person a peer can reach a session the bus has forgotten — so the line sends
		// them to the door that would put a record back.
		const session = fakeBoardSession();
		session.team.record({ name: "agent-slead", listening: true });
		const { notifications } = await run("open", { session, bus: true });
		// The cause, not a generic sentence: the standing says `agent-slead` and the bus holds no row, so
		// the line says which of the four ways off the team this is (#1288).
		expect(notifications.at(-1)).toContain(
			"· not on the team — the session bus has no record of this session; join with /team join <label>, or /lead take to hold the seat",
		);
	});

	test("says why there is no team, on the same line", async () => {
		const session = fakeBoardSession();
		session.team.record({ error: "the session bus is not loaded" });
		const { notifications } = await run("open", { session, bus: true });
		expect(notifications.at(-1)).toContain("· no team (the session bus is not loaded)");
	});

	test("says what a watching session may not close, and whose page it is", async () => {
		// A page another session serves is that session's to close, and a seat is no licence to end it.
		const { notifications } = await run("close", { page: attachedPage() });
		expect(notifications.at(-1)).toBe("board: nothing to close here — this repository is served on :4812");
	});

	test("names a watched note that answers nobody, and drops it on close", async () => {
		const stale = stalePage();
		const closed = await run("close", { page: stale.page });
		expect(stale.calls).toEqual(["dropStale"]);
		expect(closed.notifications.at(-1)).toBe("board: dropped the page's note for :4812 — it answered nobody");
	});

	test("keeps the note of a page that came back before close", async () => {
		const stale = stalePage("live");
		const { notifications } = await run("close", { page: stale.page });
		expect(notifications.at(-1)).toBe("board: nothing to close here — a page is answering on :4812");
	});

	test("says the note is already gone instead of calling its page alive", async () => {
		// The owner's clean close took the note with it: there is nothing left to drop, and the page this
		// session watched is not one that came back — the status line had already proved it dead, so "is
		// answering" was the one sentence that could not be true.
		const stale = stalePage("gone");
		const { notifications } = await run("close", { page: stale.page });
		expect(stale.calls).toEqual(["dropStale"]);
		expect(notifications.at(-1)).toBe("board: nothing to close here — the page's note for :4812 is already gone");
	});

	test("closes a running page, and says when there was none", async () => {
		// One page, opened and then closed twice: the first close ends it, the second has nothing to end.
		const { page } = fakeBoardPage();
		await run("open", { page });
		const first = await run("close", { page });
		expect(first.notifications.at(-1)).toBe("board: the page is closed");
		const second = await run("close", { page });
		expect(second.notifications.at(-1)).toBe("board: no page is running here");
	});

	test("closes the page without standing the seat down", async () => {
		// The cut this surface makes: `close` is the page's word, and the seat is `/lead`'s business — so a
		// seated session that closes the page keeps its place in the round.
		const { page } = fakeBoardPage();
		await run("open", { page });
		const closed = await run("close", { page });
		expect(closed.notifications.at(-1)).toBe("board: the page is closed");
	});

	test("refuses a word after `open`, and names the page's own tabs", async () => {
		// `/board open team` is the shape `--team` used to be: the tab is drawn by the page, so no word
		// spells it, and the row says where the switch is rather than leaving a person guessing.
		const { calls, notifications } = await run("open team");
		expect(calls).toEqual([]);
		expect(notifications.at(-1)).toBe(
			"board: open takes no words — the page's own Board and Team tabs switch in the browser",
		);
	});
});

describe("/board prints the board", () => {
	/** The bare word on a real board: a read opens a store, so the session and the root are the harness's. */
	async function bare(seed: (store: BoardStore) => Promise<void> = async () => {}) {
		const harness = boardHarness({ now: NOW });
		await seed(await harness.runtime.store(harness.ctx.cwd));
		return await run("", { session: harness.runtime, cwd: harness.ctx.cwd });
	}

	test("prints the board as a lane-grouped screen, and starts no page", async () => {
		const { calls, notifications } = await bare(async (store) => {
			const mine = { id: "s-lead", label: "sam" };
			await store.create({ title: "Billing webhook accepts orders", paths: ["src/billing"] }, mine, NOW);
			await store.create({ title: "Round the rollup up", paths: [] }, mine, NOW);
		});
		// The page is untouched: binding a port costs a word (`open`), so the command's own name is a read.
		expect(calls).toEqual([]);
		// A heading per lane and one row per card, not the report's one line each: the bare word is the
		// surface a person scans, so the lane is said once by the heading instead of once per row.
		expect(notifications.at(-1)).toBe(
			["Backlog · 2", "  #1 unassigned · Billing webhook accepts orders", "  #2 unassigned · Round the rollup up"].join(
				"\n",
			),
		);
	});

	test("leaves the tool's read alone, because the model reads the report", async () => {
		const tools = boardTool({ now: NOW });
		const store = await tools.board.runtime.store(tools.board.cwd);
		await store.create({ title: "Billing webhook accepts orders", paths: [] }, { id: "s-lead", label: "sam" }, NOW);
		const read = await tools.call({ action: "list" });
		const text = read.content.map((part) => part.text).join("\n");
		// The screen is the command's, not the verb's: `board read` still names the lane on every card, so
		// a model deciding from this text loses nothing it had before.
		expect(text).toContain("#1 backlog · Billing webhook accepts orders · unassigned");
		expect(text).not.toContain("Backlog · 1");
	});

	test("prints the listing's own sentence on an empty board", async () => {
		// The bare word adds no prefix and no framing: the text is `formatBoard`'s, so a board with no
		// cards says what the tool says rather than an empty notice.
		const { notifications } = await bare();
		expect(notifications.at(-1)).toBe("The board is empty.");
	});

	test("prints the tool's own refusal, in the error tone, when the board cannot be read", async () => {
		// The text is the tool's, so a read that fails says what `board read` says — the tone is the one
		// thing a command adds, because a notice has no error flag to set.
		const harness = boardHarness({ now: NOW });
		const store = await harness.runtime.store(harness.ctx.cwd);
		const broken: BoardStore = {
			...store,
			scan: async () => {
				throw new Error("the cards are unreadable");
			},
		};
		const { notifications, notices } = await run("", {
			session: { ...harness.runtime, store: async () => broken },
			cwd: harness.ctx.cwd,
		});
		expect(notifications.at(-1)).toContain("the cards are unreadable");
		expect(notices.at(-1)?.kind).toBe("error");
	});
});
