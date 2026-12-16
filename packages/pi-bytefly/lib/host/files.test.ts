/**
 * The one atomic write: the text primitive, its temp name, and the JSON face over both.
 *
 * A document arrives by rename, and the mode rides on the temp file it publishes.
 */

import { mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describe, expect, test } from "bun:test";
import { tempDir } from "../../../../test/helpers/env.ts";
import {
	tempPathFor,
	writeJsonFile,
	writeTextAtomic,
	dropIfEmpty,
	listJson,
	publishNew,
	readJsonAs,
	writeJsonAtomic,
	fileStamp,
	sameStamp,
} from "./files.ts";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { writeConfigFile } from "./config.ts";
import { DIR_MODE, FILE_MODE } from "./files.ts";
describe("writeTextAtomic", () => {
	function newPath(): string {
		return join(tempDir("atomic-write-"), "notes.md");
	}

	test("replaces the file's text in one rename", () => {
		const path = newPath();
		writeTextAtomic(path, "- one\n");
		writeTextAtomic(path, "- two\n");

		expect(readFileSync(path, "utf-8")).toBe("- two\n");
		expect(readdirSync(dirname(path))).toEqual(["notes.md"]);
	});

	test("gives every write its own temp name, which is what two sessions need", () => {
		const path = newPath();
		const first = tempPathFor(path);
		const second = tempPathFor(path);

		// One writer truncating the other's temp is the failure: the pid keeps processes apart
		// and the random suffix keeps two writes in one process apart.
		expect(first).not.toBe(second);
		expect(first).toContain(`.${process.pid}.`);
		expect(first.endsWith(".tmp")).toBe(true);
	});

	test("hides the name when the directory is one a person lists", () => {
		const path = join(newPath(), "2026-10-08-1530-a-plan.md");
		const visible = tempPathFor(path);
		const hidden = tempPathFor(path, { hidden: true });

		// A mid-write temp in the plans directory is a dotfile, so a plain `ls` does not show the
		// half-written file beside the plan; the extension is what actually keeps it out of a plan
		// reader, and `lib/record/plans/paths.test.ts` holds that half.
		expect(basename(hidden).startsWith(".")).toBe(true);
		expect(basename(hidden)).toContain(".md.");
		expect(basename(visible).startsWith(".")).toBe(false);
		expect(dirname(hidden)).toBe(dirname(path));
		expect(dirname(visible)).toBe(dirname(path));
		// The pid stays in both: hidden is about who sees it, not about who may collide.
		expect(hidden).toContain(`.${process.pid}.`);
		expect(hidden.endsWith(".tmp")).toBe(true);
	});

	test.skipIf(process.platform === "win32")("publishes at the mode it was given", () => {
		const path = newPath();
		// A wider file is narrowed: the mode is on the temp, so the rename is what makes it
		// private, and it survives a umask narrowed far enough to strip the create's bits.
		writeTextAtomic(path, "- open\n");
		writeTextAtomic(path, "- closed\n", { mode: 0o600 });

		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	test.skipIf(process.platform === "win32")(
		"creates a store's parent owner-only, and narrows one already there",
		() => {
			const dir = join(tempDir("atomic-store-"), "board");
			// The install from before the policy: a directory a umask made group- and world-readable.
			mkdirSync(dir, { recursive: true, mode: 0o755 });
			expect(statSync(dir).mode & 0o777).toBe(0o755);

			writeTextAtomic(join(dir, "card.json"), "{}\n", { mode: FILE_MODE, dirMode: DIR_MODE });

			// No sweep and no upgrade step: the mode is re-stated by the write that needed the store.
			expect(statSync(dir).mode & 0o777).toBe(DIR_MODE);
			expect(statSync(join(dir, "card.json")).mode & 0o777).toBe(FILE_MODE);
		},
	);

	test.skipIf(process.platform === "win32")("leaves a parent it was not asked to narrow as the umask made it", () => {
		// A config document's project `.pi` is not a store: the shared writer must not decide that
		// for it, which is why the directory mode is an option and not the default.
		const root = tempDir("atomic-open-");
		const control = join(root, "control");
		mkdirSync(control);
		writeTextAtomic(join(root, ".pi", "bytefly.json"), "{}");

		expect(statSync(join(root, ".pi")).mode & 0o777).toBe(statSync(control).mode & 0o777);
	});

	test.skipIf(process.platform === "win32")("keeps a config document's project directory as wide as it was", () => {
		// The regression guard for the leak this closed: `writeConfigFile` is the shared writer's
		// other caller — `scripts/migrate-config.ts` and the worktree registry go through it — and a
		// project `.pi` is a directory in a repository, not a store, so the private policy must not
		// reach it by default.
		const root = tempDir("config-parent-");
		const control = join(root, "control");
		mkdirSync(control);

		writeConfigFile(join(root, CONFIG_DIR_NAME, "bytefly.json"), { version: 1 });

		expect(statSync(join(root, CONFIG_DIR_NAME)).mode & 0o777).toBe(statSync(control).mode & 0o777);
	});

	test("takes its temp with it when the rename fails", () => {
		const path = newPath();
		mkdirSync(path);

		expect(() => writeTextAtomic(path, "- lost\n")).toThrow();
		expect(readdirSync(dirname(path))).toEqual(["notes.md"]);
	});
});

describe("writeJsonFile", () => {
	function newPath(): string {
		return join(tempDir("json-file-"), "document.json");
	}

	test("writes the document indented and newline-terminated", () => {
		const path = newPath();
		writeJsonFile(path, { a: 1 });
		expect(readFileSync(path, "utf-8")).toBe('{\n  "a": 1\n}\n');
	});

	test("creates the parent directory", () => {
		const dir = tempDir("json-file-nested-");
		const path = join(dir, "a", "b", "document.json");
		writeJsonFile(path, { ok: true });
		expect(readdirSync(join(dir, "a", "b"))).toEqual(["document.json"]);
	});

	test("leaves no temp file behind when it replaces a document", () => {
		const path = newPath();
		writeJsonFile(path, { a: 1 });
		writeJsonFile(path, { a: 2 });
		expect(readdirSync(dirname(path))).toEqual(["document.json"]);
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ a: 2 });
	});

	test("replaces a corrupt file", () => {
		const path = newPath();
		writeFileSync(path, "{ broken", "utf-8");
		writeJsonFile(path, { a: 1 });
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ a: 1 });
	});

	test.skipIf(process.platform === "win32")("applies the mode to the file the rename publishes", () => {
		const path = newPath();
		writeJsonFile(path, { secret: true }, { mode: 0o600 });
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	test.skipIf(process.platform === "win32")("a mode write narrows a file that was written without one", () => {
		const path = newPath();
		writeJsonFile(path, { secret: false });
		writeJsonFile(path, { secret: true }, { mode: 0o600 });
		// The mode is on the temp, so the rename is what makes the file private: no
		// window where the new document is readable at the old mode. Windows reports one
		// mode for every file, so the assertion is a POSIX one.
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	test("keeps the previous document when the new one cannot be serialized", () => {
		const path = newPath();
		writeJsonFile(path, { a: 1 });
		// A value whose serializer refuses stands in for a write that never reaches the
		// rename: nothing is published, and nothing is left behind.
		const unserializable = { a: 2, added: 1n };
		expect(() => writeJsonFile(path, unserializable)).toThrow();
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ a: 1 });
		expect(readdirSync(dirname(path))).toEqual(["document.json"]);
	});

	test("refuses a value JSON has no form for", () => {
		const path = newPath();
		// `JSON.stringify(undefined)` is `undefined`, so an unchecked write puts the five
		// letters in the file and the next read loads an empty document.
		expect(() => writeJsonFile(path, undefined)).toThrow(TypeError);
		expect(readdirSync(dirname(path))).toEqual([]);
	});

	test("takes its temp with it when the rename fails", () => {
		const path = newPath();
		// A directory at the target is a rename every platform refuses, with the temp already
		// written: the failure must not leave the next write a name to reuse.
		mkdirSync(path);
		expect(() => writeJsonFile(path, { a: 1 })).toThrow();
		expect(readdirSync(dirname(path))).toEqual(["document.json"]);
	});
});

