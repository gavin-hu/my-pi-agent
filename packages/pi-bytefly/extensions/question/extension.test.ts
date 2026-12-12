/**
 * The question capability's registration and lifecycle: the tool is declared
 * model-only and registered active, like every tool this pack ships (#1621), and the run that has no
 * person to ask is answered by the call rather than by a tool that silently was not there.
 *
 * Tool execution lives in `tools.test.ts`; the interactive surfaces live in
 * `tui.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { createFakePi, emit } from "../../../../test/helpers/fakes.ts";
import question from "./index.ts";
import { TOOL_NAME } from "./tools.ts";

/** The shared context double, defaulting the mode from `hasUI`. */
function uiCtx(hasUI: boolean) {
	return fakeCtx({ mode: hasUI ? "tui" : "print", hasUI }).ctx;
}

function registered() {
	const { pi, tools, handlers } = createFakePi({ active: [] });
	question(pi);
	return { pi, tools, handlers };
}

describe("question extension", () => {
	test("registers nothing when disabled through PI_DISABLED_EXTENSIONS", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "question" }, () => {
			const { tools, handlers } = registered();

			expect(tools.size).toBe(0);
			expect(handlers.size).toBe(0);
		});
	});

	test("registers a model-only tool with no activation rule of its own", () => {
		const { pi, tools } = registered();
		const tool = tools.get(TOOL_NAME);

		expect(tool).toBeDefined();
		expect(tool.exposure).toBe("model-only");
		// The build ships it, so there is no `defaultActive` to override: a session that removed it keeps
		// it removed, which is what the old hide got wrong in both directions.
		expect(tool.defaultActive).toBeUndefined();
		expect(tool.executionMode).toBe("sequential");
		expect(tool.annotations.readOnlyHint).toBe(true);
		expect(tool.annotations.openWorldHint).toBe(false);
		expect(pi.getActiveTools()).not.toContain(TOOL_NAME);
	});

	test("writes no tool set when a session starts, with a UI or without one", async () => {
		const { pi } = registered();
		// A `print` run answers "no person is reachable" at the call (`tools.ts`), so the lifecycle has
		// nothing left to decide and the host's loadout comes back untouched.
		await emit(pi, "session_start", { reason: "startup" }, uiCtx(false));
		expect(pi.getActiveTools()).not.toContain(TOOL_NAME);
		await emit(pi, "session_start", { reason: "startup" }, uiCtx(true));
		expect(pi.getActiveTools()).not.toContain(TOOL_NAME);
	});

	test("keeps a single entry when the session starts again", async () => {
		const { pi, tools } = registered();
		await emit(pi, "session_start", { reason: "startup" }, uiCtx(true));
		await emit(pi, "session_start", { reason: "resume" }, uiCtx(true));

		expect(tools.size).toBe(1);
		expect(pi.getActiveTools().filter((name: string) => name === TOOL_NAME)).toHaveLength(0);
	});
});
