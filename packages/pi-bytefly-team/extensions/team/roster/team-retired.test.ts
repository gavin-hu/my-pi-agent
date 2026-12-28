/** The locked retirement write: one decision, one verified record, and every refusal. */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { readNames, retireName, type TeamFile } from "./team-retired.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-team-retired-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;

function board(name: string): TeamFile {
	return { dir: join(ROOT, name), lockDir: join(ROOT, `${name}-presence`), now: NOW };
}

describe("retiring a name", () => {
	test("writes one retirement and reads it back", async () => {
		const file = board("write");
		const written = await retireName({ ...file, label: "tom", why: "left", ask: "gavin", worn: [] });
		expect(written.ok).toBe(true);
		expect(await readNames(file.dir)).toEqual({
			kind: "names",
			names: { v: 1, retired: { tom: { why: "left", ask: "gavin", at: NOW } } },
		});
	});

	test("refuses a name already retired or worn by a live session", async () => {
		const file = board("decisions");
		await retireName({ ...file, label: "tom", why: "left", ask: "gavin", worn: [] });
		const again = await retireName({ ...file, label: "Tom", why: "again", ask: "gavin", worn: [] });
		expect(again.ok).toBe(false);
		const worn = await retireName({ ...file, label: "sam", why: "left", ask: "gavin", worn: ["Sam"] });
		expect(worn.ok).toBe(false);
	});

	test("refuses a record it cannot read rather than repairing it", async () => {
		const file = board("unreadable");
		await retireName({ ...file, label: "tom", why: "left", ask: "gavin", worn: [] });
		writeFileSync(join(file.dir, "team.json"), "{not json");
		const refused = await retireName({ ...file, label: "sam", why: "left", ask: "gavin", worn: [] });
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error).toContain("cannot be read");
	});

	test("answers a conflict when a rival overwrites the record before the read back", async () => {
		const file = board("rival");
		const refused = await retireName({
			...file,
			label: "tom",
			why: "left",
			ask: "gavin",
			worn: [],
			afterWrite: async (path) => {
				writeFileSync(path, JSON.stringify({ v: 1, retired: {} }, null, "\t"));
			},
		});
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error).toContain("another session wrote");
		expect(JSON.parse(readFileSync(join(file.dir, "team.json"), "utf-8"))).toEqual({ v: 1, retired: {} });
	});
});
