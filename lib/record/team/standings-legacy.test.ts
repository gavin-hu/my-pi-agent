/**
 * The one upgrade the old name store needed: a person's retirements move, a holder's file does not.
 *
 * A temp board per case, the real board lock, and files written as the old build wrote them — the shape
 * is the thing being read, so a fixture built with a helper would prove the helper.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardDir, boardRoot, dropRoot, FIXTURE_NOW } from "../../../test/helpers/standings-fixture.ts";
import {
	LEGACY_DIR,
	LEGACY_DONE_DIR,
	migrateStandings,
	readLegacy,
} from "../../../lib/record/team/standings-legacy.ts";
import { TEAM_FILE } from "../../../lib/record/team/retirement.ts";

const ROOT = boardRoot("pi-standings-legacy-");
afterAll(() => dropRoot(ROOT));

const NOW = FIXTURE_NOW;

/** One old slot file, as the deleted store wrote it. */
function slot(
	dir: string,
	name: string,
	entry: Record<string, unknown> = { kind: "teammate", holder: { id: `s-${name}`, label: name } },
): void {
	mkdirSync(join(dir, LEGACY_DIR), { recursive: true });
	writeFileSync(
		join(dir, LEGACY_DIR, `${name}.json`),
		`${JSON.stringify({ v: 1, label: name, grants: [], since: 1, lastSeen: NOW, ...entry })}\n`,
	);
}

/** The retirements `team.json` holds after a run. */
function retired(dir: string): unknown {
	return JSON.parse(readFileSync(join(dir, TEAM_FILE), "utf-8")).retired;
}

describe("what the old directory holds", () => {
	test("answers nothing when there is no directory, which is every migrated repository", async () => {
		expect(await readLegacy(join(ROOT, "none"))).toBeUndefined();
	});

	test("separates the retirements from the holder files, and counts what it cannot read", async () => {
		const file = boardDir(ROOT, "read");
		slot(file.dir, "tom", { kind: "retired", retired: { why: "left", ask: "gavin", at: 2 } });
		slot(file.dir, "sam");
		writeFileSync(join(file.dir, LEGACY_DIR, "debris.json"), "not json");
		expect(await readLegacy(file.dir)).toEqual({
			retired: [expect.objectContaining({ label: "tom", why: "left", ask: "gavin" })],
			names: 1,
			unreadable: 1,
		});
	});
});

describe("the migration", () => {
	test("moves every retirement into the team record and drops the holders' names", async () => {
		const file = boardDir(ROOT, "moves");
		slot(file.dir, "tom", { kind: "retired", retired: { why: "left the project", ask: "gavin", at: 2 } });
		slot(file.dir, "sam");
		expect(await migrateStandings(file)).toEqual({ kind: "migrated", retired: ["tom"], names: 1, unreadable: 0 });
		expect(retired(file.dir)).toEqual({ tom: { why: "left the project", ask: "gavin", at: NOW } });
	});

	test("retires the directory, so the second run has nothing to do", async () => {
		const file = boardDir(ROOT, "once");
		slot(file.dir, "tom", { kind: "retired", retired: { why: "left", ask: "gavin", at: 2 } });
		await migrateStandings(file);
		expect(readFileSync(join(file.dir, LEGACY_DONE_DIR, "tom.json"), "utf-8")).toContain("retired");
		expect(await migrateStandings(file)).toEqual({ kind: "none" });
	});

	test("keeps a retirement a person already wrote, rather than failing over it", async () => {
		const file = boardDir(ROOT, "twice");
		slot(file.dir, "tom", { kind: "retired", retired: { why: "left", ask: "gavin", at: 2 } });
		await migrateStandings(file);
		// The same file again, as a run that died before the rename would leave it.
		rmSync(join(file.dir, LEGACY_DONE_DIR), { recursive: true, force: true });
		slot(file.dir, "tom", { kind: "retired", retired: { why: "left", ask: "gavin", at: 2 } });
		expect((await migrateStandings(file)).kind).toBe("migrated");
		expect(retired(file.dir)).toEqual({ tom: { why: "left", ask: "gavin", at: NOW } });
	});

	test("leaves the directory where it is when the team record cannot be written", async () => {
		const file = boardDir(ROOT, "debris");
		slot(file.dir, "tom", { kind: "retired", retired: { why: "left", ask: "gavin", at: 2 } });
		writeFileSync(join(file.dir, TEAM_FILE), "not json");
		const moved = await migrateStandings(file);
		expect(moved.kind).toBe("failed");
		// Not renamed: the retirements have not moved, and a directory that said it was done would lose them.
		expect(readFileSync(join(file.dir, LEGACY_DIR, "tom.json"), "utf-8")).toContain("retired");
	});
});
