/**
 * The board's scopes: what each one lists, how many, which opens, and the strip that says so.
 *
 * The screen's own suite (`session-list.test.ts`) draws the strip and presses `Tab`; this one holds
 * the functions underneath it — the count that is not a row count (a claim is a row under a session,
 * not a scope's size), the opening rule that keeps today's first frame, and the two cells that are
 * not scopes at all and ride after the tabs only when the bus has something to say.
 *
 * Value-only: one board in, rows or cells out.
 */

import { describe, expect, test } from "bun:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { busBoard, busMessage, busStatus } from "../../../test/helpers/fixtures/session-bus.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import {
	BOARD_SCOPES,
	firstScope,
	nextScope,
	scopeCount,
	scopeEmpty,
	scopeLabel,
	scopeRows,
	tabCells,
} from "./tabs.ts";

/** A board read: a bus status plus what this session's inbox holds. */
function snapshot(status: SessionStatus, messages: BusMessage[] = []): BoardSnapshot {
	return { status, messages };
}

/** A bus with one unheld handoff, so the third scope has a row. */
function withUnheld(status: SessionStatus): SessionStatus {
	return { ...status, unaccounted: { count: 1, messages: [{ message: busMessage({ id: "u-1" }), at: 1_000 }] } };
}

/**
 * A theme that records what it was asked to paint: the strip's roles are asserted through the token
 * a cell asked for, so a palette change cannot pass this suite by matching a literal.
 */
function recording(): { theme: Theme; calls: Array<[string, string]> } {
	const calls: Array<[string, string]> = [];
	const theme = {
		fg: (token: string, text: string) => {
			calls.push([token, text]);
			return text;
		},
		bg: (_token: string, text: string) => text,
		bold: (text: string) => text,
	};
	return { theme: theme as unknown as Theme, calls };
}

describe("the board's scopes", () => {
	test("draws one scope's rows, and never another's", () => {
		const board = snapshot(withUnheld(busBoard()), [busMessage({ id: "m-1" })]);
		expect(scopeRows(board, "mail").map((row) => row.kind)).toEqual(["message"]);
		// A session, then the paths it holds: a claim is a row under its owner and never a scope.
		expect(scopeRows(board, "here").map((row) => row.kind)).toEqual([
			"session",
			"session",
			"claim",
			"claim",
			"session",
		]);
		expect(scopeRows(board, "unheld").map((row) => row.kind)).toEqual(["message"]);
		// A board that never arrived is three empty scopes, not a throw.
		expect(scopeRows(undefined, "mail")).toEqual([]);
	});

	test("counts what a scope lists, not the rows under it", () => {
		const board = snapshot(withUnheld(busBoard()));
		expect(scopeCount(board, "here")).toBe(3);
		expect(scopeRows(board, "here")).toHaveLength(5);
		expect(scopeCount(board, "mail")).toBe(0);
		expect(scopeCount(board, "unheld")).toBe(1);
		expect(scopeCount(undefined, "unheld")).toBe(0);
	});

	test("opens on the first scope with a row, and on Here when the bus is empty", () => {
		// This is the one-scroll board's first frame: mail if there is any, else who is here.
		expect(firstScope(snapshot(busBoard(), [busMessage()]))).toBe("mail");
		expect(firstScope(snapshot(busBoard()))).toBe("here");
		// A bus with only dead letters opens on the pile nobody can read.
		expect(firstScope(snapshot(withUnheld(busStatus([]))))).toBe("unheld");
		// An empty bus opens on the join sentence rather than on an empty inbox.
		expect(firstScope(snapshot(busStatus([])))).toBe("here");
		expect(firstScope(undefined)).toBe("here");
	});

	test("walks the scopes as a ring, both ways", () => {
		expect(BOARD_SCOPES).toEqual(["mail", "here", "unheld"]);
		expect(nextScope("mail", 1)).toBe("here");
		expect(nextScope("unheld", 1)).toBe("mail");
		expect(nextScope("mail", -1)).toBe("unheld");
		expect(nextScope("here", -1)).toBe("mail");
	});

	test("names each scope and says what an empty one means", () => {
		expect(BOARD_SCOPES.map(scopeLabel)).toEqual(["Mail", "Here", "Unheld"]);
		// A count of zero is on the strip, so each empty line says what would fill it instead.
		expect(scopeEmpty("mail")).toContain("session send");
		expect(scopeEmpty("here")).toContain("/team join");
		expect(scopeEmpty("unheld")).toContain("nobody's");
	});

	test("counts every scope, and accents only the one on screen", () => {
		const { theme, calls } = recording();
		const cells = tabCells(theme, snapshot(withUnheld(busBoard()), [busMessage(), busMessage({ id: "m-2" })]), "mail");
		expect(cells).toHaveLength(3);
		expect(cells[0]).toContain("Mail 2");
		expect(cells[1]).toContain("Here 3");
		expect(cells[2]).toContain("Unheld 1");
		// One accent, two dim: which scope is showing is a position on the row, not a hunch.
		const names = calls.filter(([, text]) => ["Mail", "Here", "Unheld"].includes(text)).map(([token]) => token);
		expect(names[1]).toBe(names[2]);
		expect(names[0]).not.toBe(names[1]);
	});

	test("puts a refusal, and the one unsayable watch mode, after the tabs", () => {
		const { theme } = recording();
		// Nothing degrades on a healthy bus: the strip is the three tabs and nothing else.
		expect(tabCells(theme, snapshot(busBoard()), "here")).toHaveLength(3);
		// `w` on the footer says on and off; `wake` is `/team join`'s, so it is the one mode with no key.
		expect(tabCells(theme, snapshot({ ...busBoard(), watching: { armed: true, wake: true } }), "here")).toHaveLength(4);
		const loud = tabCells(
			theme,
			snapshot({ ...busBoard(), onBus: false, degraded: ["no host identity"], watching: { armed: true, wake: true } }),
			"here",
		);
		expect(loud.slice(3)).toEqual(["not on the bus", "no host identity", "you: watch wake"]);
	});

	test("tones the unheld count apart from the other two", () => {
		const { theme, calls } = recording();
		tabCells(theme, snapshot(withUnheld(busBoard())), "here");
		const byCount = new Map(calls.map(([token, text]) => [text, token]));
		// Mail nobody can read is the one count a reader acts on from a scope they are not looking at.
		expect(byCount.get("1")).not.toBe(byCount.get("3"));
	});
});
