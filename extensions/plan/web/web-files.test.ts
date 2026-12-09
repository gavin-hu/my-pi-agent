/**
 * `## File Changes` read as an index: the island's order and the heads the page draws.
 *
 * The section's rows are a set — a plan writes them in whatever order the model reached for, and this
 * repository's own plans interleave the marks — so the island orders them by mark and names each group.
 * The one thing a grouping must not do is move a row's *identity*: a comment on a path is stored against
 * the block's source line, so every case here also checks that a row still starts where the file wrote it.
 *
 * The browser case is the drawing, not the data: it reads the head the shipped page made and the block it
 * hangs in, which is what makes a filtered view hide both together.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	launchReviewBrowser,
	mountReview,
	openPlanTab,
	REVIEW_CHROME,
	REVIEW_MOUNT_BASE,
} from "../../../test/helpers/plan-browser.ts";
import { FILE_GROUPS } from "../render/primitives.ts";
import { reviewPageData, type PageBlock } from "./web-payload.ts";

/** A plan whose file rows are written interleaved, which is how this store's own plans write them. */
const INTERLEAVED = [
	"# Curate the fixtures",
	"",
	"## File Changes",
	"",
	"- + `test/fixtures.test.ts`",
	"- ~ `test/helpers/graph.ts`",
	"- − `test/helpers/fixtures/board.ts`",
	"- + `test/helpers/fixtures/board-cards.ts`",
	"- ~ `test/suite-manifest.ts`",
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
			"## File Changes",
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
		const ascii = ["# Curate the fixtures", "", "## File Changes", "", "- - `gone.ts`", "- + `here.ts`", ""].join("\n");
		const ordered = rows(built(ascii).blocks);
		expect(ordered.map(markOf)).toEqual(["+", "-"]);
		// Both spellings answer with the one group, so the head says what the mark means.
		expect(ordered[1]?.group?.label).toBe("removed");
	});

	test("names the marks in the table's own order", () => {
		expect(FILE_GROUPS.map((group) => group.label)).toEqual(["added", "changed", "removed"]);
	});
});

describe.skipIf(REVIEW_CHROME === undefined)("the head the page draws", () => {
	let browser: Awaited<ReturnType<typeof launchReviewBrowser>>;
	let mount: Awaited<ReturnType<typeof mountReview>>;

	beforeAll(async () => {
		browser = await launchReviewBrowser();
		mount = await mountReview(built(INTERLEAVED));
	}, 30_000);

	afterAll(async () => {
		await browser?.close();
		await mount?.close();
	}, 30_000);

	test("hangs inside the row it opens, with the island's count", async () => {
		{
			const page = await openPlanTab(browser, mount.url, { width: 1280, height: 900 });
			const drawn = await page.evaluate(() => {
				const doc = globalThis as unknown as {
					document: {
						querySelectorAll(selector: string): { length: number } & Record<number, Shape | undefined>;
					};
				};
				interface Shape {
					textContent: string | null;
					parentElement: { className: string; getAttribute(name: string): string | null } | null;
				}
				const heads = doc.document.querySelectorAll(".bf-filegroup");
				const out: Array<{ text: string; parent: string; line: string | null }> = [];
				for (let index = 0; index < heads.length; index += 1) {
					const head = heads[index];
					if (head === undefined) continue;
					out.push({
						text: (head.textContent ?? "").trim(),
						parent: head.parentElement?.className ?? "",
						line: head.parentElement?.getAttribute("data-line") ?? null,
					});
				}
				return out;
			});

			expect(drawn.map((head) => head.text)).toEqual(["added2", "changed2", "removed1"]);
			// A child of the row's own block, not a block beside it: a view that hides the row hides the head.
			for (const head of drawn) expect(head.parent).toContain("bf-block");
			// The first head names the group on the row the plan wrote first for that mark.
			expect(drawn[0]?.line).toBe("4");
			await page.close();
		}
	});
});