/** A scratch directory to publish documents into, laid out as a store would. */
function docDir(): string {
	const dir = join(tempDir("json-documents-"), "bus");
	mkdirSync(dir, { recursive: true });
	return dir;
}

describe("listJson", () => {
	test("lists the documents in order, and nothing else", async () => {
		const dir = tempDir("pi-bus-list-");
		writeFileSync(join(dir, "b.json"), "{}");
		writeFileSync(join(dir, "a.json"), "{}");
		writeFileSync(join(dir, "a.json.tmp"), "{}");
		expect(await listJson(dir)).toEqual(["a.json", "b.json"]);
	});

	test("a directory that is not there holds none", async () => {
		expect(await listJson(join(tempDir("pi-bus-absent-"), "nothing"))).toEqual([]);
	});
});

describe("readJsonAs", () => {
	const isPoint = (value: unknown): value is { x: number } =>
		typeof value === "object" && value !== null && typeof (value as { x?: unknown }).x === "number";

	test("returns the document its guard accepts", () => {
		const path = join(docDir(), "point.json");
		writeFileSync(path, JSON.stringify({ x: 1 }));
		expect(readJsonAs(path, isPoint)).toEqual({ x: 1 });
	});

	test("a document the guard refuses, or one that is not there, is undefined", () => {
		const dir = docDir();
		const wrong = join(dir, "wrong.json");
		writeFileSync(wrong, JSON.stringify({ y: 1 }));
		expect(readJsonAs(wrong, isPoint)).toBeUndefined();
		expect(readJsonAs(join(dir, "absent.json"), isPoint)).toBeUndefined();
	});
});

