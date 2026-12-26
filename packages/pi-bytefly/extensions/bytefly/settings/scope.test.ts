/**
 * The remembered write scope: the record's path, a round trip, and the
 * best-effort rule that a missing, malformed or unwritable record reads as
 * "nothing remembered".
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openingScope, readScope, SCOPE_RECORD_FILE, scopeRecordPath, writeScope } from "./scope.ts";

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "bytefly-scope-"));
	roots.push(dir);
	return dir;
}

describe("the opening scope", () => {
	test("prefers trust, then the remembered scope, then Project", () => {
		expect(openingScope(undefined, true)).toBe("project");
		expect(openingScope("global", true)).toBe("global");
		expect(openingScope("project", true)).toBe("project");
		expect(openingScope("project", false)).toBe("global");
		expect(openingScope(undefined, false)).toBe("global");
	});
});

describe("the scope record", () => {
	test("lives under the agent dir's bytefly directory", () => {
		expect(scopeRecordPath("/agent")).toBe(join("/agent", "bytefly", SCOPE_RECORD_FILE));
	});

	test("round-trips a written scope and answers undefined when absent", () => {
		const agentDir = tempDir();
		expect(readScope(agentDir)).toBeUndefined();
		writeScope(agentDir, "project");
		expect(readScope(agentDir)).toBe("project");
		writeScope(agentDir, "global");
		expect(readScope(agentDir)).toBe("global");
	});

	test("reads a malformed record or another value as undefined", () => {
		const agentDir = tempDir();
		mkdirSync(join(agentDir, "bytefly"), { recursive: true });
		writeFileSync(scopeRecordPath(agentDir), "{ not json");
		expect(readScope(agentDir)).toBeUndefined();
		writeFileSync(scopeRecordPath(agentDir), JSON.stringify({ scope: "elsewhere" }));
		expect(readScope(agentDir)).toBeUndefined();
		writeFileSync(scopeRecordPath(agentDir), JSON.stringify({}));
		expect(readScope(agentDir)).toBeUndefined();
	});

	test("an unwritable record fails quietly", () => {
		const agentDir = tempDir();
		// A file where the directory should be makes the write fail; nothing throws.
		writeFileSync(join(agentDir, "bytefly"), "not a directory");
		expect(() => writeScope(agentDir, "project")).not.toThrow();
		expect(readScope(agentDir)).toBeUndefined();
	});
});
