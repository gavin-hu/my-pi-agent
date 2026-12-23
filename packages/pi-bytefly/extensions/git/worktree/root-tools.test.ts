import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type BuiltinFactory, ROOT_TOOL_NAMES, registerRootTools } from "./root-tools.ts";

interface Registered {
	name: string;
	label?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
	parameters?: unknown;
	outputSchema?: unknown;
	annotations?: unknown;
	prepareArguments?: unknown;
	renderCall?: unknown;
	renderResult?: unknown;
	defaultActive?: unknown;
	execute: (id: string, params: unknown, signal?: unknown, onUpdate?: unknown, ctx?: unknown) => Promise<unknown>;
}

function capturePi(): { pi: ExtensionAPI; tools: Map<string, Registered> } {
	const tools = new Map<string, Registered>();
	const pi = {
		registerTool: (tool: unknown) => {
			const registered = tool as Registered;
			tools.set(registered.name, registered);
		},
		getSettings: () => ({}),
	} as unknown as ExtensionAPI;
	return { pi, tools };
}

function stubFactory(root: string, seen?: Array<{ name: string; cwd: string }>): BuiltinFactory {
	return (name) => {
		const template = {
			name,
			label: `label-${name}`,
			description: `description-${name}`,
			promptSnippet: `snippet-${name}`,
			promptGuidelines: [`guideline-${name}`],
			parameters: { type: "object", properties: { path: { type: "string" } } },
			outputSchema: { type: "object" },
			annotations: { readOnlyHint: true, openWorldHint: false },
			prepareArguments: (args: unknown) => args,
			renderCall: () => `call-${name}`,
			renderResult: () => `result-${name}`,
			execute: async (
				_id: string,
				_params: unknown,
				_signal?: unknown,
				_onUpdate?: unknown,
				ctx?: { cwd?: string },
			) => {
				seen?.push({ name, cwd: ctx?.cwd ?? "" });
				return { content: [{ type: "text", text: `${name}@${ctx?.cwd ?? ""}` }], details: { root } };
			},
		};
		return template as unknown as ReturnType<BuiltinFactory>;
	};
}

describe("worktree root tool overrides", () => {
	test("register every path-taking built-in and preserve its metadata", () => {
		const { pi, tools } = capturePi();
		registerRootTools(
			pi,
			{ getRoot: () => "/worktree", getSkipOverrides: () => [] },
			{ createBuiltin: stubFactory("/worktree") },
		);

		expect([...tools.keys()].sort()).toEqual([...ROOT_TOOL_NAMES].sort());
		for (const name of ROOT_TOOL_NAMES) {
			const tool = tools.get(name);
			expect(tool).toBeDefined();
			expect(tool?.label).toBe(`label-${name}`);
			expect(tool?.description).toBe(`description-${name}`);
			expect(tool?.promptSnippet).toBe(`snippet-${name}`);
			expect(tool?.promptGuidelines).toEqual([`guideline-${name}`]);
			expect(tool?.parameters).toBeDefined();
			expect(tool?.outputSchema).toEqual({ type: "object" });
			expect(tool?.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
			expect(typeof tool?.prepareArguments).toBe("function");
			expect(typeof tool?.renderCall).toBe("function");
			expect(typeof tool?.renderResult).toBe("function");
			expect(tool?.defaultActive).toBe(false);
		}
	});

	test("skip a named override and re-root the built-in execute", async () => {
		const { pi, tools } = capturePi();
		const seen: Array<{ name: string; cwd: string }> = [];
		registerRootTools(
			pi,
			{ getRoot: () => "/worktree", getSkipOverrides: () => ["read"] },
			{ createBuiltin: stubFactory("/worktree", seen) },
		);

		expect(tools.has("read")).toBe(false);
		expect(tools.size).toBe(ROOT_TOOL_NAMES.length - 1);

		const result = await tools.get("grep")?.execute("call", { pattern: "x" }, undefined, undefined, {
			cwd: "/main",
		});
		expect(seen).toEqual([{ name: "grep", cwd: "/worktree" }]);
		expect(result).toEqual({
			content: [{ type: "text", text: "grep@/worktree" }],
			details: { root: "/worktree" },
		});
	});
});
