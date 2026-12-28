/**
 * `/raw` is a download bounded by the page's byte cap and by the size it announced.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "../../config/browse.ts";
import { handleRequest } from "./router.ts";

describe("/raw download cap", () => {
	let root = "";

	beforeEach(() => {
		root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-raw-")));
		writeFileSync(join(root, "small.txt"), "abc");
		writeFileSync(join(root, "big.txt"), "abcdef");
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("answers a file over maxFileBytes with 413 and carries the stat'd size", async () => {
		const ctx = { root, base: "", config: { ...DEFAULT_CONFIG, maxFileBytes: 4 } };
		const headers = { host: "127.0.0.1:4780" };
		const small = await handleRequest(ctx, "GET", "/raw/small.txt", headers);
		expect(small.status).toBe(200);
		expect(small.fileBytes).toBe(3);
		expect(small.headers["Content-Length"]).toBe("3");
		const big = await handleRequest(ctx, "GET", "/raw/big.txt", headers);
		expect(big.status).toBe(413);
		expect(big.body).toContain("4-byte download limit");
	});

	test("keeps its GET and HEAD method rule after the page envelope", async () => {
		const ctx = { root, base: "", config: DEFAULT_CONFIG };
		const refused = await handleRequest(ctx, "POST", "/raw/small.txt", {});
		expect(refused.status).toBe(405);
		const allowed = await handleRequest(ctx, "GET", "/raw/small.txt", {});
		expect(allowed.status).toBe(200);
	});
});
