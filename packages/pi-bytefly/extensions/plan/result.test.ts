import { describe, expect, test } from "bun:test";
import { toPlanStructured } from "./result.ts";

describe("plan structuredContent", () => {
	test("mirrors the mode verbs and a write answer", () => {
		expect(toPlanStructured({ action: "enter", entered: true })).toEqual({
			action: "enter",
			entered: true,
		});
		expect(toPlanStructured({ action: "enter", entered: false, unavailable: true })).toEqual({
			action: "enter",
			entered: false,
			unavailable: true,
		});
		expect(
			toPlanStructured({ action: "write", path: "/plans/x.md", relativePath: "~/plans/x.md", bytes: 120 }),
		).toEqual({
			action: "write",
			path: "/plans/x.md",
			relativePath: "~/plans/x.md",
			bytes: 120,
		});
		expect(toPlanStructured({ action: "exit", exited: true })).toEqual({ action: "exit", exited: true });
	});

	test("mirrors a present answer with notes and published facts", () => {
		expect(
			toPlanStructured({
				action: "present",
				answer: "refined",
				plan: "## Goal\nPlan",
				planPath: "/plans/x.md",
				relativePath: "~/plans/x.md",
				refinement: "tighten the goal",
				notes: [
					{
						at: "2026-01-01T00:00:00.000Z",
						section: "goal",
						quote: "Plan",
						text: "be clearer",
						intent: "refine",
						scope: "section",
						outcome: { state: "open" },
					},
				],
				published: { rev: "3", url: "http://localhost:1234" },
			}),
		).toEqual({
			action: "present",
			answer: "refined",
			plan: "## Goal\nPlan",
			planPath: "/plans/x.md",
			relativePath: "~/plans/x.md",
			refinement: "tighten the goal",
			notes: [
				{
					at: "2026-01-01T00:00:00.000Z",
					section: "goal",
					quote: "Plan",
					text: "be clearer",
					intent: "refine",
					scope: "section",
					outcome: { state: "open" },
				},
			],
			published: { rev: "3", url: "http://localhost:1234" },
		});
	});

	test("mirrors the present refusal and a refused call", () => {
		expect(
			toPlanStructured({
				action: "present",
				refusal: { reason: "no-ui", message: "no UI" },
				plan: "## Goal\nPlan",
			}),
		).toEqual({
			action: "present",
			plan: "## Goal\nPlan",
			refusal: { reason: "no-ui", message: "no UI" },
		});
		expect(toPlanStructured({ refused: "write", error: "needs a title" })).toEqual({
			refused: "write",
			error: "needs a title",
		});
	});
});
