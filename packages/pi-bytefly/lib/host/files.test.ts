/**
 * The shared document boundary: what counts as absent versus unreadable, the read cap, and the
 * private directory every async store writer narrows as it publishes.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	statSync,
	symlinkSync,
	truncateSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	FILE_MODE,
	MAX_DOCUMENT_BYTES,
	listJson,
	publishNew,
	readJsonResult,
	replaceJson,
	tightenMode,
	writeJsonAtomic,
	writeTextAtomic,
} from "./files.ts";

describe("readJsonResult", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-files-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("a missing path and a non-directory parent are absent", () => {
		expect(readJsonResult(join(dir, "missing.json"))).toEqual({ state: "absent" });
		const file = join(dir, "plain");
		writeFileSync(file, "not a directory");
		expect(readJsonResult(join(file, "nest.json"))).toEqual({ state: "absent" });
	});

	test("an object parses, and malformed bytes or a non-object are errors", () => {
		const good = join(dir, "good.json");
		writeFileSync(good, '{"a":1}');
		expect(readJsonResult(good)).toEqual({ state: "ok", value: { a: 1 } });
		const broken = join(dir, "broken.json");
		writeFileSync(broken, "{ broken");
		expect(readJsonResult(broken).state).toBe("error");
		const list = join(dir, "list.json");
		writeFileSync(list, "[1,2]");
		expect(readJsonResult(list)).toEqual({ state: "error", error: "expected a JSON object at the top level" });
	});

	test("a document past the read cap is an error, not a read", () => {
		const big = join(dir, "big.json");
		writeFileSync(big, "");
		truncateSync(big, MAX_DOCUMENT_BYTES + 1);
		const result = readJsonResult(big);
		expect(result.state).toBe("error");
		expect(result.state === "error" ? result.error : "").toContain(`${MAX_DOCUMENT_BYTES}-byte`);
	});

	test.skipIf(process.platform === "win32")("a path stat cannot follow is an error, not absent", () => {
		const loop = join(dir, "loop.json");
		symlinkSync(loop, loop);
		expect(readJsonResult(loop).state).toBe("error");
	});
});

describe("listJson", () => {
	let dir = "";
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-files-list-"));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("keeps a missing directory empty and surfaces an unreadable one", async () => {
		expect(await listJson(join(dir, "missing"))).toEqual([]);
		if (process.platform === "win32") return;
		const locked = join(dir, "locked");
		mkdirSync(locked);
		chmodSync(locked, 0o000);
		try {
			await expect(listJson(locked)).rejects.toThrow();
		} finally {
			chmodSync(locked, 0o700);
		}
	});
});

describe("writeTextAtomic", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-files-text-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("writes a hidden temp name with the requested mode and leaves no temp", () => {
		const path = join(dir, "plan.md");
		writeTextAtomic(path, "content", { mode: FILE_MODE, hidden: true });
		if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(FILE_MODE);
		expect(readdirSync(dir)).toEqual(["plan.md"]);
	});

	test.skipIf(process.platform === "win32")("skips mode tightening where the platform has no mode bits", () => {
		const path = join(dir, "wide.txt");
		writeFileSync(path, "content");
		chmodSync(path, 0o644);
		tightenMode(path, FILE_MODE, "win32");
		expect(statSync(path).mode & 0o777).toBe(0o644);
	});
});

describe("async document writers", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-files-write-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test.skipIf(process.platform === "win32")(
		"a write narrows an existing wide directory and leaves no temp",
		async () => {
			const wide = join(dir, "store");
			const path = join(wide, "doc.json");
			await writeJsonAtomic(path, { a: 1 });
			chmodSync(wide, 0o755);
			await writeJsonAtomic(path, { a: 2 });
			expect(statSync(wide).mode & 0o777).toBe(0o700);
			expect(statSync(path).mode & 0o777).toBe(0o600);
			expect(readdirSync(wide)).toEqual(["doc.json"]);
		},
	);

	test("publishNew claims a name once, keeps the first bytes, and removes its temp", async () => {
		const path = join(dir, "claim.json");
		expect(await publishNew(path, { owner: "one" })).toBe(true);
		expect(await publishNew(path, { owner: "two" })).toBe(false);
		expect(readJsonResult(path)).toEqual({ state: "ok", value: { owner: "one" } });
		expect(readdirSync(dir)).toEqual(["claim.json"]);
	});

	test("replaceJson publishes whole and leaves no temp", async () => {
		const path = join(dir, "doc.json");
		await writeJsonAtomic(path, { a: 1 });
		await replaceJson(path, { a: 2 });
		expect(readJsonResult(path)).toEqual({ state: "ok", value: { a: 2 } });
		expect(readdirSync(dir)).toEqual(["doc.json"]);
	});
});
