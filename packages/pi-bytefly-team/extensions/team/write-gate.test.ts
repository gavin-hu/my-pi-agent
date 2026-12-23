/**
 * The write gate's worktree rule: with `team.worktree.required` on, a session holding a card in
 * `execute` may not do work from the main checkout, while reads, exempt tools and a read-only
 * subagent still run and a card outside `execute` keeps the lane gate's own sentence.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { type GateDeps, gateRefusal } from "./write-gate.ts";

function card(fields: Partial<Card> & Pick<Card, "id" | "lane">): Card {
	return { title: `card ${fields.id}`, paths: ["src"], ...fields } as unknown as Card;
}

function deps(overrides: Partial<GateDeps> = {}): GateDeps {
	return {
		root: "/repo",
		pinSubagent: () => undefined,
		leashed: false,
		...overrides,
	};
}

const PREMISE = "this session is in the main checkout (`worktree enter <name>` first)";

describe("gateRefusal with worktreePremise", () => {
	test("refuses a write, edit, shell and git write for an execute card before the path boundary", () => {
		const held = [card({ id: "4", lane: "execute" })];
		const calls = [
			{ tool: "write", input: { path: "src/a.ts" } },
			{ tool: "edit", input: { path: "src/a.ts" } },
			{ tool: "bash", input: { command: "bun test" } },
			{ tool: "git", input: { action: "commit" } },
			{ tool: "job", input: { action: "start", command: "sleep 1" } },
		];
		for (const call of calls) {
			const refused = gateRefusal(held, call, deps({ worktreePremise: PREMISE }));
			expect(refused, call.tool).toBe(`board: #4 in execute — team.worktree.required is on and ${PREMISE}.`);
		}
	});

	test("allows exempt tools and read-only actions while the premise stands", () => {
		const held = [card({ id: "4", lane: "execute" })];
		const allowed = [
			{ tool: "read", input: { path: "src/a.ts" } },
			{ tool: "card", input: { action: "show", id: "4" } },
			{ tool: "git", input: { action: "status" } },
			{ tool: "job", input: { action: "logs" } },
		];
		for (const call of allowed) {
			expect(gateRefusal(held, call, deps({ worktreePremise: PREMISE })), call.tool).toBeUndefined();
		}
	});

	test("a subagent that pins read-only is allowed; one that cannot is refused", () => {
		const held = [card({ id: "4", lane: "execute" })];
		const input = { prompt: "look" };
		expect(gateRefusal(held, { tool: "subagent", input }, deps({ worktreePremise: PREMISE }))).toBeUndefined();
		const refused = gateRefusal(
			held,
			{ tool: "subagent", input },
			deps({ worktreePremise: PREMISE, pinSubagent: () => "cannot be pinned" }),
		);
		expect(refused).toContain("team.worktree.required");
	});

	test("a card in plan keeps the lane gate's sentence, not the worktree one", () => {
		const held = [card({ id: "4", lane: "plan" })];
		const refused = gateRefusal(
			held,
			{ tool: "write", input: { path: "src/a.ts" } },
			deps({ worktreePremise: PREMISE }),
		);
		expect(refused).toContain("is in plan");
		expect(refused).not.toContain("team.worktree.required");
	});

	test("without the premise the path boundary still answers the write", () => {
		const held = [card({ id: "4", lane: "execute" })];
		expect(gateRefusal(held, { tool: "write", input: { path: "src/a.ts" } }, deps())).toBeUndefined();
		expect(gateRefusal(held, { tool: "write", input: { path: "elsewhere/a.ts" } }, deps())).toContain(
			"outside them",
		);
	});

	test("several execute cards are named together", () => {
		const held = [card({ id: "4", lane: "execute" }), card({ id: "5", lane: "execute" })];
		const refused = gateRefusal(
			held,
			{ tool: "bash", input: { command: "bun test" } },
			deps({ worktreePremise: PREMISE }),
		);
		expect(refused).toBe(`board: #4 and #5 are in execute — team.worktree.required is on and ${PREMISE}.`);
	});
});
