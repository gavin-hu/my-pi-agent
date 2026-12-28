/**
 * The `code_review` tool's results: the details a script reads, the rows the transcript draws,
 * and the close that refuses while the page still holds a draft.
 */

import { describe, expect, test } from "bun:test";
import { Text, visibleWidth } from "@earendil-works/pi-tui";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { CODEBASE_POLICY } from "./contribution.ts";
import type { ReviewComment } from "./comment/store.ts";
import type { ReviewSession, ReviewStatus } from "./comment/session.ts";
import { registerReviewTool } from "./tools.ts";
import { ACTION_FIELDS, REVIEW_ACTIONS } from "./schema.ts";

interface Registered {
	name: string;
	label?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
	parameters?: Record<string, unknown>;
	outputSchema?: Record<string, unknown>;
	annotations?: Record<string, unknown>;
	exposure?: unknown;
	executionMode?: unknown;
	defaultActive?: unknown;
	renderCall?: unknown;
	renderResult?: unknown;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<{
		content: Array<{ type: string; text?: string }>;
		details?: Record<string, unknown>;
		structuredContent?: Record<string, unknown>;
		isError?: boolean;
	}>;
}

function setup(status: Partial<ReviewStatus>, sent: readonly ReviewComment[] = []) {
	const current: ReviewStatus = {
		url: "http://127.0.0.1:4111/code/review/new?scope=change",
		preset: "change",
		scope: { from: { kind: "rev", ref: "main" }, to: { kind: "tree" } },
		label: "main → working tree",
		files: 1,
		comments: 0,
		drafts: 0,
		sent: 0,
		reviewed: 0,
		...status,
	};
	let closed = false;
	const session = {
		open: async () => ({
			kind: "open",
			status: current,
		}),
		status: async () => current,
		sent: () => sent,
		part: () => {
			throw new Error("not used");
		},
		close: async () => {
			closed = true;
		},
	} as unknown as ReviewSession;
	const registered: Registered[] = [];
	const pi = {
		registerTool: (tool: Registered) => {
			registered.push(tool);
		},
	} as unknown as Pick<ExtensionAPI, "registerTool">;
	registerReviewTool(pi, async () => session);
	const tool = registered[0];
	if (tool === undefined) throw new Error("code_review was not registered");
	const call = (args: Record<string, unknown>) =>
		tool.execute("call-1", args, undefined, undefined, {} as ExtensionContext);
	return { call, tool, closed: () => closed };
}

const THEME = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
} as unknown as Theme;

type Rendered = { render(width: number): string[] };

function drawResult(
	tool: Registered,
	args: Record<string, unknown>,
	result: { content: Array<{ type: string; text?: string }>; details?: Record<string, unknown>; isError?: boolean },
	options: { expanded: boolean; isPartial?: boolean },
	lastComponent?: unknown,
): Rendered {
	const render = tool.renderResult as (
		result: unknown,
		options: unknown,
		theme: Theme,
		context: Record<string, unknown>,
	) => Rendered;
	return render(result, options, THEME, {
		lastComponent,
		args,
		state: undefined,
		invalidate: () => {},
		cwd: "/repo",
	});
}

