/**
 * The block `present` and `approve` print: the step count collapsed, the plan once expanded, the
 * path as a reader sees it, and no control characters in either.
 *
 * `tool-identity.test.ts` owns how `write` and `approve` measure at a width; these are the words
 * and what they show. Moved out of `tools.test.ts` when that suite was split one tool per file
 * (#1241).
 */

import { describe, expect, test } from "bun:test";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { planAgentScope, planToolWorld } from "../../../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
planAgentScope("pi-plan-render-agent-");

describe("the verdict block's printer", () => {
	test("an approval states the step count collapsed, and shows the plan once expanded", async () => {
		const { present } = planToolWorld();
		const plan = ["# Plan", "## Steps", ...Array.from({ length: 20 }, (_, index) => `${index + 1}. step`)].join("\n");
		const details = {
			action: "present",
			answer: "approved",
			signed: true,
			plan,
			planPath: "/x/plans/p.md",
			relativePath: ".pi/plans/p.md",
		};
		// The review screen has just drawn the plan: the block names what the session is working
		// through and says how to see the rest, rather than printing the plan again.
		const collapsed = present.renderResult({ details }, { expanded: false }, fakeTheme).render(80).join("\n");
		for (const expected of ["Plan approved", "20 steps", "0/20 done"]) expect(collapsed).toContain(expected);
		expect(collapsed).not.toContain("20. step");
		expect(collapsed).toContain(".pi/plans/p.md");
		expect(collapsed).toMatch(/expand/);
		const expanded = present.renderResult({ details }, { expanded: true }, fakeTheme).render(80).join("\n");
		expect(expanded).toContain("20. step");
		expect(expanded).not.toMatch(/to expand/);
	});

	test("renders the relative plan path, not the absolute one", async () => {
		const { present } = planToolWorld();
		const details = {
			action: "present",
			answer: "approved",
			signed: true,
			plan: "# P",
			planPath: "/x/plans/p.md",
			relativePath: ".pi/plans/p.md",
		};
		const component = present.renderResult({ details }, { expanded: false }, fakeTheme);
		const text = component.render(80).join("\n");
		expect(text).toContain(".pi/plans/p.md");
		expect(text).not.toContain("/x/plans/p.md");
	});

	test("strips control characters from the rendered plan and refinement", () => {
		const { present } = planToolWorld();
		for (const expanded of [false, true]) {
			const component = present.renderResult(
				{
					details: {
						action: "present",
						answer: "refined",
						plan: "hello\u001b[31mred\u001b[0m\u0007 world",
						planPath: "/x/plans/p.md",
						relativePath: ".pi/plans/p.md",
						refinement: "use\u001b[2J x",
					},
				},
				{ expanded },
				fakeTheme,
			);
			const text = component.render(80).join("\n");
			expect(text).not.toContain("\u001b");
			expect(text).not.toContain("\u0007");
		}
	});
});
