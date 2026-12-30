/**
 * The round's two tools (`card`, `team`) against the pack's tool contract: prompt metadata on
 * every channel, declared annotations, the sequential mode they both need, the two renderers, a
 * parameter schema whose action enum and published fields match the shared verb tables both ways,
 * the description that is the table's own words rather than a second copy, and an output schema
 * whose mirror a refused call carries under the same facts.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { Check } from "typebox/value";
import { CARD_TOOL, TEAM_TOOL } from "./tool/names.ts";
import { CARD_VERBS, TEAM_VERBS, type Verbs, verbHelp } from "./tool/verbs.ts";
import { CardOutput } from "./card/output.ts";
import { CardParams } from "./card/params.ts";
import type { BoardStore } from "./card/door.ts";
import type { BoardSession } from "./card/session.ts";
import { TeamOutput } from "./mail/output.ts";
import { TEAM_DESCRIPTION, TEAM_GUIDELINES, TEAM_SNIPPET, TeamParams } from "./mail/params.ts";
import { registerTools as registerMailTools } from "./mail/tools.ts";
import type { BoardDeferred } from "./round/register.ts";
import { createDeferred } from "./round/register.ts";
import { CARD_DESCRIPTION, CARD_GUIDELINES, CARD_SNIPPET, registerTools as registerCardTools } from "./tools.ts";

interface CapturedTool {
	name: string;
	label?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
	parameters?: { properties?: Record<string, { enum?: unknown }> };
	outputSchema?: { properties?: Record<string, unknown> };
	annotations?: Record<string, unknown>;
	executionMode?: unknown;
	exposure?: unknown;
	defaultActive?: unknown;
	renderCall?: unknown;
	renderResult?: unknown;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<Record<string, unknown>>;
}

function captureTools(): CapturedTool[] {
	const tools: CapturedTool[] = [];
	const pi = {
		registerTool: (tool: CapturedTool) => {
			tools.push(tool);
		},
		on: () => () => {},
	} as unknown as ExtensionAPI;
	const defer = { dispatch: { get: () => async () => ({}) } } as unknown as BoardDeferred;
	const memberGate = async () => undefined;
	registerCardTools(pi, {} as BoardSession, { defer, teamGate: memberGate });
	registerMailTools(pi, {} as Parameters<typeof registerMailTools>[1], undefined, memberGate);
	return tools;
}

const tools = captureTools();
const byName = new Map(tools.map((tool) => [tool.name, tool]));

interface VerbCase {
	name: string;
	verbs: Verbs<string>;
	params: unknown;
	description: string;
	snippet: string;
	guidelines: readonly string[];
}

const CASES: readonly VerbCase[] = [
	{
		name: CARD_TOOL,
		verbs: CARD_VERBS,
		params: CardParams,
		description: CARD_DESCRIPTION,
		snippet: CARD_SNIPPET,
		guidelines: CARD_GUIDELINES,
	},
	{
		name: TEAM_TOOL,
		verbs: TEAM_VERBS,
		params: TeamParams,
		description: TEAM_DESCRIPTION,
		snippet: TEAM_SNIPPET,
		guidelines: TEAM_GUIDELINES,
	},
];

describe("the round's tool surface", () => {
	test("registers card and team once each", () => {
		expect(tools.map((tool) => tool.name).sort()).toEqual([CARD_TOOL, TEAM_TOOL].sort());
	});

	for (const toolCase of CASES) {
		describe(toolCase.name, () => {
			const tool = byName.get(toolCase.name);
			if (tool === undefined) throw new Error(`${toolCase.name} was not registered`);

			test("has prompt metadata on every channel, from the table", () => {
				expect(typeof tool.label === "string" && tool.label.trim() !== "").toBe(true);
				expect(tool.description).toBe(toolCase.description);
				expect(String(tool.description)).toContain(verbHelp(toolCase.verbs));
				expect(String(tool.description)).toContain("/team join <label>");
				expect(String(tool.description)).not.toContain("solo board needs no join");
				expect(String(tool.description)).not.toContain("stay hidden");
				expect(tool.promptSnippet).toBe(toolCase.snippet);
				expect(tool.promptGuidelines).toEqual([...toolCase.guidelines]);
				expect(String(tool.promptSnippet).trim()).not.toBe("");
				expect(toolCase.guidelines.length).toBeGreaterThan(0);
				for (const guideline of toolCase.guidelines) expect(guideline.trim()).not.toBe("");
			});

			test("declares the annotations the permission surface reads", () => {
				expect(typeof tool.annotations).toBe("object");
				expect(tool.annotations).not.toBeNull();
				expect(typeof tool.annotations?.readOnlyHint).toBe("boolean");
				expect(typeof tool.annotations?.openWorldHint).toBe("boolean");
				expect(typeof tool.annotations?.destructiveHint).toBe("boolean");
			});

			test("runs sequentially, is registered inactive, and owns both renderers", () => {
				expect(tool.executionMode).toBe("sequential");
				expect(tool.defaultActive).toBe(false);
				expect(tool.exposure).toBeUndefined();
				expect(typeof tool.renderCall).toBe("function");
				expect(typeof tool.renderResult).toBe("function");
			});

			test("publishes the verb table's actions and fields, both ways", () => {
				const properties = tool.parameters?.properties ?? {};
				const actions = properties.action?.enum;
				expect(actions).toEqual([...toolCase.verbs.actions]);
				const published = new Set(Object.keys(properties).filter((key) => key !== "action"));
				const claimed = new Set(Object.values(toolCase.verbs.fields).flat());
				expect([...claimed].filter((field) => !published.has(field))).toEqual([]);
				expect([...published].filter((field) => !claimed.has(field))).toEqual([]);
			});

			test("declares an output schema that can carry error", () => {
				expect(tool.outputSchema).toBeDefined();
				expect("error" in (tool.outputSchema?.properties ?? {})).toBe(true);
			});
		});
	}

	test("card and team each mirror a refused call in structuredContent", async () => {
		const ctx = {} as ExtensionContext;
		const card = byName.get(CARD_TOOL);
		const team = byName.get(TEAM_TOOL);
		if (card === undefined || team === undefined) throw new Error("card or team was not registered");

		const updates: unknown[] = [];
		const cardRefusal = await card.execute(
			"call-1",
			{ action: "bogus" },
			undefined,
			(partial: unknown) => updates.push(partial),
			ctx,
		);
		expect(updates).toEqual([{ content: [], details: undefined }]);
		expect(cardRefusal.isError).toBe(true);
		expect(Check(CardOutput, cardRefusal.structuredContent)).toBe(true);
		expect(cardRefusal.structuredContent).toMatchObject({ error: expect.stringContaining("unknown action") });

		const teamRefusal = await team.execute("call-2", { action: "bogus" }, undefined, undefined, ctx);
		expect(teamRefusal.isError).toBe(true);
		expect(Check(TeamOutput, teamRefusal.structuredContent)).toBe(true);
		expect(teamRefusal.structuredContent).toMatchObject({ error: expect.stringContaining("unknown action") });
	});

	test("solo mode refuses both tools in mirrored structuredContent, before any bus or store work", async () => {
		const ctx = {} as ExtensionContext;
		const gate = async () =>
			"Not on the team: the session bus has no record of this session. Join with `/team join <label>`.";
		const soloTools: CapturedTool[] = [];
		const pi = {
			registerTool: (tool: CapturedTool) => {
				soloTools.push(tool);
			},
			on: () => () => {},
		} as unknown as ExtensionAPI;
		registerCardTools(pi, {} as BoardSession, {
			defer: { dispatch: { get: () => async () => ({}) } } as unknown as BoardDeferred,
			teamGate: gate,
		});
		registerMailTools(pi, {} as Parameters<typeof registerMailTools>[1], undefined, gate);
		const soloCard = soloTools.find((tool) => tool.name === CARD_TOOL);
		const soloTeam = soloTools.find((tool) => tool.name === TEAM_TOOL);
		if (soloCard === undefined || soloTeam === undefined) throw new Error("round tools were not registered");

		const cardRefused = await soloCard.execute("call-1", { action: "list" }, undefined, undefined, ctx);
		expect(cardRefused.isError).toBe(true);
		expect(Check(CardOutput, cardRefused.structuredContent)).toBe(true);
		expect(cardRefused.structuredContent).toMatchObject({
			action: "list",
			code: "not-in-team",
			error: expect.stringContaining("/team join"),
		});

		const teamRefused = await soloTeam.execute("call-2", { action: "standing" }, undefined, undefined, ctx);
		expect(teamRefused.isError).toBe(true);
		expect(Check(TeamOutput, teamRefused.structuredContent)).toBe(true);
		expect(teamRefused.structuredContent).toMatchObject({
			action: "standing",
			code: "not-in-team",
			error: expect.stringContaining("/team join"),
		});
	});

	test("card draws a working row while its call is partial", () => {
		const theme = {
			fg: (_token: string, text: string) => text,
			bold: (text: string) => text,
		} as unknown as Theme;
		const card = byName.get(CARD_TOOL);
		if (card === undefined) throw new Error("card was not registered");
		const render = card.renderResult as (
			result: unknown,
			options: { expanded: boolean; isPartial?: boolean },
			theme: Theme,
			context: unknown,
		) => { render(width: number): string[] };
		const component = render({ content: [], details: undefined }, { expanded: false, isPartial: true }, theme, {
			lastComponent: undefined,
			state: undefined,
			invalidate: () => {},
		});
		expect(component.render(80).join("\n")).toContain("Working…");
	});

	test("card and team each mirror a successful call in structuredContent", async () => {
		const ctx = { cwd: process.cwd() } as ExtensionContext;

		const cardTools: CapturedTool[] = [];
		const cardPi = {
			registerTool: (tool: CapturedTool) => {
				cardTools.push(tool);
			},
			on: () => () => {},
			getAllTools: () => [],
		} as unknown as ExtensionAPI;
		const defer = createDeferred();
		const store = {
			dir: "/tmp/board",
			lockDir: () => "/tmp/board-lock",
			config: () => ({ authority: "person" }),
			mutate: async (id: string) => ({
				ok: true,
				changed: false,
				dropped: false,
				archived: true,
				card: { id },
			}),
		} as unknown as BoardStore;
		const session = {
			defer,
			store: async () => store,
			who: async () => ({ id: "s-1", name: "tester" }),
			now: () => 1_700_000_000_000,
		} as unknown as BoardSession;
		registerCardTools(cardPi, session, { defer, teamGate: async () => undefined });
		const card = cardTools[0];
		if (card === undefined) throw new Error("card was not registered");
		const cardSuccess = await card.execute("call-1", { action: "sweep", id: "4" }, undefined, undefined, ctx);
		expect(cardSuccess.isError).toBeUndefined();
		expect(Check(CardOutput, cardSuccess.structuredContent)).toBe(true);
		expect(cardSuccess.structuredContent).toMatchObject({
			action: "sweep",
			me: { id: "s-1", label: "tester" },
			archive: { already: "4" },
		});

		const teamTools: CapturedTool[] = [];
		const teamPi = {
			registerTool: (tool: CapturedTool) => {
				teamTools.push(tool);
			},
			on: () => () => {},
			exec: async (_command: string, args: string[]) => {
				if (args.includes("--show-toplevel")) return { stdout: process.cwd(), stderr: "", code: 0 };
				if (args.includes("--git-common-dir")) return { stdout: `${process.cwd()}/.git`, stderr: "", code: 0 };
				return { stdout: "", stderr: "", code: 128 };
			},
		} as unknown as ExtensionAPI;
		const status = { me: { id: "s-1", label: "tester" }, onBus: false, sessions: [], claims: [] };
		const bus = {
			start: async () => {},
			status: async () => status,
		} as unknown as Parameters<typeof registerMailTools>[1];
		registerMailTools(teamPi, bus, undefined, async () => undefined);
		const team = teamTools[0];
		if (team === undefined) throw new Error("team was not registered");
		const teamSuccess = await team.execute("call-2", { action: "standing" }, undefined, undefined, ctx);
		expect(teamSuccess.isError).toBeUndefined();
		expect(Check(TeamOutput, teamSuccess.structuredContent)).toBe(true);
		expect(teamSuccess.structuredContent).toMatchObject({ action: "standing", status: { onBus: false } });
	});

	test("both schemas publish one flat object", () => {
		for (const toolCase of CASES) {
			const parameters = byName.get(toolCase.name)?.parameters as { type?: unknown } | undefined;
			expect(parameters?.type, toolCase.name).toBe("object");
			const fields = Object.keys(
				(byName.get(toolCase.name)?.parameters as { properties?: Record<string, unknown> }).properties ?? {},
			);
			expect(fields.length, toolCase.name).toBeGreaterThan(1);
		}
	});
});