describe("the code_review tool surface", () => {
	test("declares prompt metadata, annotations, sequential mode and an error-carrying output schema", () => {
		const { tool } = setup({});
		expect(tool.name).toBe("code_review");
		for (const field of ["label", "description", "promptSnippet"] as const) {
			expect(typeof tool[field] === "string" && (tool[field] as string).trim() !== "", field).toBe(true);
		}
		expect(Array.isArray(tool.promptGuidelines)).toBe(true);
		expect((tool.promptGuidelines as unknown[]).length).toBeGreaterThan(0);
		expect(tool.executionMode).toBe("sequential");
		expect(tool.defaultActive).toBeUndefined();
		expect(tool.annotations).toMatchObject({ readOnlyHint: false, openWorldHint: false });
		expect(typeof tool.annotations?.destructiveHint).toBe("boolean");
		expect(typeof tool.renderCall).toBe("function");
		expect(typeof tool.renderResult).toBe("function");
		const output = (tool.outputSchema as { properties?: Record<string, unknown> }).properties ?? {};
		expect("error" in output).toBe(true);
	});

	test("is a stated routing exemption in its own policy contribution, because plan mode refuses it", () => {
		const { tool } = setup({});
		expect(tool.exposure).toBe("deferred");
		expect(Object.prototype.hasOwnProperty.call(CODEBASE_POLICY.routeExempt ?? {}, tool.name)).toBe(true);
		expect((CODEBASE_POLICY.routeExempt?.[tool.name] ?? "").trim()).not.toBe("");
	});

	test("publishes exactly the fields its action table claims, both ways", () => {
		const { tool } = setup({});
		const properties = Object.keys((tool.parameters as { properties?: Record<string, unknown> }).properties ?? {});
		const published = new Set(properties.filter((key) => key !== "action"));
		const claimed = new Set(Object.values(ACTION_FIELDS).flat());
		expect([...claimed].filter((field) => !published.has(field))).toEqual([]);
		expect([...published].filter((field) => !claimed.has(field))).toEqual([]);
		const actions = (tool.parameters as { properties?: { action?: { enum?: unknown } } }).properties?.action?.enum;
		expect(actions).toEqual([...REVIEW_ACTIONS]);
	});

	test("reports a partial result and draws a working row while the call runs", async () => {
		const { tool } = setup({});
		const updates: unknown[] = [];
		const result = await tool.execute(
			"call-1",
			{ action: "status" },
			undefined,
			(partial: unknown) => updates.push(partial),
			{} as ExtensionContext,
		);
		expect(updates).toEqual([{ content: [], details: undefined }]);
		expect(result.details).toMatchObject({ open: true });

		const component = drawResult(
			tool,
			{ action: "status" },
			{ content: [], details: undefined },
			{ expanded: false, isPartial: true },
		);
		expect(component.render(80).join("\n")).toContain("Working…");
	});

	test("builds result rows at the drawn width, clipping URLs and dropping count cells deliberately", async () => {
		const longUrl = `http://127.0.0.1:4111/code/review/new?scope=change&marker=${"x".repeat(80)}&tail=end`;
		const opened = setup({ url: longUrl });
		const openResult = await opened.call({ action: "open" });
		const open = drawResult(opened.tool, { action: "open" }, openResult, { expanded: false });
		expect(open).not.toBeInstanceOf(Text);
		const openLines = open.render(40);
		expect(openLines).toHaveLength(1);
		expect(visibleWidth(openLines[0] ?? "")).toBeLessThanOrEqual(40);
		expect(openLines[0]).toContain("http://");
		expect(openLines[0]).toContain("tail=end");
		expect(openLines[0]).toContain("…");

		const problem = setup({
			problem: `the base ref does not resolve and ${"perhaps the branch moved away".repeat(4)}`,
		});
		const problemResult = await problem.call({ action: "open" });
		const problemLines = drawResult(problem.tool, { action: "open" }, problemResult, { expanded: false }).render(40);
		expect(problemLines).toHaveLength(1);
		expect(visibleWidth(problemLines[0] ?? "")).toBeLessThanOrEqual(40);
		expect(problemLines[0]).toContain("…");

		const status = setup({});
		const statusResult = await status.call({ action: "status" });
		const statusLines = drawResult(status.tool, { action: "status" }, statusResult, { expanded: false }).render(24);
		const statusText = statusLines.join("\n");
		expect(statusLines).toHaveLength(1);
		expect(visibleWidth(statusLines[0] ?? "")).toBeLessThanOrEqual(24);
		expect(statusText).toContain("1 file");
		expect(statusText).toContain("…");
		expect(statusText).not.toContain("0 comments on the page");
	});

	test("clips long comment rows and shows the rest behind expand", async () => {
		const sent: ReviewComment[] = Array.from({ length: 5 }, (_, index) => ({
			id: `c${index}`,
			rel: "src/app.ts",
			line: 2,
			side: "new",
			body: `rename the export ${index} ${"with a long explanation that will not fit in a narrow row".repeat(2)}`,
			state: "sent",
			at: 1,
		}));
		const comments = setup({ sent: 5, comments: 5 }, sent);
		const result = await comments.call({ action: "comments" });

		const collapsedComponent = drawResult(comments.tool, { action: "comments" }, result, { expanded: false });
		expect(collapsedComponent).not.toBeInstanceOf(Text);
		const collapsed = collapsedComponent.render(40);
		expect(collapsed).toHaveLength(4);
		for (const line of collapsed) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
		expect(collapsed[0]).toContain("src/app.ts:2 (new)");
		expect(collapsed[0]).toContain("…");
		expect(collapsed[3]).toContain("2 more");

		const expanded = drawResult(comments.tool, { action: "comments" }, result, { expanded: true }).render(40);
		expect(expanded).toHaveLength(5);
		for (const line of expanded) expect(visibleWidth(line)).toBeLessThanOrEqual(40);
		expect(expanded.join("\n")).toContain("rename the export 4");

		const reused = drawResult(comments.tool, { action: "comments" }, result, { expanded: false }, collapsedComponent);
		expect(reused).toBe(collapsedComponent);
	});
});

