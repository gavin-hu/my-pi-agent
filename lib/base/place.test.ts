/**
 * How a directory is spelled on a surface: the `~`/`..` anchor, and the forms it steps through.
 *
 * One suite rather than two in `text.test.ts`: the anchor rule is a display spelling like the rest of
 * that floor, but its ladder is big enough to hold its own file, and a suite stays under its size bar
 * by capability rather than by trimming a case.
 */

import { describe, expect, test } from "bun:test";
import { placeForms, placePath } from "./text.ts";

describe("placePath", () => {
	test("anchors a path under home at `~` and keeps its tail", () => {
		expect(placePath("/home/u/repo/project", "/home/u")).toBe("~/repo/project");
		expect(placePath("/home/u", "/home/u")).toBe("~");
	});

	test("anchors anything else at `..`, with the whole path after it", () => {
		expect(placePath("/tmp/scratch", "/home/u")).toBe("../tmp/scratch");
		expect(placePath("/", "/home/u")).toBe("..");
	});

	test("matches home at a segment boundary, and normalizes Windows separators", () => {
		expect(placePath("/home/bobby/x", "/home/bob")).toBe("../home/bobby/x");
		expect(placePath("C:\\Users\\u\\repo\\x", "C:\\Users\\u")).toBe("~/repo/x");
	});

	test("answers nothing for an empty directory", () => {
		expect(placePath("", "/home/u")).toBe("");
	});
});

describe("placeForms", () => {
	test("drops one leading segment per form, keeping the tail and the prefix", () => {
		expect(placeForms("/home/u/repo/project", "/home/u")).toEqual(["~/repo/project", "~/project"]);
		expect(placeForms("/opt/a/b/c", "/home/u")).toEqual(["../opt/a/b/c", "../a/b/c", "../b/c", "../c"]);
	});

	test("answers the anchor alone when there is no tail to spend", () => {
		expect(placeForms("/home/u", "/home/u")).toEqual(["~"]);
		expect(placeForms("/", "/home/u")).toEqual([".."]);
	});

	test("takes the `..` anchor with no home known, because nothing may claim a `~`", () => {
		expect(placeForms("/tmp/x", undefined)).toEqual(["../tmp/x", "../x"]);
	});

	test("draws no cell for an empty directory", () => {
		expect(placeForms("", "/home/u")).toEqual([]);
	});
});