describe("writeJsonAtomic", () => {
	test("creates its parents and replaces what is there, whole", async () => {
		const path = join(docDir(), "deep/deeper/doc.json");
		await writeJsonAtomic(path, { n: 1 });
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ n: 1 });
		await writeJsonAtomic(path, { n: 2 });
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ n: 2 });
	});

	test("publishes through a temp that is gone afterwards", async () => {
		const dir = docDir();
		await writeJsonAtomic(join(dir, "doc.json"), { n: 1 });
		expect(readdirSync(dir)).toEqual(["doc.json"]);
	});

	test("ends the document with a newline, as every other writer here does", async () => {
		const path = join(docDir(), "doc.json");
		await writeJsonAtomic(path, { n: 1 });
		expect(readFileSync(path, "utf-8").endsWith("}\n")).toBe(true);
	});
});

describe("publishNew", () => {
	test("creates a document once and refuses the second create", async () => {
		const path = join(docDir(), "claim.json");
		expect(await publishNew(path, { owner: "s-1" })).toBe(true);
		expect(await publishNew(path, { owner: "s-2" })).toBe(false);
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({ owner: "s-1" });
	});

	test("leaves no temp behind, whether it published or lost", async () => {
		const dir = docDir();
		const path = join(dir, "claim.json");
		await publishNew(path, { owner: "s-1" });
		await publishNew(path, { owner: "s-2" });
		expect(readdirSync(dir)).toEqual(["claim.json"]);
	});

	test("creates the directory it publishes into", async () => {
		const dir = join(docDir(), "claims/deep");
		expect(await publishNew(join(dir, "claim.json"), { owner: "s-1" })).toBe(true);
		expect(statSync(dir).isDirectory()).toBe(true);
	});
});

describe("dropIfEmpty", () => {
	test("removes a directory holding nothing", async () => {
		const dir = join(docDir(), "inbox/one");
		mkdirSync(dir, { recursive: true });
		await dropIfEmpty(dir);
		expect(() => statSync(dir)).toThrow();
	});

	test("keeps one that holds a file, and one that is not there", async () => {
		const dir = join(docDir(), "inbox/two");
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "m.json"), "{}");
		await dropIfEmpty(dir);
		expect(readdirSync(dir)).toEqual(["m.json"]);
		await dropIfEmpty(join(docDir(), "inbox/absent"));
	});
});

describe("fileStamp", () => {
	test("is undefined for a file that is not there", () => {
		expect(fileStamp(join(tempDir("file-stamp-"), "notes.md"))).toBeUndefined();
	});

	test("carries the file's size and moves when the content does", () => {
		const path = join(tempDir("file-stamp-"), "notes.md");
		writeFileSync(path, "- one\n");
		const first = fileStamp(path);
		expect(first?.size).toBe(Buffer.byteLength("- one\n"));

		writeFileSync(path, "- one\n- two\n");
		expect(sameStamp(fileStamp(path), first)).toBe(false);
	});

	test("sees a rewrite that keeps the file's length", () => {
		// The stamp is the write time and not a size: an in-place edit of the same length is a
		// different document, and a size check would keep reading the stale one. The write time is the
		// filesystem's to record, and two writes cannot be made to land in different clock ticks without
		// a sleep the tree bans — so the case states the second document's write time, as
		// `extensions/team/card/record-lock.test.ts` does, and keeps the length equal.
		const path = join(tempDir("file-stamp-"), "notes.md");
		writeFileSync(path, "- one\n");
		const first = fileStamp(path);
		writeFileSync(path, "- two\n");
		utimesSync(path, 0, 0);
		expect(sameStamp(fileStamp(path), first)).toBe(false);
	});

	test("treats two absences as the same state", () => {
		// A document nobody has written yet must not be re-read on every call.
		expect(sameStamp(undefined, undefined)).toBe(true);
		expect(sameStamp({ mtimeNs: 1n, size: 1 }, undefined)).toBe(false);
		expect(sameStamp({ mtimeNs: 1n, size: 1 }, { mtimeNs: 1n, size: 1 })).toBe(true);
		expect(sameStamp({ mtimeNs: 1n, size: 1 }, { mtimeNs: 1n, size: 2 })).toBe(false);
	});

	test("reads the stamp in nanoseconds, not milliseconds", () => {
		expect(sameStamp({ mtimeNs: 1_000_000n, size: 4 }, { mtimeNs: 1_000_001n, size: 4 })).toBe(false);
		expect(sameStamp({ mtimeNs: 999_999n, size: 4 }, { mtimeNs: 1_000_000n, size: 4 })).toBe(false);
	});
});
