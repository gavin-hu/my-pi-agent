import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { Text, visibleWidth } from "@earendil-works/pi-tui";
import type { WorktreeCancelledDetails } from "./result.ts";
import type { WorktreeState } from "./state.ts";
import { createWorktreeRuntime } from "./runtime.ts";
import { registerTools, type WorktreeDetails } from "./tools.ts";

type RenderDetails = WorktreeDetails | WorktreeCancelledDetails;

type RenderResult = (
	result: { content: ReadonlyArray<{ type: "text"; text: string }>; details: RenderDetails },
	options: { expanded: boolean },
	theme: Theme,
	context: { lastComponent?: unknown },
) => { render(width: number): string[] };

interface RenderDraw {
	lines: string[];
	roles: Set<string>;
	component: unknown;
}

function renderWorktree(
	details: RenderDetails,
	options: { expanded?: boolean; text?: string; width?: number } = {},
): RenderDraw {
	const roles = new Set<string>();
	const theme = {
		fg: (token: string, text: string) => {
			roles.add(token);
			return text;
		},
		bold: (text: string) => text,
	} as unknown as Theme;
	let render: RenderResult | undefined;
	const pi = {
		registerTool: (tool: unknown) => {
			render = (tool as { renderResult?: RenderResult }).renderResult;
		},
	} as unknown as ExtensionAPI;
	registerTools(pi, createWorktreeRuntime(pi));
	if (render === undefined) throw new Error("worktree tool did not register a renderer");
	const component = render(
		{ content: [{ type: "text", text: options.text ?? "" }], details },
		{ expanded: options.expanded ?? true },
		theme,
		{},
	);
	return { lines: component.render(options.width ?? 120), roles, component };
}

function renderWorktreeResult(details: WorktreeDetails, expanded = true): string {
	return renderWorktree(details, { expanded }).lines.join("\n");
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

	test("draws the active isolation and inactive overrides before managed rows", () => {
		const draw = renderWorktree(
			{
				action: "list",
				active: {
					path: `/repo/${"x".repeat(120)}\u001b[31m/name`,
					branch: "worktree-br\u001b[31m",
					borrowed: true,
				},
				inactiveOverrides: ["git\u001b[31m", "goal\u0007"],
				managed: [],
			},
			{ width: 60 },
		);
		const output = draw.lines.join("\n");
		expect(output).not.toContain("\u001b");
		expect(output).not.toContain("\u0007");
		expect(output).toContain("worktree-br");
		expect(output).toContain("inherited");
		expect(output).toContain("not isolated: git, goal");
		expect(draw.lines.every((line) => visibleWidth(line) <= 60)).toBe(true);
		expect(draw.roles.has("warning")).toBe(true);
	});

	test("renders a cancelled enter or exit as a sanitized warn line built at width", () => {
		const draw = renderWorktree(
			{ cancelled: true },
			{
				expanded: false,
				width: 40,
				text: `Declined \u001b[31mevil\u0007 choice ${"with a long tail ".repeat(4)}`,
			},
		);
		const output = draw.lines.join("\n");
		expect(draw.component instanceof Text).toBe(false);
		expect(draw.roles.has("warning")).toBe(true);
		expect(output).not.toContain("\u001b");
		expect(output).not.toContain("\u0007");
		expect(output).toContain("Declined evil choice");
		expect(output).toContain("…");
		expect(draw.lines.every((line) => visibleWidth(line) <= 40)).toBe(true);
	});
});
