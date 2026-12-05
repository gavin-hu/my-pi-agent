/**
 * The board's two keys: `x` ends the row, and `Enter` is the row's own door.
 *
 * The table is the subject — what a row offers, what it asks before destroying, what it says when it
 * will not touch a row at all — and the screen is exercised for the one thing a table cannot prove:
 * that a press reaches it, asks in the footer, and shows the line the verb answered.
 *
 * Both verbs are the board's and not `session` actions, because one destroys evidence and the other
 * speaks as a person: only a screen can ask. The lines here are the ones a person reads, so they are
 * asserted whole.
 */

import { describe, expect, test } from "bun:test";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import {
	busBoard,
	busClaim,
	busMessage,
	busSession,
	busStatus,
	verbContext as context,
	verbOf as verb,
} from "../../../test/helpers/fixtures/session-bus.ts";
import { sessionRows } from "../rows.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import { SessionListComponent } from "./session-list.ts";
import type { VerbPress } from "../../../lib/surface/tui/verbs.ts";
import { answerRow, type BoardRow, discardLine, sessionDoor } from "./verbs.ts";

function messageRow(): BoardRow {
	const message = busMessage();
	return { kind: "message", message, held: true };
}

/** The same message in an inbox no record holds: the Unheld section's row. */
function orphanRow(): BoardRow {
	const message = busMessage();
	return { kind: "message", message, held: false };
}

/** An ask this inbox holds, which is the one row `Enter` answers. */
function askRow(): BoardRow {
	const message = busMessage({ kind: "ask", key: "a4f42df", about: "#1198" });
	return { kind: "message", message, held: true };
}

/** A section heading: drawn to be read, and never a row a key acts on. */
function headingRow(): BoardRow {
	return { kind: "heading", label: "Mail" };
}

/** This session's own claim, and a peer's, read off one board. */
function claims(): { own: BoardRow; peer: BoardRow } {
	const [own] = busStatus([], [busClaim({ owner: "abcdef123456", ownerLabel: "frontend", path: "src/api" })])
		.claims as SessionStatus["claims"];
	const [peer] = busStatus([], [busClaim({ owner: "fedcba654321", ownerLabel: "backend", path: "src/api" })])
		.claims as SessionStatus["claims"];
	if (!own || !peer) throw new Error("the fixtures lost a claim");
	return { own: { kind: "claim", claim: own }, peer: { kind: "claim", claim: peer } };
}

/** A session row, this session's and a peer's. */
function sessionRow(self: boolean): BoardRow {
	const row = sessionRows(busBoard()).find((candidate) => candidate.self === self);
	if (!row) throw new Error("the fixture lost a row");
	return { kind: "session", row };
}

/** A peer's row whose process is gone: the one session row `x` removes. */
function goneRow(): BoardRow {
	const row = sessionRows({
		...busBoard(),
		sessions: busBoard().sessions.map((session) =>
			session.id === "fedcba654321" ? { ...session, state: "gone" as const } : session,
		),
	}).find((candidate) => candidate.session.id === "fedcba654321");
	if (!row) throw new Error("the fixture lost the peer");
	return { kind: "session", row };
}

/** The line a press answers, run rather than shown so a case can read it. */
async function answer(pressed: VerbPress): Promise<string> {
	if (pressed.kind !== "run" && pressed.kind !== "ask") throw new Error(`not a run: ${pressed.kind}`);
	return await pressed.run();
}

