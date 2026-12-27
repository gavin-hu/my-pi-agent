import { describe, expect, test } from "bun:test";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import type { Snapshot } from "../types.ts";
import { buildRewindPoints, lastUserEntryId, rewindScopes, userMessagesFromBranch } from "./timeline.ts";

function userEntry(id: string, content: unknown, timestamp = 1_000): SessionEntry {
	return {
		id,
		type: "message",
		timestamp: new Date(timestamp).toISOString(),
		message: { role: "user", content, timestamp },
	} as unknown as SessionEntry;
}

function assistantEntry(id: string): SessionEntry {
	return {
		id,
		type: "message",
		timestamp: new Date(1_000).toISOString(),
		message: { role: "assistant", content: "ok" },
	} as unknown as SessionEntry;
}

function snapshot(id: string, overrides: Partial<Snapshot> = {}): Snapshot {
	return {
		id,
		ref: `refs/pi/rewind/${id}`,
		commit: `commit-${id}`,
		reason: "auto",
		timestamp: 1_000,
		root: "/repo",
		head: "head",
		clean: false,
		includeUntracked: true,
		sessionId: "session-1",
		entryId: "entry-1",
		...overrides,
	};
}

describe("rewind timeline", () => {
	const branch = [
		userEntry("entry-1", "first prompt", 1_000),
		assistantEntry("entry-2"),
		userEntry(
			"entry-3",
			[
				{ type: "text", text: "second prompt" },
				{ type: "image", data: "ignored" },
			],
			2_000,
		),
	];

	test("extracts user prompts in branch order and finds the last anchor", () => {
		const messages = userMessagesFromBranch(branch);
		expect(messages.map((message) => [message.entryId, message.text])).toEqual([
			["entry-1", "first prompt"],
			["entry-3", "second prompt"],
		]);
		expect(lastUserEntryId(branch)).toBe("entry-3");
		expect(lastUserEntryId([assistantEntry("entry-2")])).toBeNull();
	});

	test("pairs each prompt with its earliest matching auto snapshot", () => {
		const snapshots = [
			snapshot("c-late", { entryId: "entry-3", timestamp: 2_500 }),
			snapshot("c-early", { entryId: "entry-3", timestamp: 2_100 }),
			snapshot("c-first", { entryId: "entry-1", timestamp: 1_050 }),
		];
		const points = buildRewindPoints(branch, snapshots, "session-1");
		expect(points.map((point) => [point.entryId, point.snapshot?.id])).toEqual([
			["entry-3", "c-early"],
			["entry-1", "c-first"],
		]);
	});

	test("ignores wake snapshots with no anchor, pre-restore, and other sessions", () => {
		const snapshots = [
			snapshot("c-wake", { entryId: null }),
			snapshot("c-safety", { reason: "pre-restore", entryId: "entry-1" }),
			snapshot("c-other", { sessionId: "session-2", entryId: "entry-1" }),
		];
		const points = buildRewindPoints(branch, snapshots, "session-1");
		expect(points.every((point) => point.snapshot === undefined)).toBe(true);
		expect(points.map((point) => point.entryId)).toEqual(["entry-3", "entry-1"]);
	});

	test("offers code choices only when a snapshot exists", () => {
		expect(rewindScopes({ entryId: "e", prompt: "p", summary: "p", timestamp: 1, snapshot: snapshot("c-1") })).toEqual([
			"both",
			"conversation",
			"code",
		]);
		expect(rewindScopes({ entryId: "e", prompt: "p", summary: "p", timestamp: 1 })).toEqual(["conversation"]);
	});
});
