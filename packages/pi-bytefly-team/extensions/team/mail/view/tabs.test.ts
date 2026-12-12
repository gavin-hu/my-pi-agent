/**
 * The board's scopes: what each one lists, how many, which opens, and the strip that says so.
 *
 * The screen's own suite (`session-list.test.ts`) draws the strip and presses `Tab`; this one holds
 * the functions underneath it — the count that is not a row count (a claim is a row under a session,
 * not a scope's size), the opening rule that keeps today's first frame, the places the strip is
 * built from, and the run the rule above it carries when the bus owes a reader something.
 *
 * The cells' ink is the kit's, held in `lib/surface/tui/frame.test.ts`: a scope wears `accent` when
 * it is on screen and `faint` otherwise, name and count together, and no scope is toned apart from
 * another — a count nobody wants is a judgement, and a judgement goes on the rule.
 *
 * Value-only: one board in, rows or cells out.
 */

import { describe, expect, test } from "bun:test";
import { busBoard, busMessage, busStatus } from "../../../../../../test/helpers/fixtures/session-bus.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import { placeLabel, stepPlace } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import {
	attentionSegments,
	BOARD_PLACES,
	BOARD_SCOPES,
	firstScope,
	scopeCount,
	scopeEmpty,
	scopePlaces,
	scopeRows,
} from "./tabs.ts";

/** A board read: a bus status plus what this session's inbox holds. */
function snapshot(status: SessionStatus, messages: BusMessage[] = []): BoardSnapshot {
	return { status, messages };
}

/** A bus with one unheld handoff, so the third scope has a row. */
function withUnheld(status: SessionStatus): SessionStatus {
	return { ...status, unaccounted: { count: 1, messages: [{ message: busMessage({ id: "u-1" }), at: 1_000 }] } };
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
		expect(stepPlace(BOARD_PLACES, "mail", 1)).toBe("here");
		expect(stepPlace(BOARD_PLACES, "unheld", 1)).toBe("mail");
		expect(stepPlace(BOARD_PLACES, "mail", -1)).toBe("unheld");
		expect(stepPlace(BOARD_PLACES, "here", -1)).toBe("mail");
	});

	test("names each scope and says what an empty one means", () => {
		expect(BOARD_SCOPES.map((scope) => placeLabel(BOARD_PLACES, scope))).toEqual(["Mail", "Here", "Unheld"]);
		// A count of zero is on the strip, so each empty line says what would fill it instead.
		expect(scopeEmpty("mail")).toContain("session send");
		expect(scopeEmpty("here")).toContain("/team join");
		expect(scopeEmpty("unheld")).toContain("nobody's");
	});

	test("gives the strip one place per scope, and never a fourth cell", () => {
		// A place is a scope and nothing else: a degraded bus and a watch nobody can say are the
		// rule's business now, so the widest strip this screen ever draws is still three cells.
		const board = snapshot(
			{ ...busBoard(), onBus: false, degraded: ["no host identity"], watching: { armed: true, wake: true } },
			[busMessage(), busMessage({ id: "m-2" })],
		);
		expect(scopePlaces(board)).toEqual([
			{ key: "mail", label: "Mail", count: 2 },
			{ key: "here", label: "Here", count: 3 },
			{ key: "unheld", label: "Unheld", count: 0 },
		]);
	});

	test("counts a scope a reader is not on, so the strip answers for the row it is not showing", () => {
		const places = scopePlaces(snapshot(withUnheld(busBoard())));
		expect(places.map((place) => place.count)).toEqual([0, 3, 1]);
		// A board that never arrived is three places at zero, not a missing strip: the scopes exist.
		expect(scopePlaces(undefined).map((place) => place.count)).toEqual([0, 0, 0]);
	});

	test("says on the rule what the strip may not say, and nothing on a healthy bus", () => {
		// The three facts that left the strip: none of them is a scope, and each of them is a
		// judgement about the whole screen, so each rides the rule that names the screen.
		expect(attentionSegments(snapshot(busBoard()))).toEqual([]);
		// `w` on the footer says on and off; `wake` is `/team join`'s, so it is the one mode with no key.
		expect(attentionSegments(snapshot({ ...busBoard(), watching: { armed: true, wake: false } }))).toEqual([]);
		expect(
			attentionSegments(
				snapshot({
					...busBoard(),
					onBus: false,
					degraded: ["no host identity"],
					watching: { armed: true, wake: true },
				}),
			),
		).toEqual([
			{ text: "not on the bus", color: "warn" },
			{ text: "no host identity", color: "warn" },
			{ text: "you: watch wake", color: "ok" },
		]);
	});
});
