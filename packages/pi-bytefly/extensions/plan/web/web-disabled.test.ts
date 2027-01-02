/**
 * A disabled `serve` refuses a review before the page seam is asked or any review state is
 * created.
 */

import { describe, expect, test } from "bun:test";
import { createPlanWebReview } from "./server.ts";
import type { PlanReviewStore, StoredPlan } from "../plans.ts";

describe("the plan review with serve disabled", () => {
	test("refuses before mounting or starting a page", async () => {
		const saved = process.env.PI_DISABLED_EXTENSIONS;
		process.env.PI_DISABLED_EXTENSIONS = "serve";
		try {
			let mounted = 0;
			const review = createPlanWebReview({} as unknown as PlanReviewStore, {
				mount: async () => {
					mounted += 1;
					return { kind: "refused", reason: "must not mount" };
				},
				session: () => "s1",
			});
			const result = await review.start("/tmp", {} as unknown as StoredPlan);
			expect(result.kind).toBe("refused");
			if (result.kind === "refused") expect(result.reason).toContain("serve extension is not loaded");
			expect(mounted).toBe(0);
		} finally {
			if (saved === undefined) delete process.env.PI_DISABLED_EXTENSIONS;
			else process.env.PI_DISABLED_EXTENSIONS = saved;
		}
	});
});
