/**
 * The temp sweep touches only the writer's own temp names: a record and a bare marker in the same
 * directory stay, whatever their age.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropStaleTemps } from "./temps.ts";

describe("dropStaleTemps", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-temps-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("removes old writer temps and leaves records and markers alone", async () => {
		const old = new Date(0);
		for (const name of ["record.json", "unheld", ".tmp-123-abcd", "record.json.123.abcd.tmp", "page.json.tmp-1-abcd"]) {
			const path = join(dir, name);
			writeFileSync(path, "x");
			utimesSync(path, old, old);
		}
		const fresh = join(dir, ".tmp-456-ef01");
		writeFileSync(fresh, "x");
		await dropStaleTemps(dir);
		expect(existsSync(join(dir, "record.json"))).toBe(true);
		expect(existsSync(join(dir, "unheld"))).toBe(true);
		expect(existsSync(join(dir, ".tmp-123-abcd"))).toBe(false);
		expect(existsSync(join(dir, "record.json.123.abcd.tmp"))).toBe(false);
		expect(existsSync(join(dir, "page.json.tmp-1-abcd"))).toBe(false);
		expect(existsSync(fresh)).toBe(true);
	});
});
