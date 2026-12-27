/**
 * The browse file view opens one handle, checks `maxFileBytes` before the image branch, and
 * reads at most `maxFileBytes + 1` bytes even when the file grows after its first stat.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type FileViewOpen, readFileView } from "./list.ts";

function spyOpener(): { opener: FileViewOpen; closes: () => number } {
	let closes = 0;
	const opener: FileViewOpen = async (path) => {
		const handle = await open(path, "r");
		return {
			stat: () => handle.stat(),
			read: (buffer, offset, length, position) => handle.read(buffer, offset, length, position),
			close: async () => {
				closes += 1;
				await handle.close();
			},
		};
	};
	return { opener, closes: () => closes };
}

describe("readFileView bounds", () => {
	let root = "";

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "pi-view-"));
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	test("renders text under the cap and refuses a file over it", async () => {
		writeFileSync(join(root, "notes.txt"), "one\ntwo\n");
		writeFileSync(join(root, "big.txt"), "12345");
		const view = await readFileView(root, "notes.txt", 64, 10);
		expect(view).toMatchObject({ kind: "text", lines: ["one", "two", ""], truncated: false, totalLines: 3 });
		expect((await readFileView(root, "big.txt", 4, 10)).kind).toBe("tooLarge");
	});

	test("applies the byte cap before the image branch", async () => {
		writeFileSync(join(root, "big.png"), "12345");
		writeFileSync(join(root, "small.png"), "123");
		expect((await readFileView(root, "big.png", 4, 10)).kind).toBe("tooLarge");
		expect((await readFileView(root, "small.png", 4, 10)).kind).toBe("image");
	});

	test("closes the opened handle for text, image and too-large answers", async () => {
		writeFileSync(join(root, "notes.txt"), "abc");
		writeFileSync(join(root, "thumb.png"), "123");
		writeFileSync(join(root, "big.txt"), "12345");
		const spy = spyOpener();
		expect((await readFileView(root, "notes.txt", 4, 10, false, spy.opener)).kind).toBe("text");
		expect((await readFileView(root, "thumb.png", 4, 10, false, spy.opener)).kind).toBe("image");
		expect((await readFileView(root, "big.txt", 4, 10, false, spy.opener)).kind).toBe("tooLarge");
		expect(spy.closes()).toBe(3);
	});

	test("stops reading a file that grew past the cap and closes the handle", async () => {
		let reads = 0;
		let stats = 0;
		let closes = 0;
		const opener: FileViewOpen = async () => ({
			stat: async () => ({
				size: (stats += 1) === 1 ? 1 : 1024,
				mtimeMs: 1,
				isDirectory: () => false,
			}),
			read: async (buffer, offset, length) => {
				reads += 1;
				buffer.fill(0x61, offset, offset + length);
				return { bytesRead: length };
			},
			close: async () => {
				closes += 1;
			},
		});
		const view = await readFileView("/ignored", "a.txt", 16, 10, false, opener);
		expect(view.kind).toBe("tooLarge");
		expect(view.size).toBe(1024);
		expect(reads).toBe(1);
		expect(closes).toBe(1);
	});
});
