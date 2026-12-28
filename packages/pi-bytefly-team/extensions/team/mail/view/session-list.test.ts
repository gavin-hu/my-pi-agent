/**
 * The `/mails` board: the scope on screen, the place each scope remembers, the detail panes, and the
 * calls the row verbs make back into the bus.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { BusMessage } from "../../session/mail.ts";
import type { BoardSnapshot, ClaimRecord, DiscardResult, SessionStatus } from "../types.ts";
import { type SessionListCallbacks, SessionListComponent } from "./session-list.ts";
import { scopeEmpty } from "./tabs.ts";

const NOW = 1_700_000_000_000;

type SessionRow = SessionStatus["sessions"][number];

function recordingTheme(): Theme {
	return {
		fg: (_token: string, text: string) => text,
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
}

function message(overrides: Partial<BusMessage> & Pick<BusMessage, "id">): BusMessage {
	return {
		from: "peer",
		fromLabel: "sam",
		to: "me",
		toLabel: "gavin",
		kind: "message",
		text: `body of ${overrides.id}`,
		at: NOW - 10_000,
		...overrides,
	};
}

function claim(path: string, owner: string, ownerLabel: string, at = NOW - 30_000): ClaimRecord {
	return { path, owner, ownerLabel, at };
}

function session(id: string, label: string, overrides: Partial<SessionRow> = {}): SessionRow {
	return {
		id,
		label,
		pid: 100,
		cwd: "/repo",
		repoRoot: "/repo",
		mode: "tui",
		startedAt: NOW - 3_600_000,
		lastSeen: NOW - 5_000,
		unread: 0,
		state: "live",
		...overrides,
	};
}

function fixtureBoard(overrides: Partial<BoardSnapshot> = {}): BoardSnapshot {
	const status: SessionStatus = {
		me: { id: "me", label: "gavin" },
		onBus: true,
		sessions: [
			session("me", "gavin", {
				unread: 1,
				watching: { armed: true, wake: true },
			}),
			session("peer", "sam", {
				watching: { armed: false, wake: false },
				lastSeen: NOW - 60_000,
			}),
		],
		claims: [claim("src/a.ts", "me", "gavin"), claim("src/b.ts", "peer", "sam")],
		watching: { armed: true, wake: true },
		unaccounted: {
			messages: [
				{ message: message({ id: "u1", from: "ghost", fromLabel: "ghost", at: NOW - 40_000 }), at: NOW - 40_000 },
			],
			count: 1,
		},
	};
	return {
		status,
		messages: [
			message({ id: "m1", at: NOW - 20_000, paths: ["src/a.ts"], text: "hello\nworld" }),
			message({
				id: "m2",
				fromLabel: "sam",
				text: "review the build?",
				at: NOW - 10_000,
			}),
		],
		...overrides,
	};
}

async function flush(): Promise<void> {
	for (let index = 0; index < 12; index++) await Promise.resolve();
}

function fixture(input: BoardSnapshot | null = fixtureBoard()) {
	const board = input ?? undefined;
	const calls: Array<unknown[]> = [];
	const state = { renders: 0, closed: 0 };
	const callbacks: SessionListCallbacks = {
		toggleWatch: async (mode) => {
			calls.push(["watch", mode]);
			return `watch ${mode}`;
		},
		releaseClaim: async (path) => {
			calls.push(["release", path]);
			return true;
		},
		discard: async (ids): Promise<DiscardResult> => {
			calls.push(["discard", [...ids]]);
			return { discarded: [...ids], kept: [] };
		},
		reply: async (original, text) => {
			calls.push(["reply", original.id, text]);
			return "Reply sent.";
		},
		removeRecord: async (id) => {
			calls.push(["remove", id]);
			return `Removed ${id}'s record; its mail is unaccounted now.`;
		},
	};
	const component = new SessionListComponent({
		board,
		theme: recordingTheme(),
		callbacks,
		onClose: () => {
			state.closed += 1;
		},
		requestRender: () => {
			state.renders += 1;
		},
		now: () => NOW,
	});
	const render = (width = 100): string =>
		component
			.render(width)
			.join("\n")
			.replace(/\u001b\[[0-9;]*m/gu, "");
	return { component, render, calls, state };
}

describe("SessionListComponent", () => {
	test("opens on the first non-empty scope and draws its rows, strip and attention", () => {
		const f = fixture();
		const frame = f.render();
		expect(frame).toContain("Mails");
		expect(frame).toContain("Mail");
		expect(frame).toContain("Here");
		expect(frame).toContain("Unheld");
		expect(frame).toContain("sam");
		expect(frame).toContain("you: watch wake");
		expect(frame).toContain("w watch off");
		expect(frame).toContain("Enter open");

		const empty = fixture(null);
		expect(empty.render()).toContain(scopeEmpty("here"));
	});

	test("Tab rings the scopes and restores each scope's place", () => {
		const f = fixture();
		f.render();
		f.component.handleInput("j");
		expect(f.component.currentDetailId()).toBeUndefined();
		f.component.handleInput("\t");
		f.render();
		f.component.handleInput("\r");
		expect(f.component.currentDetailId()).toBe("s:me");
		const here = f.render();
		expect(here).toContain("gavin · you");
		expect(here).toContain("src/a.ts");
		expect(here).toContain("state");
		f.component.handleInput("\u001b");
		expect(f.component.currentDetailId()).toBeUndefined();

		f.component.handleInput("j");
		f.render();
		f.component.handleInput("j");
		f.component.handleInput("\t");
		f.render();
		f.component.handleInput("\r");
		expect(f.component.currentDetailId()).toBe("m:u1");
		f.component.handleInput("\u001b");

		f.component.handleInput("\t");
		f.render();
		f.component.handleInput("\r");
		expect(f.component.currentDetailId()).toBe("m:m2");
		f.component.handleInput("\u001b");
	});

	test("setBoard repaints only when the drawn board changes, and a live pane closes with its row", () => {
		const f = fixture();
		const before = f.state.renders;
		f.component.setBoard(fixtureBoard());
		expect(f.state.renders).toBe(before);
		f.component.setBoard(
			fixtureBoard({
				messages: [
					message({ id: "m1", at: NOW - 20_000, paths: ["src/a.ts"], text: "hello\nworld" }),
					message({ id: "m2", kind: "ask", fromLabel: "sam", text: "fix the build?", at: NOW - 10_000 }),
					message({ id: "m3", at: NOW - 5_000 }),
				],
			}),
		);
		expect(f.state.renders).toBe(before + 1);

		const messageFixture = fixture(
			fixtureBoard({
				messages: [message({ id: "only", at: NOW - 10_000, paths: ["src/a.ts"], text: "line one\nline two" })],
			}),
		);
		messageFixture.render();
		messageFixture.component.handleInput("\r");
		const detail = messageFixture.render();
		expect(detail).toContain("sam");
		expect(detail).toContain("paths: src/a.ts");
		expect(detail).toContain("line one");
		expect(detail).toContain("line two");
		messageFixture.component.setBoard(fixtureBoard({ messages: [] }));
		const after = messageFixture.render();
		expect(messageFixture.component.currentDetailId()).toBeUndefined();
		expect(after).toContain("Here");
	});

	test("x advances a message discard and a claim release, and refuses a peer's claim", async () => {
		const f = fixture();
		f.render();
		f.component.handleInput("x");
		expect(f.render()).toContain("Discard the message from sam? y/N");
		f.component.handleInput("y");
		await flush();
		expect(f.calls).toContainEqual(["discard", ["m1"]]);
		expect(f.render()).toContain("Discarded the message from sam.");

		f.component.handleInput("\t");
		f.render();
		f.component.handleInput("j");
		f.render();
		f.component.handleInput("x");
		expect(f.render()).toContain("Release src/a.ts? y/N");
		f.component.handleInput("y");
		await flush();
		expect(f.calls).toContainEqual(["release", "src/a.ts"]);
		expect(f.render()).toContain("Released src/a.ts.");

		f.component.handleInput("j");
		f.render();
		f.component.handleInput("j");
		f.render();
		f.component.handleInput("x");
		await flush();
		expect(f.calls.filter((call) => call[0] === "release")).toHaveLength(1);
		expect(f.render()).toContain("sam's claim; not released.");
	});

	test("Enter on an ask composes a reply and w toggles the watch", async () => {
		const f = fixture(
			fixtureBoard({
				messages: [message({ id: "ask-1", kind: "ask", fromLabel: "sam", text: "ready?", at: NOW - 10_000 })],
				status: {
					...fixtureBoard().status,
					watching: { armed: true, wake: false },
				},
			}),
		);
		f.render();
		expect(f.render()).toContain("w watch off");
		f.component.handleInput("w");
		await flush();
		expect(f.calls).toContainEqual(["watch", "off"]);
		expect(f.render()).toContain("watch off");

		f.component.handleInput("\r");
		for (const key of ["o", "n", " ", "i", "t"]) f.component.handleInput(key);
		f.render();
		f.component.handleInput("\r");
		await flush();
		expect(f.calls).toContainEqual(["reply", "ask-1", "on it"]);
		expect(f.render()).toContain("Reply sent.");
	});

	test("a dead session row removes its record after confirmation and a live row says its door", async () => {
		const f = fixture(
			fixtureBoard({
				messages: [],
				status: {
					...fixtureBoard().status,
					sessions: [
						session("me", "gavin"),
						session("gone", "old", { state: "gone", unread: 2, lastSeen: NOW - 900_000 }),
					],
				},
			}),
		);
		f.render();
		f.component.handleInput("x");
		expect(f.render()).toContain("That is you");
		f.component.handleInput("j");
		f.component.handleInput("j");
		f.render();
		f.component.handleInput("x");
		expect(f.render()).toContain("Its 2 unread messages stay");
		f.component.handleInput("y");
		await flush();
		expect(f.calls).toContainEqual(["remove", "gone"]);
		expect(f.render()).toContain("Removed gone's record");

		const live = fixture(
			fixtureBoard({
				messages: [],
				status: {
					...fixtureBoard().status,
					me: { id: "me", label: "gavin" },
					sessions: [session("peer", "sam")],
				},
			}),
		);
		live.render();
		live.component.handleInput("x");
		expect(live.render()).toContain("A peer's row is its own");
	});

	test("Escape closes an open pane first and the screen from the list", () => {
		const f = fixture();
		f.render();
		f.component.handleInput("\r");
		f.component.handleInput("\u001b");
		expect(f.state.closed).toBe(0);
		f.component.handleInput("\u001b");
		expect(f.state.closed).toBe(1);
	});
});
