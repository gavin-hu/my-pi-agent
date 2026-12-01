/**
 * The retired names: what a board keeps of a person's decision, and every way it is refused.
 *
 * A temp directory per case and the board lock taken for real — the lock is what keeps two verbs from
 * half-writing one set, so a case that stubbed it would prove the wrong thing. The rival window is
 * `afterWrite`, the one instant no local lock orders.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { asTeamNames, liftName, readNames, retireName, TEAM_FILE, type TeamFile } from "./team-retired.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-team-retired-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;

/** One board directory of this case's own, with the lock beside it as the product files it. */
function board(name: string): TeamFile {
	const dir = join(ROOT, name);
	mkdirSync(dir, { recursive: true });
	return { dir, lockDir: join(ROOT, `${name}-presence`), now: NOW };
}

/** The record as the file holds it, untrusted, for cases about what is actually on disk. */
function onDisk(file: TeamFile): unknown {
	return JSON.parse(readFileSync(join(file.dir, TEAM_FILE), "utf-8"));
}

/** A decision as the verbs take it, so one case states only what it is about. */
function decision(file: TeamFile, label: string, worn: readonly string[] = []) {
	return { ...file, label, why: "left the project", ask: "gavin", worn };
}

describe("the record", () => {
	test("a board that never retired a name has no record, which is not an empty one", async () => {
		expect(await readNames(join(ROOT, "empty"))).toEqual({ kind: "none" });
	});

	test("refuses a record this build cannot read, rather than reading it as nothing retired", async () => {
		const file = board("debris");
		writeFileSync(join(file.dir, TEAM_FILE), "not json");
		expect((await readNames(file.dir)).kind).toBe("unreadable");
		writeFileSync(join(file.dir, TEAM_FILE), JSON.stringify({ v: 99, retired: {} }));
		expect((await readNames(file.dir)).kind).toBe("unreadable");
		writeFileSync(join(file.dir, TEAM_FILE), JSON.stringify({ v: 1, retired: { tom: { why: "x" } } }));
		expect((await readNames(file.dir)).kind).toBe("unreadable");
	});

	test("narrows a whole record, and refuses one entry without its three facts", () => {
		expect(asTeamNames({ v: 1, retired: { tom: { why: "w", ask: "a", at: 1 } } })).toEqual({
			v: 1,
			retired: { tom: { why: "w", ask: "a", at: 1 } },
		});
		expect(asTeamNames({ v: 1, retired: {} })).toEqual({ v: 1, retired: {} });
		expect(asTeamNames({ v: 1, retired: [] })).toBeUndefined();
		expect(asTeamNames({ v: 1, retired: { tom: { why: "w", ask: "a" } } })).toBeUndefined();
	});
});

describe("retiring a name", () => {
	test("writes the reason, the person to ask and the moment, keyed without case", async () => {
		const file = board("retire");
		expect(await retireName(decision(file, "Tom"))).toEqual({
			ok: true,
			names: { v: 1, retired: { tom: { why: "left the project", ask: "gavin", at: NOW } } },
		});
		expect(onDisk(file)).toEqual({ v: 1, retired: { tom: { why: "left the project", ask: "gavin", at: NOW } } });
		expect(await readNames(file.dir)).toEqual({
			kind: "names",
			names: { v: 1, retired: { tom: { why: "left the project", ask: "gavin", at: NOW } } },
		});
	});

	test("is refused for a name a live session wears, which has to exit first", async () => {
		const file = board("worn");
		expect(await retireName(decision(file, "tom", ["TOM"]))).toEqual({
			ok: false,
			error: '"tom" is worn by a live session, so it has to exit first.',
		});
	});

	test("is refused twice, so a person's first reason is not quietly replaced", async () => {
		const file = board("twice");
		await retireName(decision(file, "tom"));
		expect(await retireName({ ...decision(file, "tom"), why: "another reason" })).toEqual({
			ok: false,
			error: '"tom" is already retired.',
		});
	});

	test("keeps the other names when one is retired", async () => {
		const file = board("two-names");
		await retireName(decision(file, "tom"));
		await retireName({ ...decision(file, "sam"), why: "moved teams", ask: "ada" });
		expect(onDisk(file)).toEqual({
			v: 1,
			retired: {
				tom: { why: "left the project", ask: "gavin", at: NOW },
				sam: { why: "moved teams", ask: "ada", at: NOW },
			},
		});
	});

	test("is not written when another session renamed over the record in the same instant", async () => {
		const file: TeamFile = {
			...board("rival"),
			afterWrite: async (path) => {
				writeFileSync(path, JSON.stringify({ v: 1, retired: { sam: { why: "theirs", ask: "them", at: 2 } } }));
			},
		};
		const written = await retireName(decision(file, "tom"));
		expect(written.ok).toBe(false);
		// The rival's record is the one on disk: this write was refused, not forced over it.
		expect(onDisk(file)).toEqual({ v: 1, retired: { sam: { why: "theirs", ask: "them", at: 2 } } });
	});

	test("writes nothing over a record it cannot read", async () => {
		const file = board("debris-verb");
		writeFileSync(join(file.dir, TEAM_FILE), "not json");
		const written = await retireName(decision(file, "tom"));
		expect(written.ok).toBe(false);
		expect(readFileSync(join(file.dir, TEAM_FILE), "utf-8")).toBe("not json");
	});
});

describe("lifting a retirement", () => {
	test("frees the name and leaves the others", async () => {
		const file = board("lift");
		await retireName(decision(file, "tom"));
		await retireName({ ...decision(file, "sam"), why: "moved teams", ask: "ada" });
		expect(await liftName({ ...file, label: "Tom" })).toEqual({
			ok: true,
			names: { v: 1, retired: { sam: { why: "moved teams", ask: "ada", at: NOW } } },
		});
	});

	test("is refused for a name nobody retired", async () => {
		expect(await liftName({ ...board("lift-none"), label: "tom" })).toEqual({
			ok: false,
			error: 'there is no retirement for "tom".',
		});
	});
});
