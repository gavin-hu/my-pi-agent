/**
 * The `## Files` section's island grouping, carried from the retired browser suite
 * `web-files.test.ts`. Imports no boot helper, so it runs in the gate without Chrome.
 */

import { describe, expect, test } from "bun:test";
import { FILE_GROUPS } from "../render/primitives.ts";
import { reviewPageData, type PageBlock } from "./web-payload.ts";

const REVIEW_MOUNT_BASE = "/plan/probe";

/** A plan whose file rows are written interleaved, which is how this store's own plans write them. */
const INTERLEAVED = [
	"# Curate the fixtures",
	"",
	"## Files",
	"",
	"- + `packages/pi-bytefly-team/extensions/team/board/card.ts`",
	"- ~ `packages/pi-bytefly-team/extensions/team/board/query.ts`",
	"- − `packages/pi-bytefly-team/extensions/team/board/pile.ts`",
	"- + `packages/pi-bytefly-team/extensions/team/board/sign.ts`",
	"- ~ `packages/pi-bytefly-team/extensions/team/board/mark.ts`",
	"",
	"## Notes",
	"",
	"Prose after the section.",
	"",
].join("\n");

/** The island for one plan, as the router builds it for an owner. */
function built(content: string) {
	return reviewPageData({
		// The mount the page is served under, so the browser case loads its own script and kit.
		base: REVIEW_MOUNT_BASE,
		path: "~/.pi/agent/plans/probe/curate.md",
		content,
		caller: { role: "owner" },
		token: "tok",
		canApprove: true,
	});
}

/** The file rows of an island, in the order the page draws them. */
function rows(blocks: readonly PageBlock[]): PageBlock[] {
	return blocks.filter((block) => block.primitive === "by-mark" && block.rowCells !== undefined);
}

/** The mark a row carries, which is the first cell the line spells. */
function markOf(block: PageBlock): string {
	return block.rowCells?.[0] ?? "";
}

describe("the file section's island", () => {
	test("orders the rows by mark, and each group's first row names it and its count", () => {
		const { blocks } = built(INTERLEAVED);
		const ordered = rows(blocks);

		// Three marks, in the table's order, with the plan's own order kept inside each group.
		expect(ordered.map(markOf)).toEqual(["+", "+", "~", "~", "−"]);
		expect(ordered.map((block) => block.group?.label)).toEqual(["added", undefined, "changed", undefined, "removed"]);
		expect(ordered[0]?.group?.count).toBe(2);
		expect(ordered[2]?.group?.count).toBe(2);
		expect(ordered[4]?.group?.count).toBe(1);
	});

	test("keeps every row's own line, so the comment on a path still lands on that path", () => {
		const { blocks } = built(INTERLEAVED);
		const lines = INTERLEAVED.split("\n");
		for (const row of rows(blocks)) {
			const written = lines[row.start] ?? "";
			const path = row.rowCells?.[1] ?? "";
			expect(written).toContain(path);
		}
	});

	test("moves nothing outside the section, and leaves it alone when it is already grouped", () => {
		const grouped = [
			"# Curate the fixtures",
			"",
			"## Files",
			"",
			"- + `a.ts`",
			"- + `b.ts`",
			"- ~ `c.ts`",
			"",
			"## Notes",
			"",
			"Prose after the section.",
			"",
		].join("\n");
		const before = built(grouped).blocks;
		expect(rows(before).map((row) => row.start)).toEqual([4, 5, 6]);
		// The heading and what follows the section keep their places: only the section's rows are ordered.
		expect(before.map((block) => block.start)).toEqual(
			[...before.map((block) => block.start)].sort((left, right) => left - right),
		);
	});

	test("gives a mark its own group even when the plan writes the ASCII hyphen", () => {
		const ascii = ["# Curate the fixtures", "", "## Files", "", "- - `gone.ts`", "- + `here.ts`", ""].join("\n");
		const ordered = rows(built(ascii).blocks);
		expect(ordered.map(markOf)).toEqual(["+", "-"]);
		// Both spellings answer with the one group, so the head says what the mark means.
		expect(ordered[1]?.group?.label).toBe("removed");
	});

	test("names the marks in the table's own order", () => {
		expect(FILE_GROUPS.map((group) => group.label)).toEqual(["added", "changed", "removed"]);
	});
});
