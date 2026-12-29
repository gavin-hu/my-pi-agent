/**
 * The review page's stylesheet, served by the router at the page's one css path: the kit's layers
 * plus the review's own rules. Kept beside the styles module so the page's markup tests can stay
 * about the markup.
 */

import { describe, expect, test } from "bun:test";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/paths.ts";
import { handleReviewRequest, type ReviewContext } from "./web-router.ts";
import { REVIEW_CSS } from "./styles.ts";

const HOST = "127.0.0.1:4310";

describe("the review stylesheet", () => {
	test("serves the page's css at its public path with the review rules in the page layer", async () => {
		const response = await handleReviewRequest({} as ReviewContext, "GET", PAGE_CSS_PATH, { host: HOST });
		expect(response.status).toBe(200);
		expect(response.headers["Content-Type"]).toBe("text/css; charset=utf-8");
		const css = typeof response.body === "string" ? response.body : String(response.body);
		expect(css).toContain("@layer page{");
		expect(css).toContain(".bf-review{");
		expect(css).toContain(".bf-promise{");
	});

	test("keeps page edges off border-left and border-top, and the refine dialog on screen", () => {
		expect(REVIEW_CSS).not.toMatch(/border-(?:left|top)\s*:/);
		const printAt = REVIEW_CSS.lastIndexOf("@media print{");
		const labelAt = REVIEW_CSS.indexOf(".bf-dialog__label{");
		const textAt = REVIEW_CSS.indexOf(".bf-dialog__text{");
		expect(labelAt).toBeGreaterThan(0);
		expect(textAt).toBeGreaterThan(0);
		expect(labelAt).toBeLessThan(printAt);
		expect(textAt).toBeLessThan(printAt);
	});
});
