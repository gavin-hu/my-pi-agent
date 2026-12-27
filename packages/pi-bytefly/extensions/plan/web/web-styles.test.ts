/**
 * The review page's stylesheet, served by the router at the page's one css path: the kit's layers
 * plus the review's own rules. Kept beside the styles module so the page's markup tests can stay
 * about the markup.
 */

import { describe, expect, test } from "bun:test";
import { PAGE_CSS_PATH } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { handleReviewRequest, type ReviewContext } from "./web-router.ts";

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
});
