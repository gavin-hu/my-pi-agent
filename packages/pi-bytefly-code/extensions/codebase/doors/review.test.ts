import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createPageHolder } from "../page/holder.ts";
import { reviewDoor } from "./review.ts";

describe("the review door's seam", () => {
	test("answers no part until the session has a review context", async () => {
		const pages = createPageHolder();
		const pi = {
			registerTool: () => undefined,
			registerCommand: () => undefined,
			on: () => undefined,
			events: { emit: () => undefined, on: () => () => undefined },
		} as unknown as ExtensionAPI;
		reviewDoor(pi, {}, pages);

		expect(pages.review()?.read()).toBeUndefined();
		expect(await pages.review()?.ready()).toBeUndefined();
	});
});
