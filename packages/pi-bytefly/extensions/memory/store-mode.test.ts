/**
 * Who can read a note store: the one property of the file that decides whether a note is the
 * owner's alone. Its own capability suite, beside `store.test.ts`'s transform and pipeline cases.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyAdd, mutateMemoryFile } from "./store.ts";

describe("note store file mode", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-memory-mode-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test.skipIf(process.platform === "win32")("a written store is the user's eyes only", async () => {
		const path = join(dir, "nested", "memory.md");
		await mutateMemoryFile(path, (content) => applyAdd(content, { text: "one" }));
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	test("a store write leaves nothing beside the store", async () => {
		const path = join(dir, "memory.md");
		await mutateMemoryFile(path, (content) => applyAdd(content, { text: "one" }));
		await mutateMemoryFile(path, (content) => applyAdd(content, { text: "two" }));

		// The assertion that would have caught the shared temp: `${path}.tmp` was a second
		// file in this directory for as long as a write took, and two sessions shared it.
		expect(readdirSync(dir)).toEqual(["memory.md"]);
	});

	test.skipIf(process.platform === "win32")("a store left at the umask is tightened, even unchanged", async () => {
		const path = join(dir, "memory.md");
		writeFileSync(path, "- one\n");
		// The umask decides a fresh file's mode, so widening it stands in for the 0644 an
		// older build wrote.
		chmodSync(path, 0o644);
		// The note is already there, so the transform reports no change: the mode is the
		// only thing this write has left to fix.
		const result = await mutateMemoryFile(path, (content) => applyAdd(content, { text: "one" }));
		expect(result.changed).toBe(false);
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});
});
