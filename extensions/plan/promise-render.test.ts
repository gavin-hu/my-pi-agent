/**
 * The promise as the surfaces show it: the block is their data, never their text.
 *
 * Two rules meet here. A review draws the promise as bands above the body, from the one
 * `bands()` both surfaces call; and the block itself never reaches a reader, so a
 * revision bump cannot read as an edit to the plan's words.
 */

import { describe, expect, test } from "bun:test";
import { planDisplayText, reviewText, sectionDigests } from "./plan-text.ts";
import type { PlanRecord } from "./record.ts";
import { renderRecord } from "./record-write.ts";
import { planReview, renderReview } from "../../test/helpers/plan-view.ts";

const RECORD: PlanRecord = {
	plan: 1,
	outcome: "A store past its bound is reaped in one pass.",
	checks: [
		{ claim: "a store of 120 prints the 20 removed", run: "bun test prune.test.ts" },
		{ claim: "nothing else changes" },
	],
	not_doing: ["not changing the default"],
	alternatives: [{ chose: "a count bound", over: "a byte bound", because: "bytes cannot be measured" }],
	revision: 1,
	deviations: [],
	comments: [],
};

const BODY = "# Plan\n\n## Steps\n- [ ] Split the bound\n";

describe("the block in the review text", () => {
	test("drops the promise block, so its revision is not a changed section", () => {
		const written = renderRecord(RECORD, BODY);
		const bumped = renderRecord({ ...RECORD, revision: 2 }, BODY);

		// The block is bookkeeping: neither surface shows it, and a refinement that only
		// moves the revision must not read as an edit to the plan's words.
		expect(reviewText(written).trimEnd()).toBe(BODY.trimEnd());
		expect(planDisplayText(written).trimEnd()).toBe(BODY.trimEnd());
		expect(sectionDigests(bumped)).toEqual(sectionDigests(written));
	});
});

describe("the promise on the review screen", () => {
	test("draws the promise above the body, and never the block's syntax", () => {
		const text = renderReview(planReview(renderRecord(RECORD, BODY)).component, 80).join("\n");

		expect(text).toContain("A store past its bound is reaped in one pass.");
		expect(text).toContain("a store of 120 prints the 20 removed");
		expect(text).toContain("bun test prune.test.ts");
		expect(text).toContain("not changing the default");
		// The block is the surfaces' data, not their text: YAML never reaches the screen.
		expect(text).not.toContain("plan: 1");
		expect(text).not.toContain("outcome:");
	});
});
