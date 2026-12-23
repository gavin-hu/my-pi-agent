import { describe, expect, test } from "bun:test";
import { ENV_GIT_READ_ONLY } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { GIT_ACTIONS, GIT_VERBS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { gitReadOnlyRefusal } from "./tool.ts";

describe("read-only git for delegated children", () => {
	test("refuses every writing verb and allows every reading verb while the marker is set", () => {
		const previous = process.env[ENV_GIT_READ_ONLY];
		try {
			process.env[ENV_GIT_READ_ONLY] = "1";
			for (const action of GIT_ACTIONS) {
				const refusal = gitReadOnlyRefusal(action);
				if (GIT_VERBS.kind[action] === "write") expect(refusal, action).toContain("read-only");
				else expect(refusal, action).toBeUndefined();
			}
		} finally {
			if (previous === undefined) delete process.env[ENV_GIT_READ_ONLY];
			else process.env[ENV_GIT_READ_ONLY] = previous;
		}
	});

	test("does not narrow an ordinary session", () => {
		const previous = process.env[ENV_GIT_READ_ONLY];
		delete process.env[ENV_GIT_READ_ONLY];
		try {
			expect(gitReadOnlyRefusal("commit")).toBeUndefined();
		} finally {
			if (previous !== undefined) process.env[ENV_GIT_READ_ONLY] = previous;
		}
	});
});
