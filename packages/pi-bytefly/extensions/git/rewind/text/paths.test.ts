import { describe, expect, test } from "bun:test";
import { entryPaths, expandGroup, groupPaths, parseNameStatus, summarize } from "./paths.ts";

describe("rewind name-status parsing", () => {
	test("parses NUL records and preserves spaces, quotes, Unicode, tabs, and newlines", () => {
		const stdout = [
			"M\0中文 名.txt\0",
			"D\0deleted file.txt\0",
			"A\0with\ttab\nline.txt\0",
			"R100\0from.txt\0to name.txt\0",
			"C75\0source.txt\0copy.txt\0",
			"T\0link\0",
			"U\0unmerged.txt\0",
			"",
		].join("");
		expect(parseNameStatus(stdout)).toEqual([
			{ path: "中文 名.txt", change: "modified" },
			{ path: "deleted file.txt", change: "deleted" },
			{ path: "with\ttab\nline.txt", change: "added" },
			{ path: "to name.txt", change: "renamed", from: "from.txt" },
			{ path: "copy.txt", change: "added" },
			{ path: "link", change: "modified" },
		]);
	});

	test("skips malformed rename/copy records and empty output", () => {
		expect(parseNameStatus("")).toEqual([]);
		expect(parseNameStatus("R100\0only-one\0")).toEqual([]);
		expect(parseNameStatus("C50\0\0target.txt\0")).toEqual([]);
	});
});

describe("rewind changed path helpers", () => {
	test("groups root first, directories lexicographically, files sorted", () => {
		const groups = groupPaths([
			{ path: "src/b.ts", change: "modified" },
			{ path: "src/a.ts", change: "modified" },
			{ path: "README.md", change: "modified" },
			{ path: "docs/z.md", change: "added" },
		]);
		expect(groups.map((group) => [group.dir, group.paths.map((path) => path.path)])).toEqual([
			["", ["README.md"]],
			["docs", ["docs/z.md"]],
			["src", ["src/a.ts", "src/b.ts"]],
		]);
		const src = groups.find((group) => group.dir === "src");
		expect(src ? expandGroup(src) : []).toEqual(["src/a.ts", "src/b.ts"]);
	});

	test("entryPaths spans both sides of a rename and summarize counts it once", () => {
		expect(entryPaths({ path: "new.txt", change: "renamed", from: "old.txt" })).toEqual(["old.txt", "new.txt"]);
		expect(entryPaths({ path: "a.txt", change: "modified" })).toEqual(["a.txt"]);
		expect(
			summarize([
				{ path: "a.txt", change: "modified" },
				{ path: "old.txt", change: "renamed", from: "from.txt" },
				{ path: "new.txt", change: "added" },
				{ path: "gone.txt", change: "deleted" },
			]),
		).toEqual({ changed: 3, removed: 1 });
	});
});
