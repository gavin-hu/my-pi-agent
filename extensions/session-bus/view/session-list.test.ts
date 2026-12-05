/**
 * The `/sessions` board screen: one list, three sections, and the keys that move in it.
 *
 * The row grammar it draws is `rows.test.ts`'s and the two keys are `verbs.test.ts`'s, so this suite
 * holds what only a mounted screen can show: the order the sections are drawn in, that a heading can
 * never hold the cursor, what each key does from the row it lands on, and that the whole thing fits
 * the width it is given.
 *
 * The tabs this board used to have are gone, so there is no scope to assert: one board, one name, and
 * a footer whose words do not change with where the cursor is looking.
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

/** The row the cursor is on: the one line carrying the selection marker. */
function focusedLine(lines: string[]): string {
	return lines.find((line) => line.includes("\u276f")) ?? "";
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

	/** A board with all three sections: one ask, three sessions with claims, one unheld handoff. */
	function fullBoard(): BoardSnapshot {
		return snapshot(
			{ ...busBoard(), unaccounted: { count: 1, messages: [{ message: busMessage({ id: "x-1" }), at: 3_000 }] } },
			[busMessage({ kind: "ask" })],
		);
	}

	/** This session's own claim, so `x` has one to release. */
	function ownClaimStatus(): SessionStatus {
		return busStatus(
			[busSession({ id: "abcdef123456", label: "frontend" })],
			[busClaim({ owner: "abcdef123456", ownerLabel: "frontend", path: "src/api" })],
		);
	}

	/** A bus the size this repository's own runs at: 24 waiting messages, three records and their paths. */
	function busyBoard(): BoardSnapshot {
		const messages = Array.from({ length: 24 }, (_, index) =>
			busMessage({ id: `m-${index}`, text: `question ${index}: is src/api free for the header change?` }),
		);
		return snapshot(busBoard(), messages);
	}

	test("opens on the first scope with rows, and both the rule and the strip name it", () => {
		const view = screen(fullBoard(), events());
		const lines = view.render(80);
		const text = lines.join("\n");
		// The frame names the screen and the scope, so the accent is never the only thing saying where.
		expect(lines[0]).toContain("Sessions · Mail");
		// The strip counts every scope, including the two that are not on screen.
		expect(text).toContain("Mail 1");
		expect(text).toContain("Here 3");
		expect(text).toContain("Unheld 1");
		// Mail is the scope, not a heading over rows: the ask is the first row a key can reach.
		expect(focusedLine(lines)).toContain("is checkout.ts free?");
		expectBounded(lines, 80);
		expectBounded(view.render(40), 40);
	});

	test("Tab moves to the next scope, and the cursor lands on that scope's first row", () => {
		const view = screen(fullBoard(), events());
		expect(focusedLine(view.render(80))).toContain("is checkout.ts free?");
		view.handleInput("\t");
		const here = view.render(80);
		expect(here[0]).toContain("Sessions · Here");
		expect(focusedLine(here)).toContain("frontend · you");
		// The scope's own rows only: mail is not drawn behind the sessions.
		expect(here.join("\n")).not.toContain("is checkout.ts free?");
		// The ring wraps at both ends: past `Unheld` is `Mail`, and `Shift+Tab` walks back.
		view.handleInput("\t");
		view.handleInput("\t");
		expect(view.render(80)[0]).toContain("Sessions · Mail");
		view.handleInput("\x1b[Z");
		expect(view.render(80)[0]).toContain("Sessions · Unheld");
	});

	test("a scope bigger than the window leaves the other two one key away", () => {
		// The measurement this board answers: 24 waiting messages against a 14-row body drew no session
		// at all, and the strip is what says the other two scopes are there.
		const view = screen(busyBoard(), events());
		const mail = view.render(100);
		expect(mail[1]).toContain("Mail 24");
		expect(mail.join("\n")).toContain("showing 1–");
		expect(mail.join("\n")).not.toContain("frontend · you");
		view.handleInput("\t");
		const here = view.render(100).join("\n");
		expect(here).toContain("frontend · you");
		expect(here).not.toContain("question 0:");
	});

	test("each scope returns to the row it left", () => {
		const view = screen(fullBoard(), events());
		view.handleInput("\t");
		view.handleInput("j");
		const held = focusedLine(view.render(80));
		view.handleInput("\t");
		expect(focusedLine(view.render(80))).toContain("is checkout.ts free?");
		view.handleInput("\x1b[Z");
		expect(focusedLine(view.render(80))).toBe(held);
	});

	test("a switch closes the pane it was reading", () => {
		const view = screen(snapshot(busBoard()), events());
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("s:abcdef123456");
		// `Tab` reaches the screen from the pane as well: the new scope holds no such row, so the base
		// closes the pane on the frame that notices.
		view.handleInput("\t");
		view.render(80);
		expect(view.currentDetailId()).toBeUndefined();
		// Back where it started: this board opened on `Here`, and `Shift+Tab` returns to it.
		view.handleInput("\x1b[Z");
		expect(view.render(80)[0]).toContain("Sessions · Here");
	});

	test("a scope with no rows says so in its own words, and the strip still counts it", () => {
		const view = screen(snapshot(busStatus([])), events());
		// An empty bus opens on `Here`, which is where the join sentence lives.
		const empty = view.render(80);
		expect(empty[0]).toContain("Sessions · Here");
		expect(empty.join("\n")).toContain("No sessions on this bus yet. `/team join` puts you on it.");
		expect(empty.join("\n")).toContain("Mail 0 · Here 0 · Unheld 0");
		view.handleInput("\t");
		expect(view.render(80).join("\n")).toContain("Nothing here is nobody's");
		view.handleInput("\t");
		expect(view.render(80).join("\n")).toContain("No mail waiting");
	});

	test("a claim is a row under the session that holds it, in path order", () => {
		const text = screen(snapshot(busBoard()), events()).render(80).join("\n");
		// `backend` holds both src/api claims in the fixture, and they hang under its own row.
		const backend = text.indexOf("backend");
		expect(backend).toBeGreaterThan(-1);
		expect(text.indexOf("src/api", backend)).toBeGreaterThan(backend);
		expect(text.indexOf("src/api/routes.ts", backend)).toBeGreaterThan(backend);
	});

	test("Enter on an ask asks for one line, and sends it back as the reply", async () => {
		const recorded = events();
		const view = screen(snapshot(busBoard(), [busMessage({ kind: "ask" })]), recorded);
		const footer = view.render(80).join("\n");
		// The ask's own door is its answer, so the hint says reply rather than open.
		expect(footer).toContain("Enter reply");
		expect(footer).not.toContain("Enter open");
		view.handleInput("\r");
		expect(view.render(80).join("\n")).toContain("reply to backend:");
		view.handleInput("on it");
		view.handleInput("\r");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.replies).toEqual([["1-a", "on it"]]);
		expect(view.render(80).join("\n")).toContain("Replied to backend.");
	});

	test("Enter on a notice opens its pane, and no field", () => {
		const recorded = events();
		const view = screen(snapshot(busBoard(), [busMessage()]), recorded);
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("m:1-a");
		expect(view.render(80).join("\n")).toContain("is checkout.ts free?");
		expect(recorded.replies).toEqual([]);
		// A pane whose row is consumed elsewhere closes itself rather than showing rows the list lost.
		view.setBoard(snapshot(busBoard(), []));
		view.render(80);
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("x on unheld mail says nobody can read it, then discards it", async () => {
		const recorded = events();
		const view = screen(fullBoard(), recorded);
		// Unheld is a scope of its own: two tabs from the mail, and the handoff is its only row.
		view.handleInput("\t");
		view.handleInput("\t");
		expect(focusedLine(view.render(80))).toContain("is checkout.ts free?");
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Discard it? No record holds it, and nothing can read it again. y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.discards).toEqual([["x-1"]]);
	});

	test("x releases your own claim after a confirmation, in the list and in its pane", async () => {
		const recorded = events();
		const view = screen(snapshot(ownClaimStatus()), recorded);
		view.handleInput("j");
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Release src/api? y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.releases).toEqual(["src/api"]);
		expect(view.render(80).join("\n")).toContain("Released src/api.");

		// The same verb from the open pane, because a row is a row whichever half drew it.
		const paned = screen(snapshot(ownClaimStatus()), recorded);
		paned.handleInput("j");
		paned.handleInput("\r");
		expect(paned.currentDetailId()).toBe("c:src/api");
		paned.handleInput("x");
		expect(paned.render(80).join("\n")).toContain("Release src/api? y/N");
		paned.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.releases).toEqual(["src/api", "src/api"]);
	});

	test("a peer's claim refuses x, and the footer never offers one", () => {
		const view = screen(snapshot(busBoard()), events());
		const lines = view.render(80).join("\n");
		expect(lines).not.toContain("x release");
		view.handleInput("j");
		view.handleInput("j");
		// The cursor is on `backend`'s first claim, which is not this session's to release.
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("backend's claim; not released.");
	});

	test("a gone record is a row under Here, and x removes it there", async () => {
		const recorded = events();
		const dead = busSession({ label: "backend", id: "fedcba654321", state: "gone", unread: 0 });
		const view = screen(snapshot({ ...busBoard(), sessions: [dead], claims: [] }), recorded);
		const text = view.render(80).join("\n");
		expect(text).toContain("gone");
		view.handleInput("x");
		expect(view.render(80).join("\n")).toContain("Remove backend's record? It holds no unread mail. y/N");
		view.handleInput("y");
		await Promise.resolve();
		await Promise.resolve();
		expect(recorded.removed).toEqual(["fedcba654321"]);
	});

	test("opens a session pane with identity and claims, and returns on Esc", () => {
		const view = screen(snapshot(busBoard()), events());
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("s:abcdef123456");
		const pane = view.render(80).join("\n");
		expect(pane).toContain("/repo/frontend");
		// The pane prints the record's facts, the same owner the focus block reads.
		for (const fact of ["state", "watch", "up", "last", "mode", "mail"]) expect(pane).toContain(fact);
		expect(pane).not.toContain("Nothing to show.");
		view.handleInput("\x1b");
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("closes the pane when the peer leaves the bus", () => {
		const view = screen(snapshot(busBoard()), events());
		view.handleInput("j");
		view.handleInput("\r");
		expect(view.currentDetailId()).toBe("s:fedcba654321");
		view.setBoard(snapshot(busStatus([busSession({ id: "abcdef123456", label: "frontend" })])));
		// The pane closes on the frame that notices its row is gone, like every live pane in the kit.
		view.render(80);
		expect(view.currentDetailId()).toBeUndefined();
	});

	test("w is a switch: off when listening, on when not, and it never asks for wake", async () => {
		const recorded = events();
		const listening = screen(
			snapshot({ ...busBoard(), watching: { armed: true, wake: true } }, [busMessage()]),
			recorded,
		);
		expect(listening.render(80).join("\n")).toContain("w watch off");
		listening.handleInput("w");
		await Promise.resolve();
		expect(recorded.toggles).toEqual(["off"]);
		expect(listening.render(80).join("\n")).toContain("Not listening: mail waits in the inbox.");

		const silent = screen(snapshot(busBoard()), recorded);
		expect(silent.render(80).join("\n")).toContain("w watch on");
		silent.handleInput("w");
		await Promise.resolve();
		expect(recorded.toggles).toEqual(["off", "on"]);
	});

	test("draws each scope's count, and a refusal after the tabs", () => {
		const status = {
			...busBoard(),
			watching: { armed: true, wake: true },
			unaccounted: {
				count: 2,
				messages: [
					{ message: busMessage({ id: "u-1" }), at: 1_000 },
					{ message: busMessage({ id: "u-2" }), at: 2_000 },
				],
			},
			degraded: ["no host identity"],
		};
		const text = screen(snapshot(status), events()).render(80).join("\n");
		expect(text).toContain("Mail 0");
		expect(text).toContain("Here 3");
		expect(text).toContain("Unheld 2");
		// The one watch mode the footer's key cannot say, and the steps the bus skipped.
		expect(text).toContain("you: watch wake");
		expect(text).toContain("no host identity");
		// A reader that has not named itself says so after the tabs rather than in a notice.
		expect(
			screen(snapshot({ ...busStatus([]), onBus: false }), events())
				.render(80)
				.join("\n"),
		).toContain("not on the bus");
	});

	test("says how to join when the board is empty, and offers Enter for no row", () => {
		const text = screen(snapshot(busStatus([])), events())
			.render(80)
			.join("\n");
		expect(text).toContain("No sessions on this bus yet. `/team join` puts you on it.");
		expect(text).toContain("w watch on");
		expect(text).not.toContain("Enter open");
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

	test("keeps the action keys in a narrow footer", () => {
		// 46 columns is where the keys a reader cannot discover otherwise have to survive, so the
		// removals and the door lead the hint row and the scroll tail is what a narrow terminal drops.
		const text = screen(fullBoard(), events()).render(46).join("\n");
		expect(text).toContain("x discard");
		expect(text).toContain("Enter reply");
		expect(text).toContain("w watch");
		expectBounded(screen(fullBoard(), events()).render(46), 46);
	});
});
