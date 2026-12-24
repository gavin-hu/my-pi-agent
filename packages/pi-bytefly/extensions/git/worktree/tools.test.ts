import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import type { WorktreeState } from "./state.ts";
import { registerTools, type WorktreeDetails } from "./tools.ts";

const theme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

type RenderResult = (
	result: { content: ReadonlyArray<{ type: "text"; text: string }>; details: WorktreeDetails },
	options: { expanded: boolean },
	theme: Theme,
	context: { lastComponent?: unknown },
) => { render(width: number): string[] };

function renderWorktreeResult(details: WorktreeDetails, expanded = true): string {
	let render: RenderResult | undefined;
	const pi = {
		registerTool: (tool: unknown) => {
			render = (tool as { renderResult?: RenderResult }).renderResult;
		},
	} as unknown as ExtensionAPI;
	registerTools(pi);
	if (render === undefined) throw new Error("worktree tool did not register a renderer");
	const component = render({ content: [{ type: "text", text: "" }], details }, { expanded }, theme, {});
	return component.render(120).join("\n");
}

const state: WorktreeState = {
	active: true,
	name: "bad\u001b[31mname",
	path: "/repo/.pi/worktrees/na\u001b[31mme",
	branch: "worktree-br\u001b[31m",
	repoRoot: "/repo",
	baseRef: "origin/main",
	baseRefMode: "fresh",
	createdByUs: true,
};

describe("worktree tool renderer untrusted paths", () => {
	test("sanitizes a managed list row", () => {
		const output = renderWorktreeResult({
			action: "list",
			active: null,
			inactiveOverrides: [],
			managed: [
				{
					name: "bad\u001b[31mname",
					path: "p",
					branch: "br\u001b]8;;evil\u0007anch",
					marks: ["clean"],
				},
			],
		});
		expect(output).not.toContain("\u001b");
		expect(output).not.toContain("\u0007");
		expect(output).toContain("badname");
		expect(output).toContain("branch");
	});

	test("sanitizes enter, exit handoff and prune paths", () => {
		const entered = renderWorktreeResult({ action: "enter", state });
		expect(entered).not.toContain("\u001b");
		expect(entered).toContain("worktree-br");
		expect(entered).toContain(join(".pi", "worktrees", "name"));

		const exited = renderWorktreeResult({
			action: "exit",
			state: { ...state, active: false },
			removed: true,
			handoff: {
				branch: "work\u001b[31m",
				base: "main\u001b[31m",
				ref: "origin/main\u001b[31m",
				ahead: 2,
				merged: false,
			},
		});
		expect(exited).not.toContain("\u001b");
		expect(exited).toContain("  merge:  git switch main && git merge --no-ff work");

		const pruned = renderWorktreeResult({
			action: "prune",
			removed: ["/repo/.pi/worktrees/removed\u001b[31m"],
			kept: ["/repo/.pi/worktrees/kept\u001b]8;;x\u0007"],
		});
		expect(pruned).not.toContain("\u001b");
		expect(pruned).not.toContain("\u0007");
	});
});
