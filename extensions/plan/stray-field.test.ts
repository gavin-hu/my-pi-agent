/**
 * The `plan` tool refuses a field its action never reads, and an action it does not know.
 *
 * A `title` on `enter` was dropped in silence, and an action outside the five fell off the end of
 * the switch and answered nothing at all — the same fall-through `code_review` had. The table is
 * `runtime.ts`'s, beside the action list, and this suite holds both directions.
 */

import { describe, expect, test } from "bun:test";
import { planRuntimeSetup } from "../../test/helpers/fixtures/plan.ts";
import { MOVED_FIELDS } from "./doc/contract.ts";
import { PLAN_FIELDS, PLAN_TOOL } from "./runtime.ts";
import { PlanParams, registerTools } from "./tools.ts";

/** The tool, registered over a runtime no case here reaches: every one of them refuses first. */
function setup() {
	const { pi, tools, runtime, ctx } = planRuntimeSetup();
	registerTools(pi, runtime);
	return { tool: tools.get(PLAN_TOOL), ctx };
}

describe("plan tool: a stray field", () => {
	test("refuses a field the action never reads, naming the action that takes it", async () => {
		const { tool, ctx } = setup();
		const refused = await tool.execute("t", { action: "enter", title: "x" }, undefined, undefined, ctx);
		expect(refused.isError).toBe(true);
		expect(refused.content[0]?.text).toContain("enter does not act on title: `write` takes it");
	});

	test("refuses an action it does not know, instead of answering nothing", async () => {
		const { tool, ctx } = setup();
		const refused = await tool.execute("t", { action: "explode" }, undefined, undefined, ctx);
		expect(refused.isError).toBe(true);
		expect(refused.details.refused).toBe("unknown");
		expect(refused.content[0]?.text).toContain("unknown action");
	});

	test("does not refuse a field the caller left out", async () => {
		const { tool, ctx } = setup();
		const refused = await tool.execute(
			"t",
			{ action: "steps", plan_path: undefined, updates: undefined },
			undefined,
			undefined,
			ctx,
		);
		// It refuses for the missing plan, not for a field it was never sent.
		expect(refused.content[0]?.text).not.toContain("does not act on");
	});

	test("refuses a schema-1 promise field, naming the one section that holds it", async () => {
		const { tool, ctx } = setup();
		for (const field of MOVED_FIELDS) {
			const refused = await tool.execute("t", { action: "write", [field.name]: "x" }, undefined, undefined, ctx);
			expect(refused.isError).toBe(true);
			const text = refused.content[0]?.text ?? "";
			expect(text).toContain(`\`${field.name}\` is \`${field.section}\` now`);
			// A sentence that listed every heading would name nothing to do next: it is this
			// field's own section, so no other one may appear. Two fields can share a section —
			// the goal holds the claim and the boundary — and sharing one is not naming another.
			for (const other of new Set(MOVED_FIELDS.map((moved) => moved.section))) {
				if (other !== field.section) expect(text).not.toContain(other);
			}
		}
	});

	test("a moved field beside a stranger answers with its section, not the stranger", async () => {
		const { tool, ctx } = setup();
		const refused = await tool.execute(
			"t",
			{ action: "write", outcome: "x", ...{ bogus: "y" } },
			undefined,
			undefined,
			ctx,
		);
		expect(refused.isError).toBe(true);
		// The section is the retry, one call away; the second call names what is left.
		expect(refused.content[0]?.text).toContain("`outcome` is `## Goal & Non-Goals` now");
	});

	test("publishes no field that no action acts on, and invents none", () => {
		const published = Object.keys(PlanParams.properties).filter((field) => field !== "action");
		const claimed = new Set(Object.values(PLAN_FIELDS).flat());
		expect(published.filter((field) => !claimed.has(field))).toEqual([]);
		expect([...claimed].filter((field) => !published.includes(field))).toEqual([]);
	});
});
