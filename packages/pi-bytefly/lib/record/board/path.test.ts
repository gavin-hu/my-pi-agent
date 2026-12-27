/**
 * The board's file names: a card id is a number, never a path segment that can leave the pile.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { fileNameFor, presenceDirFor } from "./path.ts";

describe("fileNameFor", () => {
	test("pads a numeric id to the pile's file name", () => {
		expect(fileNameFor("4")).toBe("0004.json");
		expect(fileNameFor("12345")).toBe("12345.json");
	});

	test("refuses any id that is not digits", () => {
		for (const id of ["../x", "4/2", "4\\2", "", "four", "4.json"]) {
			expect(() => fileNameFor(id)).toThrow(/not a card id/);
		}
	});
});

describe("presenceDirFor", () => {
	test("files this machine's lock directory under the shared presence name", () => {
		expect(presenceDirFor("/agent", "abc")).toBe(join("/agent", "presence", "abc"));
	});
});
