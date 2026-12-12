import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import codebase from "./index.ts";

describe("the codebase extension", () => {
	test("registers both doors — one command each and the review's tool", () => {
		const { pi, tools, commands } = createFakePi();
		codebase(pi);
		expect([...commands.keys()].sort()).toEqual(["browse", "review"]);
		expect([...tools.keys()]).toEqual(["code_review"]);
	});

	test("registers nothing when the extension is disabled, and one switch governs both", () => {
		const { pi, tools, commands } = createFakePi();
		withEnv({ [ENV_DISABLED_EXTENSIONS]: "codebase" }, () => codebase(pi));
		expect(tools.size).toBe(0);
		expect(commands.size).toBe(0);
	});

	test("a session start and shutdown with no page open neither loads nor throws", async () => {
		const { pi, handlers } = createFakePi();
		codebase(pi);
		const start = handlers.get("session_start") ?? [];
		const shutdown = handlers.get("session_shutdown") ?? [];
		expect(start.length).toBe(2);
		expect(shutdown.length).toBeGreaterThanOrEqual(2);
		for (const handler of shutdown) await handler(undefined, undefined);
	});
});
