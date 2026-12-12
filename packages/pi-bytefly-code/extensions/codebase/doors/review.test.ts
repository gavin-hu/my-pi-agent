import { describe, expect, test } from "bun:test";
import { createFakePi } from "../../../../../test/helpers/fakes.ts";
import { createPageHolder } from "./browse.ts";
import { reviewDoor } from "./review.ts";
import { TOOL_NAME } from "../schema.ts";

describe("the review door", () => {
	test("registers code_review and /review, and nothing that runs at load", async () => {
		const { pi, tools, commands } = createFakePi();
		reviewDoor(pi);
		expect([...tools.keys()]).toEqual([TOOL_NAME]);
		expect([...commands.keys()]).toEqual(["review"]);
	});

	test("a session start and shutdown with no page open neither loads nor throws", async () => {
		const { pi, handlers } = createFakePi();
		reviewDoor(pi);
		const start = handlers.get("session_start") ?? [];
		const shutdown = handlers.get("session_shutdown") ?? [];
		expect(start.length).toBeGreaterThan(0);
		expect(shutdown.length).toBeGreaterThan(0);
		for (const handler of shutdown) await handler(undefined, undefined);
	});

	test("installs the page's diff seam at registration, without loading a review", () => {
		const { pi } = createFakePi();
		const pages = createPageHolder();
		reviewDoor(pi, {}, pages);
		const seam = pages.review();
		expect(seam).toBeDefined();
		// Reading is what a request for the tree pays, and it is nothing: the session is not loaded
		// until a page asks for the diff, which is `ready`'s job and no mount's.
		expect(seam?.read()).toBeUndefined();
	});
});
