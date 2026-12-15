/**
 * The one root, and the four roots it is adopted from.
 *
 * Names only, so the cases are about spelling: a directory the round writes is named once here,
 * the counter sits after the pile it counts, and an older build's root is still asked for even
 * when the newest one answers.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { teamDirFor, teamPaths, adoptionSources } from "./root.ts";

describe("teamPaths", () => {
	test("names every directory and loose file the round keeps, under one root", () => {
		const dir = join("/agent", "repos", "abc", "team");
		const paths = teamPaths(dir);
		expect(paths.dir).toBe(dir);
		expect(paths.cards).toBe(join(dir, "cards"));
		expect(paths.ended).toBe(join(dir, "ended"));
		expect(paths.archive).toBe(join(dir, "archive"));
		expect(paths.members).toBe(join(dir, "members"));
		expect(paths.mail).toBe(join(dir, "mail"));
		expect(paths.human).toBe(join(dir, "human"));
		expect(paths.claims).toBe(join(dir, "claims"));
		expect(paths.hosts).toBe(join(dir, "hosts"));
		// The four files keep the names the two stores gave them: only the root moved.
		expect(paths.nextId).toBe(join(dir, "next-id.json"));
		expect(paths.seat).toBe(join(dir, "seat.json"));
		expect(paths.team).toBe(join(dir, "team.json"));
		expect(paths.page).toBe(join(dir, "page.json"));
	});

	test("files a repository's root by its shared id, never by a checkout's path", () => {
		expect(teamDirFor("/agent", "5f3c8a1b2d4e")).toBe(join("/agent", "repos", "5f3c8a1b2d4e", "team"));
	});
});

describe("adoptionSources", () => {
	const sources = adoptionSources({ agentDir: "/agent", id: "abc", key: "0123456789ab" });

	test("asks the newer layout first, so a moved store keeps the state it moved there", () => {
		expect(sources.map((source) => source.from)).toEqual([
			join("/agent", "repos", "abc", "board"),
			join("/agent", "board", "0123456789ab"),
			join("/agent", "repos", "abc", "session-bus"),
			join("/agent", "session-bus", "0123456789ab"),
		]);
	});

	test("carries the counter after the pile it counts", () => {
		// The order is the dependency `adoptStoreDir` stops on: a counter that crosses without its
		// cards reissues ids, so `next-id.json` may never be reached before `cards/` has landed.
		const board = sources[0]?.entries ?? [];
		expect(board.indexOf("next-id.json")).toBeGreaterThan(board.indexOf("cards"));
		expect(board).toContain("seat.json");
		expect(board).toContain("team.json");
	});

	test("names the bus's four entries, and the two directories the move renames", () => {
		expect(sources[2]?.entries).toEqual([
			{ from: "sessions", to: "members" },
			{ from: "inbox", to: "mail" },
			"claims",
			"hosts",
		]);
		expect(sources[3]?.entries).toEqual(sources[2]?.entries);
	});
});
