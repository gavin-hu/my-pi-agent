/**
 * The heading is the pack: the word a package's rows are grouped under, and the
 * order the packs are listed in.
 *
 * One table in `release.ts` answers both the update check and this heading. A
 * facet's row names its pack in its source; the all-in-one and this repository by
 * git speak for every pack at once, so their rows answer by the path they
 * resolved to — the root manifest already spells its entries by pack.
 */

import { describe, expect, test } from "bun:test";
import { makeItem, packageExtension } from "../../../../../test/helpers/fixtures/picker.ts";
import { buildEntries, getGroupLabel } from "./resources.ts";
import type { Entry } from "./types.ts";

/** A package install's row: `source` is what was configured, `path` what it resolved to. */
const packItem = (source: string, path: string) =>
	makeItem({
		path,
		metadata: { source, origin: "package", scope: "user", baseDir: path.slice(0, path.lastIndexOf("/")) },
	});

/** The group headers of a flat list, in display order. */
const groupsOf = (entries: Entry[]) =>
	entries.filter((entry): entry is Extract<Entry, { kind: "group" }> => entry.kind === "group");

/** The four headings, in order, of one list. */
const headings = (entries: Entry[]): string[] => groupsOf(entries).map((group) => group.label);

describe("the heading is the pack", () => {
	test("gives a facet's rows its own word, and its own count", () => {
		const entries = buildEntries(
			[
				packItem("npm:@gavin-hu/pi-bytefly-code", "/npm/@gavin-hu/pi-bytefly-code/extensions/codebase/index.ts"),
				packItem("npm:@gavin-hu/pi-bytefly-code", "/npm/@gavin-hu/pi-bytefly-code/extensions/codebase/tools.ts"),
			],
			"/agent",
		);

		expect(groupsOf(entries).map((group) => [group.label, group.count])).toEqual([["Code", 2]]);
	});

	test("splits the all-in-one's rows into the four headings by path", () => {
		const root = "/npm/@gavin-hu/my-pi-agent";
		const source = "npm:@gavin-hu/my-pi-agent";
		const entries = buildEntries(
			[
				packItem(source, `${root}/packages/pi-bytefly/extensions/todo/index.ts`),
				packItem(source, `${root}/packages/pi-bytefly-wechat/extensions/wechat/index.ts`),
				packItem(source, `${root}/packages/pi-bytefly/extensions/goal/index.ts`),
				packItem(source, `${root}/packages/pi-bytefly-code/extensions/codebase/index.ts`),
				packItem(source, `${root}/packages/pi-bytefly-team/extensions/team/index.ts`),
			],
			"/agent",
		);
		const groups = groupsOf(entries);

		expect(groups.map((group) => group.label)).toEqual(["Code", "Team", "WeChat", "Base"]);
		expect(groups.map((group) => group.count)).toEqual([1, 1, 1, 2]);
		// One source, one scope: only the pack tells the four headings apart.
		expect(new Set(groups.map((group) => group.key)).size).toBe(4);
	});

	test("reads the git checkout by the path each row sits under", () => {
		const root = "/Users/dev/my-pi-agent";
		const source = "git:github.com/gavin-hu/my-pi-agent@v0.34.0";
		const entries = buildEntries(
			[
				packItem(source, `${root}/packages/pi-bytefly-team/extensions/team/index.ts`),
				packItem(source, `${root}/packages/pi-bytefly/extensions/todo/index.ts`),
			],
			"/agent",
		);

		expect(headings(entries)).toEqual(["Team", "Base"]);
	});

	test("reads a directory that only starts with a pack's name as no pack at all", () => {
		const root = "/npm/@gavin-hu/my-pi-agent";
		const entries = buildEntries(
			[
				packItem("npm:@gavin-hu/my-pi-agent", `${root}/packages/pi-bytefly-code-backup/extensions/x.ts`),
				packItem("npm:@gavin-hu/my-pi-agent", `${root}/packages/pi-bytefly/extensions/todo/index.ts`),
			],
			"/agent",
		);

		expect(headings(entries)).toEqual(["Base", "npm:@gavin-hu/my-pi-agent (user)"]);
	});

	test("ranks the facets above the base whatever order the rows arrive in", () => {
		const entries = buildEntries(
			[
				packItem("npm:@gavin-hu/pi-bytefly", "/npm/@gavin-hu/pi-bytefly/extensions/todo/index.ts"),
				packItem("npm:@gavin-hu/pi-bytefly-wechat", "/npm/@gavin-hu/pi-bytefly-wechat/extensions/wechat/index.ts"),
				packItem("npm:@gavin-hu/pi-bytefly-code", "/npm/@gavin-hu/pi-bytefly-code/extensions/codebase/index.ts"),
			],
			"/agent",
		);

		expect(headings(entries)).toEqual(["Code", "WeChat", "Base"]);
	});

	test("keeps the spec heading for a package outside the family, ranking it after every pack", () => {
		const entries = buildEntries(
			[
				packageExtension("b", true),
				packItem("npm:@gavin-hu/pi-bytefly-code", "/npm/@gavin-hu/pi-bytefly-code/extensions/codebase/index.ts"),
			],
			"/agent",
		);

		expect(headings(entries)).toEqual(["Code", "npm:pkg (user)"]);
	});

	test("leaves a top-level directory alone, even one under a path named like a pack", () => {
		const entries = buildEntries([makeItem({ path: "/work/packages/pi-bytefly-code/.pi/extensions/a.ts" })], "/agent");

		expect(headings(entries)).toEqual([getGroupLabel(makeItem().metadata, "/agent")]);
	});
});
