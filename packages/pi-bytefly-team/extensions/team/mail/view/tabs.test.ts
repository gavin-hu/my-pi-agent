/**
 * The Mails board's scopes: the rows each one lists, the count its tab carries, the scope it opens
 * on, and the attention segments the summary rule shows.
 */

import { describe, expect, test } from "bun:test";
import type { BusMessage } from "../../session/mail.ts";
import type { BoardSnapshot, ClaimRecord, SessionStatus, UnaccountedMessage } from "../types.ts";
import { attentionSegments, BOARD_SCOPES, firstScope, scopeCount, scopeEmpty, scopePlaces, scopeRows } from "./tabs.ts";

function message(id: string, at: number): BusMessage {
	return {
		id,
		from: "peer",
		fromLabel: "sam",
		to: "me",
		toLabel: "me",
		kind: "message",
		text: id,
		at,
	};
}

function claim(path: string, owner: string): ClaimRecord {
	return { path, owner, ownerLabel: owner, at: 1 };
}

type SessionRow = SessionStatus["sessions"][number];

function session(id: string, label: string): SessionRow {
	return {
		id,
		label,
		mode: "tui",
		lastSeen: 1,
		mail: 0,
		unread: 0,
		state: "live",
	} as unknown as SessionRow;
}

function status(overrides: Partial<SessionStatus> = {}): SessionStatus {
	return {
		me: { id: "me", label: "me" },
		onBus: true,
		sessions: [],
		claims: [],
		...overrides,
	};
}

function board(overrides: Partial<BoardSnapshot> = {}): BoardSnapshot {
	return { status: status(), messages: [], ...overrides };
}

function unaccountedAt(id: string, at: number): UnaccountedMessage {
	return { message: message(id, 1), at };
}

describe("the Mails board's scopes", () => {
	test("every scope has its own non-empty empty line and the strip carries all three", () => {
		for (const scope of BOARD_SCOPES) {
			const empty = scopeEmpty(scope);
			expect(empty.trim()).not.toBe("");
			expect(empty).not.toContain("`");
		}
		expect(scopePlaces(board()).map((place) => place.key)).toEqual([...BOARD_SCOPES]);
	});

	test("mail rows sort by the message clock then id, and count the messages", () => {
		const snapshot = board({
			messages: [message("m-b", 20), message("m-a", 10), message("m-c", 20)],
		});
		expect(scopeRows(snapshot, "mail").map((row) => (row.kind === "message" ? row.message.id : ""))).toEqual([
			"m-a",
			"m-b",
			"m-c",
		]);
		expect(scopeCount(snapshot, "mail")).toBe(3);
	});

	test("here rows put this session first, nest claims under their owner, and count sessions alone", () => {
		const snapshot = board({
			status: status({
				sessions: [session("peer", "sam"), session("me", "gavin")],
				claims: [claim("src/a.ts", "peer"), claim("src/b.ts", "peer"), claim("src/c.ts", "me")],
			}),
		});
		const rows = scopeRows(snapshot, "here");
		expect(
			rows.map((row) =>
				row.kind === "session" ? row.row.session.id : `claim:${row.kind === "claim" ? row.claim.path : ""}`,
			),
		).toEqual(["me", "claim:src/c.ts", "peer", "claim:src/a.ts", "claim:src/b.ts"]);
		expect(scopeCount(snapshot, "here")).toBe(2);
	});

	test("unheld rows come from the unaccounted page, oldest arrival first", () => {
		const snapshot = board({
			status: status({
				unaccounted: {
					messages: [unaccountedAt("m-b", 20), unaccountedAt("m-a", 10)],
					count: 2,
				},
			}),
		});
		expect(scopeRows(snapshot, "unheld").map((row) => (row.kind === "message" ? row.message.id : ""))).toEqual([
			"m-a",
			"m-b",
		]);
		expect(scopeCount(snapshot, "unheld")).toBe(2);
	});

	test("opens on the first scope with a row, and on Here when the bus is empty", () => {
		expect(firstScope(board())).toBe("here");
		expect(firstScope(board({ messages: [message("m-a", 1)] }))).toBe("mail");
		expect(
			firstScope(
				board({
					status: status({ sessions: [session("peer", "sam")] }),
				}),
			),
		).toBe("here");
		expect(
			firstScope(
				board({
					status: status({ unaccounted: { messages: [unaccountedAt("m-a", 1)], count: 1 } }),
				}),
			),
		).toBe("unheld");
	});

	test("attention segments name a solo bus, skipped start steps and a wake watch only", () => {
		expect(attentionSegments(undefined)).toEqual([]);
		expect(attentionSegments(board({ status: status({ onBus: false, degraded: ["no host identity"] }) }))).toEqual([
			{ text: "not on the bus", color: "warn" },
			{ text: "no host identity", color: "warn" },
		]);
		const watching = attentionSegments(board({ status: status({ watching: { armed: true, wake: true } }) }));
		expect(watching).toHaveLength(1);
		const first = watching[0];
		expect(typeof first === "string" ? first : (first?.text ?? "")).toContain("you: ");
	});
});