describe("the board's verb table", () => {
	test("x is offered as the word for the row under the cursor, and never for a row it refuses", () => {
		const ctx = context();
		expect(verb("x").hint(messageRow(), ctx)).toBe("discard");
		expect(verb("x").hint(claims().own, ctx)).toBe("release");
		// A peer's claim and a session row are refused, so the footer does not advertise them; the
		// press still answers, which is what the two cases below pin.
		expect(verb("x").hint(claims().peer, ctx)).toBeUndefined();
		expect(verb("x").hint(sessionRow(true), ctx)).toBeUndefined();
		// A dead record is nobody's, so it is the one session row the key offers to remove.
		expect(verb("x").hint(goneRow(), ctx)).toBe("remove");
		// A heading is not a row: no key is offered for a word drawn to be read.
		expect(verb("x").hint(headingRow(), ctx)).toBeUndefined();
		expect(verb("x").hint(undefined, ctx)).toBeUndefined();
	});

	test("asks about one message by its sender, and says which inbox it is clearing", () => {
		const mine = verb("x").press(messageRow(), context());
		expect(mine.kind === "ask" ? mine.prompt : "").toBe("Discard the message from backend? y/N");
		const orphan = verb("x").press(orphanRow(), context());
		expect(orphan.kind === "ask" ? orphan.prompt : "").toBe(
			"Discard it? No record holds it, and nothing can read it again. y/N",
		);
	});

	test("discarding answers with the sender, and says why a copy stayed", async () => {
		expect(discardLine({ discarded: ["1-a"], kept: [] }, busMessage())).toBe("Discarded the message from backend.");
		expect(discardLine({ discarded: [], kept: [{ id: "1-a", reason: "held", holder: "backend" }] }, busMessage())).toBe(
			"Not discarded: backend still has it — read it with `session read` there.",
		);
		expect(discardLine({ discarded: [], kept: [{ id: "1-a", reason: "missing" }] }, busMessage())).toBe(
			"Not discarded: that message is not waiting on this bus any more.",
		);
	});

	test("releases only this session's claim, and names the holder of one it will not touch", async () => {
		const own = verb("x").press(claims().own, context({ release: async () => true }));
		expect(own.kind === "ask" ? own.prompt : "").toBe("Release src/api? y/N");
		expect(await answer(own)).toBe("Released src/api.");
		const gone = verb("x").press(claims().own, context({ release: async () => false }));
		expect(await answer(gone)).toBe("src/api is no longer yours.");
		const peer = verb("x").press(claims().peer, context());
		expect(peer).toEqual({ kind: "say", text: "src/api is backend's claim; not released." });
	});

	test("a session row points at the door that ends one, and says the row is not x's", () => {
		const own = verb("x").press(sessionRow(true), context());
		expect(own).toEqual({ kind: "say", text: "That is you: `/team leave` takes this session off the bus." });
		const peer = verb("x").press(sessionRow(false), context());
		expect(peer).toEqual({ kind: "say", text: "A peer's row is its own: it leaves when its process does." });
		expect(sessionDoor(sessionRows(busBoard())[0] as never)).toContain("/team leave");
	});

	test("x on a gone row asks to remove the record, and names the mail that stays", async () => {
		const removed: string[] = [];
		const pressed = verb("x").press(
			goneRow(),
			context({
				removeRecord: async (id) => {
					removed.push(id);
					return "Removed backend's record; its mail is unaccounted now.";
				},
			}),
		);
		expect(pressed.kind === "ask" ? pressed.prompt : "").toBe(
			"Remove backend's record? Its 3 unread messages stay, as unaccounted. y/N",
		);
		// A record with one message reads as one, and one with none says so rather than counting zero.
		const one = goneRow();
		if (one.kind !== "session") throw new Error("not a session row");
		one.row.session.unread = 1;
		const single = verb("x").press(one, context());
		expect(single.kind === "ask" ? single.prompt : "").toBe(
			"Remove backend's record? Its 1 unread message stays, as unaccounted. y/N",
		);
		const empty = goneRow();
		if (empty.kind !== "session") throw new Error("not a session row");
		empty.row.session.unread = 0;
		const none = verb("x").press(empty, context());
		expect(none.kind === "ask" ? none.prompt : "").toBe("Remove backend's record? It holds no unread mail. y/N");
		expect(await answer(pressed)).toBe("Removed backend's record; its mail is unaccounted now.");
		expect(removed).toEqual(["fedcba654321"]);
	});

	test("Enter is offered on the one row it answers, and nowhere a send would refuse it", () => {
		const ctx = context();
		expect(verb("Enter").hint(askRow(), ctx)).toBe("reply");
		// A notice is not answerable, an ask no record holds cannot carry a `replyTo` from here, and
		// a claim, a session row, or a heading has nothing to answer at all.
		expect(verb("Enter").hint(messageRow(), ctx)).toBeUndefined();
		expect(verb("Enter").hint(orphanRow(), ctx)).toBeUndefined();
		expect(verb("Enter").hint(claims().own, ctx)).toBeUndefined();
		expect(verb("Enter").hint(sessionRow(false), ctx)).toBeUndefined();
		expect(verb("Enter").hint(headingRow(), ctx)).toBeUndefined();
		expect(verb("Enter").hint(undefined, ctx)).toBeUndefined();
		expect(answerRow(askRow())).toBeDefined();
		expect(answerRow(messageRow())).toBeUndefined();
	});

	test("every other row is left to its pane, and the base opens one", () => {
		// `none` is the verb's way of saying "not mine", which is what lets one key be both the door and
		// the answer without the screen spelling a second table.
		for (const row of [messageRow(), orphanRow(), claims().own, sessionRow(false), headingRow()]) {
			expect(verb("Enter").press(row, context())).toEqual({ kind: "none" });
		}
		expect(verb("Enter").press(undefined, context())).toEqual({ kind: "none" });
	});

	test("Enter asks in a line, and hands the body to the door with the ask it answers", async () => {
		const sent: Array<[string, string]> = [];
		const pressed = verb("Enter").press(
			askRow(),
			context({
				reply: async (message, text) => {
					sent.push([message.id, text]);
					return `Replied to ${message.fromLabel}.`;
				},
			}),
		);
		expect(pressed.kind === "compose" ? pressed.prompt : "").toBe("reply to backend:");
		if (pressed.kind !== "compose") throw new Error("not a compose");
		expect(await pressed.run("on it")).toBe("Replied to backend.");
		expect(sent).toEqual([["1-a", "on it"]]);
	});
});

