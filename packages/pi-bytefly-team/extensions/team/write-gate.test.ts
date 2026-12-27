/**
 * The write gate's tables against the tools that exist: `TOOL_LANES` covers exactly the effect
 * table's tools, and `ACTION_JUDGED` covers each action-shaped tool the lane judges by the verbs
 * its own table publishes — so a tool added later arrives classified, and an action added later
 * fails here until its side of the lane is named.
 *
 * The second half covers the gate's worktree rule: with `team.worktree.required` on, a session
 * holding a card in `execute` may not do work from the main checkout, while reads, exempt tools
 * and a read-only subagent still run and a card outside `execute` keeps the lane gate's own
 * sentence.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { EFFECTS, buildPolicyTable } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import {
	BASH_TOOL,
	EDIT_TOOL,
	JOB_TOOL,
	POWERSHELL_TOOL,
	SUBAGENT_TOOL,
	WRITE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { GIT_VERBS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { JOB_ACTIONS } from "@gavin-hu/pi-bytefly/extensions/job/types.ts";
import { TEAM_POLICY } from "./contribution.ts";
import { ACTION_JUDGED, TOOL_LANES, type GateDeps, gateRefusal } from "./write-gate.ts";

const sorted = (values: Iterable<string>): string[] => [...values].sort();

describe("the write gate's tool table", () => {
	test("covers exactly the tools the shared effect table classifies with the facet contributions loaded", () => {
		const table = buildPolicyTable([
			TEAM_POLICY,
			{
				effects: {
					send_wechat: { class: "remote" },
					code_review: { class: "board" },
				},
			},
		]);
		expect(sorted(Object.keys(EFFECTS))).not.toContain("card");
		expect(sorted(Object.keys(TOOL_LANES))).toEqual(sorted(Object.keys(table.effects)));
	});

	test("gives the judged tools the shapes the gate reads", () => {
		expect(TOOL_LANES[WRITE_TOOL]).toEqual({ judge: "scope" });
		expect(TOOL_LANES[EDIT_TOOL]).toEqual({ judge: "scope" });
		expect(TOOL_LANES[BASH_TOOL]).toMatchObject({ judge: "command" });
		expect(TOOL_LANES[POWERSHELL_TOOL]).toMatchObject({ judge: "command" });
		expect(TOOL_LANES[SUBAGENT_TOOL]).toEqual({ judge: "subagent" });
	});
});

describe("the action-judged tools", () => {
	const tables: Record<string, readonly string[]> = {
		[JOB_TOOL]: JOB_ACTIONS,
		[GIT_VERBS.tool]: GIT_VERBS.actions,
	};

	test("names only tools that exist and are judged by action", () => {
		expect(sorted(Object.keys(ACTION_JUDGED))).toEqual(sorted(Object.keys(tables)));
		for (const [tool, judged] of Object.entries(ACTION_JUDGED)) {
			expect(TOOL_LANES[tool], tool).toEqual({ judge: "action", action: judged });
			expect(judged.runs.length, `${tool} runs`).toBeGreaterThan(0);
			expect(judged.reads.length, `${tool} reads`).toBeGreaterThan(0);
			expect(judged.what.trim(), `${tool} what`).not.toBe("");
		}
	});

	for (const [tool, actions] of Object.entries(tables)) {
		test(`${tool}: runs and reads partition the tool's own verb table`, () => {
			const judged = ACTION_JUDGED[tool];
			expect(judged, tool).toBeDefined();
			if (judged === undefined) return;
			const runs = new Set(judged.runs);
			const reads = new Set(judged.reads);
			expect(
				[...runs].filter((verb) => reads.has(verb)),
				`${tool} both runs and reads`,
			).toEqual([]);
			expect(sorted([...runs, ...reads])).toEqual(sorted(actions));
		});
	}

	test("git's runs are the writers its verb table marks, and its reads the readers", () => {
		const judged = ACTION_JUDGED[GIT_VERBS.tool];
		const writers = GIT_VERBS.actions.filter((verb) => GIT_VERBS.kind[verb] === "write");
		const readers = GIT_VERBS.actions.filter((verb) => GIT_VERBS.kind[verb] === "read");
		expect(sorted(judged.runs)).toEqual(sorted(writers));
		expect(sorted(judged.reads)).toEqual(sorted(readers));
	});
});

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
		expect(gateRefusal(held, { tool: "write", input: { path: "elsewhere/a.ts" } }, deps())).toContain("outside them");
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
