/**
 * The `/sessions` board screen: the frame, the four tabs, and the keys that move between them.
 *
 * The row grammar it draws is `rows.test.ts`'s, the removals `verbs.test.ts`'s, so this suite holds
 * what only a mounted screen can show: which tab a key lands on, what each scope draws and says when
 * it is empty, and that the whole thing fits the width it is given.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { busBoard, busClaim, busMessage, busSession, busStatus } from "../../../test/helpers/fixtures/session-bus.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import { SessionListComponent } from "./session-list.ts";

/** The board read: a bus status plus this session's unread mail. */
function snapshot(statusValue: SessionStatus, messages: BusMessage[] = []): BoardSnapshot {
	return { status: statusValue, messages };
}

function expectBounded(lines: string[], width: number): void {
	for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
}

describe("the /sessions screen", () => {
	interface Events {
		renders: number;
		closed: boolean;
		toggles: string[];
		releases: string[];
		discards: string[][];
		replies: Array<[string, string]>;
		removed: string[];
	}

	function events(): Events {
		return { renders: 0, closed: false, toggles: [], releases: [], discards: [], replies: [], removed: [] };
	}

	function screen(initial: BoardSnapshot, recorded: Events): SessionListComponent {
		return new SessionListComponent({
			board: initial,
			theme: fakeTheme,
			callbacks: {
				toggleWatch: async (mode) => {
					recorded.toggles.push(mode);
					return mode === "off"
						? "Not listening: mail waits in the inbox."
						: "Listening: new messages appear at your next turn.";
				},
				releaseClaim: async (path) => {
					recorded.releases.push(path);
					return true;
				},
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
			onClose: () => {
				recorded.closed = true;
			},
			requestRender: () => {
				recorded.renders += 1;
			},
			now: () => 11_000,
		});
	}

	function ownClaimStatus(): SessionStatus {
		return busStatus(
			[busSession({ id: "abcdef123456", label: "frontend" })],
			[busClaim({ owner: "abcdef123456", ownerLabel: "frontend" })],
		);
	}

	test("draws the board with a summary, rows, a focus block, and the scope hints", () => {
		const view = screen(snapshot(busBoard()), events());
		view.handleInput("j");
		const lines = view.render(80);
		expect(lines[0]).toContain("Sessions");
		expect(lines.join("\n")).toContain("3 sessions");
		expect(lines.join("\n")).toContain("frontend · you");
		// The block is the cwd and the record's facts; the claims themselves are the pane's.
		expect(lines.join("\n")).toContain("state: live");
		expect(lines.join("\n")).toContain("w watch on");
		expect(lines.join("\n")).toContain("Tab inbox");
		expectBounded(lines, 80);
		expectBounded(view.render(40), 40);
	});

	test("counts the mail no record holds in the sessions summary, and rows it in its own tab", () => {
		// One number, one tab: the summary's cell is the pointer, and the Unaccounted tab is where the rows
		// and the keys that clear them live.
		const status = { ...busBoard(), unaccounted: { messages: [], count: 2 } };
		const lines = screen(snapshot(status), events()).render(80);
		expect(lines.join("\n")).toContain("2 unaccounted");
		expectBounded(lines, 80);
	});

	test("names a start step the bus did without, in the summary the counts sit in", () => {
		// The board opens on a degraded start, so the words belong beside the numbers rather than in a
		// notice that a redraw would replace: what this bus cannot answer is a fact about every row.
		const status = { ...busBoard(), degraded: ["no host identity", "no start token"] };
		const lines = screen(snapshot(status), events()).render(80);
		expect(lines.join("\n")).toContain("no host identity");
		expect(lines.join("\n")).toContain("no start token");
		expectBounded(lines, 80);
		expectBounded(screen(snapshot(status), events()).render(40), 40);
	});

	test("Tab moves to the unread mail, and Enter opens it as prose", () => {
		const view = screen(snapshot(busBoard(), [busMessage()]), events());
		view.handleInput("\t");
		expect(view.currentScope).toBe("inbox");
		const list = view.render(80).join("\n");
		expect(list).toContain("Inbox");
		expect(list).toContain("is checkout.ts free?");
		expect(list).toContain("1 unread message");
		expect(list).toContain("Tab store");

		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("m:1-a");
		const pane = view.render(80).join("\n");
		expect(pane).toContain("backend · message");
		expect(pane).toContain("is checkout.ts free?");
		expect(pane).not.toContain("following");
		view.handleInput("\x1b");
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("closes the mail pane when the message is consumed elsewhere", () => {
		const view = screen(snapshot(busBoard(), [busMessage()]), events());
		view.handleInput("\t");
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("m:1-a");
		view.setBoard(snapshot(busBoard(), []));
		const lines = view.render(80).join("\n");
		expect(lines).toContain("No unread mail.");
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("Tab cycles to Claims, where a peer's claim is refused", () => {
		const recorded = events();
		const view = screen(snapshot(busBoard()), recorded);
		for (const _ of [0, 1, 2]) view.handleInput("\t");
		expect(view.currentScope).toBe("claims");
		const list = view.render(80).join("\n");
		expect(list).toContain("Claims");
		expect(list).toContain("2 claims");
		// The chip and `w` are this session's on every scope; `x` is not offered under a peer's claim,
		// because the verb would refuse it — the hint says what the key can do.
		expect(list).toContain("w watch");
		expect(list).not.toContain("x release");

		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("backend's claim; not released.");
		expect(recorded.releases).toEqual([]);
	});

	test("releases your own claim after a confirmation, in the list and in its pane", async () => {
		const recorded = events();
		const view = screen(snapshot(ownClaimStatus()), recorded);
		for (const _ of [0, 1, 2]) view.handleInput("\t");
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Release src/api? y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.releases).toEqual(["src/api"]);
		expect(view.render(80).join("\n")).toContain("Released src/api.");

		// The same verb from the open pane, because a row is a row whichever half drew it.
		const paned = screen(snapshot(ownClaimStatus()), recorded);
		for (const _ of [0, 1, 2]) paned.handleInput("\t");
		paned.handleInput("\r");
		expect(paned.currentDetailId()).toBe("c:src/api");
		paned.handleInput("x");
		expect(paned.render(80).join("\n")).toContain("Release src/api? y/N");
		paned.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.releases).toEqual(["src/api", "src/api"]);
	});

	test("opens a session pane with identity and claims, and returns on Esc", () => {
		const view = screen(snapshot(busBoard()), events());
		view.handleInput("j");
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("s:fedcba654321");
		const pane = view.render(80).join("\n");
		expect(pane).toContain("backend");
		expect(pane).toContain("/repo/frontend");
		expect(pane).toContain("src/api");
		// The pane prints the record's facts, the same owner the focus block reads.
		for (const fact of ["state", "watch", "up", "last", "mode", "mail"]) expect(pane).toContain(fact);
		expect(pane).not.toContain("Nothing to show.");
		expect(pane).not.toContain("following");
		view.handleInput("\x1b");
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("closes the pane when the peer leaves the bus", () => {
		const view = screen(snapshot(busBoard()), events());
		view.handleInput("j");
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("s:fedcba654321");
		view.setBoard(snapshot(busStatus([busSession({ id: "abcdef123456", label: "frontend" })])));
		expect(view.render(80).join("\n")).toContain("Sessions");
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("toggles the watch and shows the line it returns", async () => {
		const recorded = events();
		const view = screen(snapshot(busBoard()), recorded);
		view.handleInput("w");
		await Promise.resolve();
		expect(recorded.toggles).toEqual(["on"]);
		expect(view.render(80).join("\n")).toContain("Listening: new messages appear at your next turn.");
	});

	test("closes on q and repaints only when the board changed", () => {
		const recorded = events();
		const view = screen(snapshot(busBoard()), recorded);
		view.setBoard(snapshot(busBoard()));
		expect(recorded.renders).toBe(0);
		view.setBoard(snapshot(busStatus([busSession({ id: "abcdef123456", label: "frontend", unread: 2 })])));
		expect(recorded.renders).toBe(1);
		view.setBoard(snapshot(busBoard(), [busMessage()]));
		expect(recorded.renders).toBe(2);
		view.handleInput("q");
		expect(recorded.closed).toBe(true);
	});

	test("names each scope's empty state, and says how to join", () => {
		const view = screen(snapshot(busStatus([])), events());
		expect(view.render(80).join("\n")).toContain("No sessions on this bus yet. `/team join` puts you on it.");
		for (const empty of [
			"No unread mail.",
			"Nothing here is nobody's: every record and every message has an owner.",
			"No claims.",
		]) {
			view.handleInput("\t");
			expect(view.render(80).join("\n")).toContain(empty);
		}
	});

	test("a reader that has not named itself says it is not on the bus", () => {
		const view = screen(snapshot({ ...busStatus([]), onBus: false }), events());
		expect(view.render(80).join("\n")).toContain("not on the bus");
	});

	test("keeps the frame's word in every scope's header, and says open for the mail", () => {
		const view = screen(snapshot(busBoard(), [busMessage()]), events());
		// The frame keeps the word a reader entered through, and the scope is appended to it — so the
		// hint that says `Tab claims` points at a word that is on the screen when it is pressed.
		const sessions = view.render(80).join("\n");
		expect(sessions).toContain("Sessions");
		expect(sessions).not.toContain("Sessions · Sessions");
		view.handleInput("\t");
		const inbox = view.render(80).join("\n");
		expect(inbox).toContain("Sessions · Inbox");
		// This pane consumes nothing, and `read` is a tool's word that does.
		expect(inbox).toContain("Enter open");
		expect(inbox).not.toContain("Enter read");
		// The tab's own key, and no verb for a session or a claim to be confused by.
		expect(inbox).toContain("x discard");
		view.handleInput("\t");
		expect(view.render(80).join("\n")).toContain("Sessions · Store");
		view.handleInput("\t");
		expect(view.render(80).join("\n")).toContain("Sessions · Claims");
	});

	test("keeps the scope key and the action in a narrow hint row", () => {
		const view = screen(snapshot(busBoard(), [busMessage()]), events());
		const sessions = view.render(46).join("\n");
		expect(sessions).toContain("Tab inbox");
		expect(sessions).toContain("w watch");
		view.handleInput("\t");
		const inbox = view.render(46).join("\n");
		// 46 columns is where the removals have to survive: they are the keys a reader cannot
		// discover otherwise, so they come before `Enter` and the scroll tail.
		expect(inbox).toContain("x discard");
		view.handleInput("\t");
		view.handleInput("\t");
		const claims = view.render(46).join("\n");
		expect(claims).toContain("Tab sessions");
		// A peer's claim: the chip and the key that works, and no verb the row would refuse.
		expect(claims).toContain("w watch");
		expect(claims).not.toContain("x release");
	});

	test("prints the record's facts in a pane, and says when it holds nothing", () => {
		const view = screen(snapshot(busStatus([busSession({ id: "abcdef123456", label: "frontend" })])), events());
		view.handleInput("\r");
		const pane = view.render(80).join("\n");
		// A recorded session is never the base's empty body: it has facts, and the one thing it does
		// not have is said out loud.
		expect(pane).toContain("No claims held.");
		expect(pane).not.toContain("Nothing to show.");
		for (const fact of ["state", "watch", "up", "last", "mode", "mail"]) expect(pane).toContain(fact);
	});

	test("offers Enter only while there is a row to open", () => {
		const empty = screen(snapshot(busStatus([])), events())
			.render(80)
			.join("\n");
		expect(empty).toContain("w watch");
		expect(empty).not.toContain("Enter open");
		const full = screen(snapshot(busBoard()), events()).render(80).join("\n");
		expect(full).toContain("Enter open");
	});

	test("prints one watch chip on every scope, and counts this session's mail", () => {
		const status = { ...busBoard(), watching: { armed: true, wake: true } };
		const view = screen(snapshot(status, [busMessage()]), events());
		// The sessions summary counts the self row, which is the same number the Inbox tab draws.
		expect(view.render(80).join("\n")).toContain("you: watch wake");
		view.handleInput("\t");
		const inbox = view.render(80).join("\n");
		expect(inbox).toContain("you: watch wake");
		expect(inbox).toContain("1 unread message");
		// The two mail tabs and the two others: the chip is this session's on every one of them.
		for (const _ of [0, 1, 2]) {
			view.handleInput("\t");
			expect(view.render(80).join("\n")).toContain("you: watch wake");
		}
	});

	test("every scope fits the width", () => {
		const view = screen(snapshot(busBoard(), [busMessage()]), events());
		for (const width of [40, 80]) {
			for (const scope of [0, 1, 2, 3]) {
				if (scope > 0) view.handleInput("\t");
				expectBounded(view.render(width), width);
			}
		}
	});
});
