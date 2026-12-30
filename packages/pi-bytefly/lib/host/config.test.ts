/**
 * Config leaf edits refuse prototype-mutating keys before reading or writing the document.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unsetConfigValueAt, writeConfigValueAt } from "./config.ts";

const dir = mkdtempSync(join(tmpdir(), "pi-config-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("config leaf edits", () => {
	test("refuses a prototype-mutating key path and leaves the file untouched", () => {
		const path = join(dir, "bytefly.json");
		writeConfigValueAt(path, "project", ["check"], "bun run check");
		const before = readFileSync(path, "utf8");
		expect(() => writeConfigValueAt(path, "project", ["__proto__", "polluted"], true)).toThrow(/unsafe key path/);
		expect(() => unsetConfigValueAt(path, "project", ["constructor", "prototype"])).toThrow(/unsafe key path/);
		expect(readFileSync(path, "utf8")).toBe(before);
		expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
	});
});
