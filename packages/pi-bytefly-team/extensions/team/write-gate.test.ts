/**
 * The write gate's tables against the tools that exist: `TOOL_LANES` covers exactly the effect
 * table's tools, and `ACTION_JUDGED` covers each action-shaped tool the lane judges by the verbs
 * its own table publishes — so a tool added later arrives classified, and an action added later
 * fails here until its side of the lane is named.
 */

import { describe, expect, test } from "bun:test";
import { EFFECTS } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import {
	BASH_TOOL,
	EDIT_TOOL,
	JOB_TOOL,
	POWERSHELL_TOOL,
	SUBAGENT_TOOL,
	WATCH_TOOL,
	WRITE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { GIT_VERBS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { JOB_ACTIONS } from "@gavin-hu/pi-bytefly/extensions/job/types.ts";
import { WATCH_ACTIONS } from "@gavin-hu/pi-bytefly/extensions/job/watch/types.ts";
import { ACTION_JUDGED, TOOL_LANES } from "./write-gate.ts";

const sorted = (values: Iterable<string>): string[] => [...values].sort();

describe("the write gate's tool table", () => {
	test("covers exactly the tools the shared effect table classifies", () => {
		expect(sorted(Object.keys(TOOL_LANES))).toEqual(sorted(Object.keys(EFFECTS)));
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
		[WATCH_TOOL]: WATCH_ACTIONS,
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