describe("a press on the board", () => {
	interface Recorded {
		renders: number;
		discards: string[][];
		replies: Array<[string, string]>;
		removed: string[];
	}

	function events(): Recorded {
		return { renders: 0, discards: [], replies: [], removed: [] };
	}

	function board(overrides: Partial<SessionStatus> = {}, messages: BusMessage[] = []): BoardSnapshot {
		return { status: { ...busBoard(), ...overrides }, messages };
	}

	function screen(initial: BoardSnapshot, recorded: Recorded): SessionListComponent {
		return new SessionListComponent({
			board: initial,
			theme: fakeTheme,
			callbacks: {
				toggleWatch: async () => "Listening.",
				releaseClaim: async () => true,
				discard: async (ids) => {
					recorded.discards.push([...ids]);
					return { discarded: [...ids], kept: [] };
				},
				reply: async (message, text) => {
					recorded.replies.push([message.id, text]);
					return `Replied to ${message.fromLabel}.`;
				},
				removeRecord: async (id) => {
					recorded.removed.push(id);
					return `Removed ${id}'s record.`;
				},
			},
			onClose: () => {},
			requestRender: () => {
				recorded.renders += 1;
			},
			now: () => 11_000,
		});
	}

	test("x on a message asks first, then discards it and shows the line", async () => {
		const recorded = events();
		const view = screen(board({}, [busMessage()]), recorded);
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Discard the message from backend? y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.discards).toEqual([["1-a"]]);
		expect(view.render(80).join("\n")).toContain("Discarded the message from backend.");
	});

	test("Enter opens the footer's field on an ask, and sends what was typed", async () => {
		const recorded = events();
		const ask = busMessage({ kind: "ask" });
		const view = screen(board({}, [ask]), recorded);
		view.handleInput("\r");
		expect(view.render(80).join("\n")).toContain("reply to backend:");
		// The list never sees a key while the field is up: `x` here is a letter, not a discard.
		view.handleInput("x");
		expect(recorded.discards).toEqual([]);
		view.handleInput("\r");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.replies).toEqual([[ask.id, "x"]]);
		expect(view.render(80).join("\n")).toContain("Replied to backend.");
	});

	test("Enter on a notice opens its pane, and sends nothing", () => {
		const recorded = events();
		const view = screen(board({}, [busMessage()]), recorded);
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("m:1-a");
		expect(recorded.replies).toEqual([]);
	});

	test("x on a dead record asks, then removes it and shows the line", async () => {
		const recorded = events();
		const dead = busSession({ label: "backend", id: "fedcba654321", state: "gone", unread: 0 });
		const view = screen(board({ sessions: [dead], claims: [] }), recorded);
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Remove backend's record? It holds no unread mail. y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.removed).toEqual(["fedcba654321"]);
	});

	test("x on a session row says the door, and never touches the bus", () => {
		const recorded = events();
		const view = screen(board(), recorded);
		view.handleInput("x");
		const said = view.render(80).join("\n");
		expect(said).toContain("`/team leave` takes this session off the bus.");
		expect(recorded.renders).toBeGreaterThan(0);
		expect(recorded.discards).toEqual([]);
	});

	test("a result line stands where the hints were, and the next key brings them back", async () => {
		const recorded = events();
		const view = screen(board({}, [busMessage()]), recorded);
		view.handleInput("x");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(view.render(80).join("\n")).toContain("Discarded the message from backend.");
		// Any key dismisses the result line, and the hints stand where it did. `j` leaves the mail row —
		// the only row before it — so the shared hints are the ones that come back.
		view.handleInput("j");
		expect(view.render(80).join("\n")).toContain("w watch");
	});
});
