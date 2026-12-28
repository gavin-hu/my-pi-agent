/**
 * The team tool's transcript block: call subjects name their paths, ids and cursors, and the
 * path/id verbs draw real expanded rows with the collapsed line hinting that they exist.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { expandHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { TeamToolDetails } from "./types.ts";
import { registerTools as registerMailTools } from "./tools.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;

interface RegisteredTool {
	renderCall: (args: Record<string, unknown>, theme: Theme, context: unknown) => { render(width: number): string[] };
	renderResult: (
		result: unknown,
		options: { expanded: boolean; isPartial?: boolean },
		theme: Theme,
		context: unknown,
	) => { render(width: number): string[] };
}

function setup(): RegisteredTool {
	const tools: RegisteredTool[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => {
			tools.push(tool);
		},
		on: () => () => {},
	} as unknown as ExtensionAPI;
	registerMailTools(pi, {} as Parameters<typeof registerMailTools>[1]);
	const tool = tools[0];
	if (tool === undefined) throw new Error("team tool was not registered");
	return tool;
}

const CALL_CONTEXT = { lastComponent: undefined };
const RESULT_CONTEXT = { lastComponent: undefined, state: undefined, invalidate: () => {} };
const tool = setup();

function callText(args: Record<string, unknown>): string {
	return tool.renderCall(args, theme, CALL_CONTEXT).render(80).join(" ");
}

function render(details: TeamToolDetails, expanded: boolean, width = 80): string[] {
	return tool.renderResult({ content: [], details }, { expanded }, theme, RESULT_CONTEXT).render(width);
}

describe("the team block's call subject", () => {
	test("carries paths for claim and unclaim", () => {
		expect(callText({ action: "claim", paths: ["src/api", "src/ui"] })).toContain("claim src/api, src/ui");
		expect(callText({ action: "unclaim", paths: ["src/api"] })).toContain("unclaim src/api");
	});

	test("carries the ask id for withdraw and the ids for discard", () => {
		expect(callText({ action: "withdraw", id: "900-ask" })).toContain("withdraw 900-ask");
		expect(callText({ action: "discard", ids: ["900-a", "900-b"] })).toContain("discard 900-a, 900-b");
	});

	test("carries the cursor fields for read", () => {
		expect(callText({ action: "read", after: "178-page-a" })).toContain("read after 178-page-a");
		expect(callText({ action: "read", before: "177-page-b" })).toContain("read before 177-page-b");
	});

	test("marks an incomplete call with an ellipsis", () => {
		const line = tool
			.renderCall({ action: "claim", paths: ["src/api"] }, theme, { ...CALL_CONTEXT, argsComplete: false })
			.render(80)
			.join(" ");
		expect(line.trimEnd().endsWith("…")).toBe(true);
	});
});

describe("the team block's expanded rows", () => {
	test("claim draws claimed paths and conflicts, and the collapsed line names expand", () => {
		const details: TeamToolDetails = {
			action: "claim",
			claimed: ["src/api"],
			held: ["src/ui by backend"],
		};
		const collapsed = render(details, false).join("\n");
		const expanded = render(details, true).join("\n");
		expect(collapsed).toContain(expandHint(theme));
		expect(expanded).not.toBe(collapsed);
		expect(expanded).toContain("Claimed");
		expect(expanded).toContain("src/api");
		expect(expanded).toContain("Held elsewhere");
		expect(expanded).toContain("src/ui by backend");
		for (const width of [40, 80]) {
			for (const expandedState of [false, true]) {
				for (const line of render(details, expandedState, width)) {
					expect(visibleWidth(line)).toBeLessThanOrEqual(width);
				}
			}
		}
	});

	test("unclaim and leave draw their released paths", () => {
		const unclaim = render({ action: "unclaim", released: ["src/api"], notOwned: ["src/db"] }, true).join("\n");
		expect(unclaim).toContain("Released");
		expect(unclaim).toContain("src/api");
		expect(unclaim).toContain("Not ours");
		expect(unclaim).toContain("src/db");
		const leave = render({ action: "leave", released: ["src/api"] }, true).join("\n");
		expect(leave).toContain("Released");
		expect(leave).toContain("src/api");
	});

	test("discard and withdraw draw ended ids and every kept reason", () => {
		const discarded: TeamToolDetails = {
			action: "discard",
			discarded: ["900-orphan"],
			kept: [
				{ id: "900-held", reason: "held", holder: "backend" },
				{ id: "900-gone", reason: "missing" },
			],
		};
		const discard = render(discarded, true).join("\n");
		expect(discard).toContain("Discarded");
		expect(discard).toContain("900-orphan");
		expect(discard).toContain("Kept");
		expect(discard).toContain("900-held held by backend (live)");
		expect(discard).toContain("900-gone not on this bus");

		const withdrawn = render(
			{
				action: "withdraw",
				discarded: ["900-ask"],
				kept: [{ id: "900-copy", reason: "held", holder: "api-core" }],
			},
			true,
		).join("\n");
		expect(withdrawn).toContain("Withdrawn");
		expect(withdrawn).toContain("900-ask");
		expect(withdrawn).toContain("Kept");
		expect(withdrawn).toContain("900-copy held by api-core (live)");
	});

	test("an empty path/id result stays the collapsed line with no hint", () => {
		const collapsed = render({ action: "claim", claimed: [], held: [] }, false).join("\n");
		expect(collapsed).not.toContain(expandHint(theme));
		expect(collapsed).toContain("Claimed nothing");
	});
});
