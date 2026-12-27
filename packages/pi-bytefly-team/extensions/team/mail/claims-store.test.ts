/**
 * A claim file this build cannot read is left where it is, never deleted and republished over;
 * a batch that meets one gives back every claim it published earlier.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { createClaimsStore, type ClaimsStore } from "./claims-store.ts";

describe("the claims store and unreadable claim files", () => {
	let dir = "";
	let store: ClaimsStore;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-claims-"));
		store = createClaimsStore(dir, "host-1", () => import("../session/records.ts"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	function seedCorrupt(path: string, body = "{ broken"): string {
		const file = busPaths(dir).claimOf(path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, body, "utf-8");
		return file;
	}

	test("refuses to claim over an unreadable file and leaves its bytes in place", async () => {
		const file = seedCorrupt("src/api");
		await expect(store.claimAll(["src/api"], "owner-1", "alice", 1)).rejects.toThrow("src/api");
		expect(readFileSync(file, "utf-8")).toBe("{ broken");
		// A release cannot prove the file is this owner's either, so it stays untouched too.
		expect(await store.release("src/api", "owner-1")).toBe(false);
		expect(readFileSync(file, "utf-8")).toBe("{ broken");
		expect(await store.claims()).toEqual([]);
	});

	test("rolls back the claims a batch published before it met an unreadable file", async () => {
		const corrupt = seedCorrupt("src/b");
		await expect(store.claimAll(["src/a", "src/b"], "owner-1", "alice", 1)).rejects.toThrow("src/b");
		expect(existsSync(busPaths(dir).claimOf("src/a"))).toBe(false);
		expect(readFileSync(corrupt, "utf-8")).toBe("{ broken");
		expect(readdirSync(busPaths(dir).claims)).toEqual([basename(corrupt)]);
	});

	test("still claims and releases a readable path normally", async () => {
		const claimed = await store.claimAll(["src/a"], "owner-1", "alice", 1);
		expect(claimed).toEqual({ claimed: ["src/a"], conflicts: [] });
		expect(await store.release("src/a", "owner-1")).toBe(true);
		expect(existsSync(busPaths(dir).claimOf("src/a"))).toBe(false);
	});
});
