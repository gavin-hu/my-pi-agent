/**
 * The island a review page is built from: the outline it lists, and the heading that names the
 * page.
 *
 * These cases read the builder, not a fixture: `reviewPageData` decides which rows a reader gets,
 * so a page test handed an island of its own choosing cannot see a row the builder should not
 * have made. The split keeps that subject in its own suite rather than growing `web-page`'s.
 */

import { describe, expect, test } from "bun:test";
import { renderReviewPage } from "./web-page.ts";
import { reviewPageData } from "./web-payload.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { renderRecord } from "./record-write.ts";

/** The page one plan's content builds, as the router builds it for an owner. */
function built(content: string) {
	const data = reviewPageData({
		base: "",
		path: "~/.pi/agent/plans/probe/plan.md",
		content,
		caller: { role: "owner" },
		token: "tok",
		canApprove: true,
		share: () => undefined,
	});
	return { data, html: renderReviewPage(data) };
}

describe("the promise a built page carries", () => {
	test("hands the page the bands the terminal review draws, from the same function", () => {
		const plan = renderRecord(
			{
				plan: 1,
				outcome: "A store past its bound is reaped.",
				checks: [
					{ claim: "the 20 removed are named", run: "bun test prune.test.ts" },
					{ claim: "nothing else changes" },
				],
				not_doing: ["not changing the default"],
				alternatives: [],
				revision: 1,
				deviations: [],
				comments: [],
			},
			"# Title\n\n## Steps\n- [ ] one\n",
		);

		const { data } = built(plan);

		expect(data.promise.map((line) => line.kind)).toEqual(["outcome", "check", "run", "check", "exclusion"]);
		expect(data.promise[0]?.text).toBe("A store past its bound is reaped.");
		// The block is the page's data, not its text: the body is what a reader reads.
		expect(data.blocks.some((block) => block.lines.some((line) => line.includes("plan: 1")))).toBe(false);
	});

	test("a plan written before the block has no bands, and still renders", () => {
		const { data } = built("# Title\n\n## Steps\n- [ ] one\n");
		expect(data.promise).toEqual([]);
	});

	test("a schema-2 plan hands the page its gaps, not a second copy of its sections", () => {
		const body = [
			"# Title",
			"",
			"## Outcome",
			"The store reaps in one pass.",
			"",
			"## Context",
			"Why now.",
			"",
			"## Approach",
			"",
			"- [ ] One",
			"",
			"## Verification",
			"",
			"- [ ] It holds — judged",
			"",
			"## Not doing",
			"",
			"- Nothing",
		].join("\n");
		const plan = `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;

		const { data } = built(plan);

		expect(data.promise.map((line) => line.kind)).toEqual(["gap", "gap", "gap", "gap"]);
		expect(data.promise.map((line) => line.text)).toEqual([
			"no `## Design`: the shape is only visible in the steps",
			'no `## Visual`: no capture, diagram, or "no visible surface" line',
			"no `## Risks`: what could go wrong is not stated",
			"no `## Considered`: what this beat is not stated",
		]);
	});
});

describe("the outline a built page is framed with", () => {
	test("lists the plan's sections and not the heading that names the page", () => {
		const { data } = built("# Title\n\n## Goal\n\nBody\n\n## Steps\n- [ ] one\n");
		expect(data.title).toBe("Title");
		expect(data.outline.map((item) => item.text)).toEqual(["Goal", "Steps"]);
	});

	test("keeps a first-level heading that is a section of its own", () => {
		// The rule is the title's own mark, not its level, so a plan written in parts keeps them.
		const { data } = built("# Title\n\n# Part\n\n## Goal\n\nBody\n");
		expect(data.outline.map((item) => item.text)).toEqual(["Part", "Goal"]);
	});

	test("leaves a plan that is only its title without a rail to draw", () => {
		const { data, html } = built("# Title\n\nProse only.\n");
		expect(data.outline).toEqual([]);
		expect(html).toContain("bf-app__body--single");
		expect(html).not.toContain('id="outline-list"');
	});
});
