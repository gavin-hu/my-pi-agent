import { describe, expect, test } from "bun:test";
import { toWatchStructured } from "./result.ts";
import type { WatchRecord } from "./types.ts";

const record: WatchRecord = {
	id: "w1",
	label: "errors",
	source: { kind: "file", path: "/tmp/app.log" },
	pattern: "error",
	exclude: ["warn"],
	caseSensitive: false,
	wake: true,
	fromStart: false,
	status: "running",
	startedAt: 1000,
	linesRead: 12,
	matchCount: 2,
	lastMatchAt: 1500,
};

describe("watch structuredContent", () => {
	test("mirrors a watcher record and its source", () => {
		expect(toWatchStructured({ action: "add", watch: record })).toEqual({
			action: "add",
			watch: {
				id: "w1",
				label: "errors",
				source: { kind: "file", path: "/tmp/app.log" },
				pattern: "error",
				exclude: ["warn"],
				caseSensitive: false,
				wake: true,
				fromStart: false,
				status: "running",
				startedAt: 1000,
				linesRead: 12,
				matchCount: 2,
				lastMatchAt: 1500,
			},
		});
	});

	test("mirrors list, matches, logs and clear details", () => {
		expect(toWatchStructured({ action: "list", watches: [record] })).toEqual({
			action: "list",
			watches: [expect.objectContaining({ id: "w1" })],
		});
		expect(toWatchStructured({ action: "matches", watch: record, matches: "a\nb", truncated: false })).toEqual({
			action: "matches",
			watch: expect.objectContaining({ id: "w1" }),
			matches: "a\nb",
			truncated: false,
		});
		expect(toWatchStructured({ action: "logs", watch: record, logs: "tail", truncated: true })).toEqual({
			action: "logs",
			watch: expect.objectContaining({ id: "w1" }),
			logs: "tail",
			truncated: true,
		});
		expect(toWatchStructured({ action: "clear", cleared: 2, watches: [] })).toEqual({
			action: "clear",
			cleared: 2,
			watches: [],
		});
		expect(toWatchStructured({ action: "logs", error: 'no watcher "w9".' })).toEqual({
			action: "logs",
			error: 'no watcher "w9".',
		});
	});
});