describe("the code_review tool", () => {
	test("open answers the URL and its details, and status draws the counts row", async () => {
		const { call } = setup({});
		const opened = await call({ action: "open" });
		expect(opened.details).toMatchObject({ open: true, url: "http://127.0.0.1:4111/code/review/new?scope=change" });
		expect(opened.content.map((part) => part.text).join("\n")).toContain("Review page:");

		const status = await call({ action: "status" });
		expect(status.content.map((part) => part.text).join("\n")).toContain("1 file");
		expect(status.content.map((part) => part.text).join("\n")).toContain("0 comments on the page");
		expect(status.details).toMatchObject({ open: true, files: 1, comments: 0, sent: 0, reviewed: 0 });
	});

	test("comments answer the sent list and its details carry every comment", async () => {
		const sent: ReviewComment[] = [
			{ id: "c1", rel: "src/app.ts", line: 2, side: "new", body: "rename the export", state: "sent", at: 1 },
		];
		const { call } = setup({ sent: 1, comments: 1 }, sent);
		const comments = await call({ action: "comments" });
		expect(comments.content.map((part) => part.text).join("\n")).toContain("Review comments sent (1)");
		expect(comments.content.map((part) => part.text).join("\n")).toContain("src/app.ts:2 (new)");
		expect(comments.details).toMatchObject({
			list: [{ rel: "src/app.ts", line: 2, side: "new", body: "rename the export" }],
		});
	});

	test("close refuses while a draft is on the page and closes once it is sent", async () => {
		const draft = setup({ comments: 1, drafts: 1 });
		const refused = await draft.call({ action: "close" });
		expect(refused.isError).toBe(true);
		expect(refused.content.map((part) => part.text).join("\n")).toContain("1 comment is still a draft");
		expect(refused.structuredContent).toMatchObject({ error: expect.stringContaining("1 comment is still a draft") });
		expect(draft.closed()).toBe(false);

		const ready = setup({ comments: 1, sent: 1 });
		const closed = await ready.call({ action: "close" });
		expect(closed.isError).toBeUndefined();
		expect(closed.content.map((part) => part.text).join("\n")).toBe("Review closed.");
		expect(closed.details).toMatchObject({ open: false });
		expect(closed.structuredContent).toMatchObject({ open: false });
		expect(ready.closed()).toBe(true);
	});
});
