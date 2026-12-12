/**
 * The `web_fetch` tool surface: its execute path, the cache's lifecycle, its refusals, and
 * its renderers.
 *
 * The pipeline's own cases — redirects, charsets, PDFs, the SSRF rules, and the call budget —
 * stay beside the modules they cover in `fetch.test.ts`; this suite is only the tool that
 * composes them.
 */

import { beforeEach, describe, expect, it, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HttpResponse, HttpRunner } from "../http.ts";
import { tempDir, useEnv } from "../../../../../test/helpers/env.ts";
import { createFakePi, emit, fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { htmlResponse } from "../../../../../test/helpers/fixtures/web-access.ts";
import type { FetchResponse } from "./schema.ts";
import { registerFetchTool, TOOL_NAME } from "./tool.ts";

describe("web_fetch tool", () => {
	const DEFAULT_HTML =
		"<html><head><title>Example</title></head><body><article><p>Hello page</p></article></body></html>";
	const ctx = { cwd: tempDir("web-access-fetch-cwd-"), mode: "tui", hasUI: true };

	interface FetchTool {
		execute: (
			id: string,
			params: Record<string, unknown>,
			signal?: AbortSignal,
			onUpdate?: unknown,
			context?: unknown,
		) => Promise<{
			content: Array<{ type: string; text: string }>;
			details: FetchResponse;
			structuredContent: FetchResponse;
			isError?: boolean;
		}>;
	}

	function installTool(runner?: HttpRunner) {
		const { pi, tools } = createFakePi();
		registerFetchTool(pi, { http: runner });
		return { pi, tool: tools.get(TOOL_NAME) as FetchTool };
	}

	function httpResponse(overrides: Partial<HttpResponse> = {}): HttpResponse {
		return { ...htmlResponse(DEFAULT_HTML, "https://1.1.1.1/page"), ...overrides };
	}

	beforeEach(() => {
		useEnv({ PI_CODING_AGENT_DIR: tempDir("web-access-fetch-agent-") });
	});

	test("registers web_fetch as a direct, active, parallel, read-only tool", () => {
		const { pi, tools } = createFakePi();
		registerFetchTool(pi);
		const tool = tools.get(TOOL_NAME);
		expect(tool).toBeDefined();
		expect(tool.exposure).toBeUndefined();
		expect(tool.defaultActive).toBeUndefined();
		expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: true });
		expect(tool.executionMode).toBeUndefined();
		expect(tool.outputSchema).toBeDefined();
	});

	test("execute returns the page text, details, and matching structuredContent", async () => {
		const { tool } = installTool(() => Promise.resolve(httpResponse()));

		const result = await tool.execute("call-1", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);
		const page = result.details;
		expect(result.content[0].text).toContain("Title: Example");
		expect(result.content[0].text).toContain("Hello page");
		expect(page.title).toBe("Example");
		expect(page.cached).toBe(false);
		expect(page.error).toBe("");
		expect(page.matches).toEqual([]);
		expect(page.matchesTruncated).toBe(false);
		expect(result.structuredContent).toEqual(result.details);
	});

	test("keeps the paging hint and exposes the next index in details", async () => {
		const long = `<html><head><title>Long</title></head><body><article><p>${"word ".repeat(60_000)}</p></article></body></html>`;
		const { tool } = installTool(() => Promise.resolve(htmlResponse(long, "https://1.1.1.1/long")));

		const result = await tool.execute("call-long", { url: "https://1.1.1.1/long" }, undefined, undefined, ctx);
		const page = result.details;
		expect(page.truncated).toBe(true);
		expect(page.nextIndex).toBeGreaterThan(0);
		expect(result.content[0].text).toContain(`call web_fetch again with startIndex=${page.nextIndex}`);
		expect(Array.from(result.content[0].text).length).toBeLessThanOrEqual(20_000);

		const next = await tool.execute(
			"call-long-2",
			{ url: "https://1.1.1.1/long", startIndex: page.nextIndex },
			undefined,
			undefined,
			ctx,
		);
		expect(next.details.startIndex).toBe(page.nextIndex);
		expect(next.details.text.length).toBeGreaterThan(0);
	});

	test("find returns matching passages with offsets", async () => {
		const { tool } = installTool(() => Promise.resolve(httpResponse()));

		const result = await tool.execute(
			"call-2",
			{ url: "https://1.1.1.1/page", find: ["Hello"] },
			undefined,
			undefined,
			ctx,
		);
		const page = result.details;
		expect(result.content[0].text).toContain("Matches for");
		expect(page.matches).toHaveLength(1);
		expect(page.matches[0].passage).toContain("Hello page");
		expect(page.matchesTruncated).toBe(false);
	});

	test("notes when a find result hit the match cap", async () => {
		const body = `<html><head><title>Many</title></head><body><article><p>${"hit ".repeat(50)}</p></article></body></html>`;
		const { tool } = installTool(() => Promise.resolve(htmlResponse(body, "https://1.1.1.1/many")));

		const result = await tool.execute(
			"call-find-cap",
			{ url: "https://1.1.1.1/many", find: ["hit"], maxMatches: 3 },
			undefined,
			undefined,
			ctx,
		);
		const page = result.details;

		expect(page.matches).toHaveLength(3);
		expect(page.matchesTruncated).toBe(true);
		expect(result.content[0].text).toContain("raise maxMatches");
	});

	test("notes when the character budget hid matches", async () => {
		const paragraph = `<p>hit ${"x".repeat(150)}</p>`;
		const body = `<html><head><title>Many</title></head><body><article>${paragraph.repeat(10)}</article></body></html>`;
		const { tool } = installTool(() => Promise.resolve(htmlResponse(body, "https://1.1.1.1/many")));

		const result = await tool.execute(
			"call-find-budget",
			{ url: "https://1.1.1.1/many", find: ["hit"], maxMatches: 10, contextChars: 150, maxChars: 400 },
			undefined,
			undefined,
			ctx,
		);
		const page = result.details;

		expect(page.matches.length).toBeLessThan(10);
		expect(page.matchesTruncated).toBe(true);
		expect(Array.from(result.content[0].text).length).toBeLessThanOrEqual(400);
		expect(result.content[0].text).toContain(`showing ${page.matches.length} of 10 matches`);
	});

	test("serves a second call from the cache without refetching", async () => {
		let calls = 0;
		const { tool } = installTool(() => {
			calls++;
			return Promise.resolve(httpResponse());
		});

		const first = await tool.execute("call-3", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);
		const second = await tool.execute("call-4", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);

		expect(calls).toBe(1);
		expect(first.details.cached).toBe(false);
		expect(second.details.cached).toBe(true);
	});

	test("clears the cache on session_start and session_shutdown", async () => {
		let calls = 0;
		const { pi, tool } = installTool(() => {
			calls++;
			return Promise.resolve(httpResponse());
		});

		await tool.execute("call-c1", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);
		await emit(pi, "session_start", { type: "session_start" }, ctx);
		await tool.execute("call-c2", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);
		await emit(pi, "session_shutdown", { type: "session_shutdown" }, ctx);
		await tool.execute("call-c3", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);

		expect(calls).toBe(3);
	});

	test("refresh bypasses the cache", async () => {
		let calls = 0;
		const { tool } = installTool(() => {
			calls++;
			return Promise.resolve(httpResponse());
		});

		await tool.execute("call-5", { url: "https://1.1.1.1/page" }, undefined, undefined, ctx);
		const refreshed = await tool.execute(
			"call-6",
			{ url: "https://1.1.1.1/page", refresh: true },
			undefined,
			undefined,
			ctx,
		);

		expect(calls).toBe(2);
		expect(refreshed.details.cached).toBe(false);
	});

	test("does not cache a POST and passes method/body/headers", async () => {
		let calls = 0;
		const seen: Array<{ method?: string; body?: string }> = [];
		const { tool } = installTool((request) => {
			calls++;
			seen.push({ method: request.method, body: request.body });
			return Promise.resolve(httpResponse());
		});

		const args = {
			url: "https://1.1.1.1/page",
			method: "POST" as const,
			body: "{}",
			headers: { "Content-Type": "application/json" },
		};
		await tool.execute("call-post-1", args, undefined, undefined, ctx);
		const second = await tool.execute("call-post-2", args, undefined, undefined, ctx);

		expect(calls).toBe(2);
		expect(second.details.cached).toBe(false);
		expect(seen[0]).toEqual({ method: "POST", body: "{}" });
	});

	test("names the stage and the config key when the whole call runs out of its budget", async () => {
		// The section's own `timeoutMs` (1 s is its floor), and a runner that never answers.
		const cwd = tempDir("web-access-budget-cwd-");
		mkdirSync(join(cwd, ".pi"), { recursive: true });
		writeFileSync(join(cwd, ".pi", "bytefly.json"), JSON.stringify({ "web-access": { fetch: { timeoutMs: 1000 } } }));
		const { tool } = installTool(() => new Promise(() => undefined));

		const result = await tool.execute("call-budget", { url: "https://1.1.1.1/page" }, undefined, undefined, {
			...ctx,
			cwd,
		});

		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("ran out of its 1000 ms budget at the read stage");
		expect(result.details.error).toContain("(web-access.fetch.timeoutMs)");
		expect(result.details.error).toContain("it got as far as read");
	});

	test("refuses an internal target without calling the runner", async () => {
		const { tool } = installTool(() => {
			throw new Error("the runner must not be called");
		});

		const result = await tool.execute("call-12", { url: "http://127.0.0.1/" }, undefined, undefined, ctx);
		expect(result.details.error).toMatch(/Refusing to fetch internal/);
		expect(result.isError).toBe(true);
	});

	test("rejects a missing url before any request", async () => {
		const { tool } = installTool(() => {
			throw new Error("the runner must not be called");
		});

		await expect(tool.execute("call-13", {}, undefined, undefined, ctx)).rejects.toThrow("url is required");
	});

	function renderer(): {
		renderCall: (args: unknown, theme: unknown, context: unknown) => { render: (width: number) => string[] };
		renderResult: (
			result: unknown,
			options: { expanded: boolean; isPartial?: boolean },
			theme: unknown,
			context: unknown,
		) => { render: (width: number) => string[] };
	} {
		const { pi, tools } = createFakePi();
		registerFetchTool(pi);
		return tools.get(TOOL_NAME);
	}

	const renderPage = (overrides: Partial<FetchResponse> = {}): FetchResponse => ({
		url: "https://x/",
		finalUrl: "https://x/",
		title: "",
		status: 200,
		contentType: "text/html",
		text: "",
		totalChars: 0,
		startIndex: 0,
		nextIndex: 0,
		truncated: false,
		cached: false,
		matches: [],
		matchesTruncated: false,
		fetchedAt: "now",
		error: "",
		...overrides,
	});

	const rendered = (component: { render: (width: number) => string[] }): { lines: string[]; text: string } => {
		const lines = component.render(80);
		return { lines, text: lines.join("\n") };
	};

	it("humanizes the char count, status, cache marker, and redirect target", () => {
		const tool = renderer();
		const { text } = rendered(
			tool.renderResult(
				{
					details: renderPage({ title: "Pi\u001b[31m\nHome", totalChars: 12_345, cached: true }),
					content: [{ type: "text", text: "" }],
				},
				{ expanded: false },
				fakeTheme,
				{ lastComponent: undefined },
			),
		);
		expect(text).toContain("12k chars");
		expect(text).toContain("200");
		expect(text).toContain("(cached)");
		expect(text).not.toContain("\u001b");

		const moved = rendered(
			tool.renderResult(
				{ details: renderPage({ title: "Moved", finalUrl: "https://x/new" }), content: [{ type: "text", text: "" }] },
				{ expanded: false },
				fakeTheme,
				{ lastComponent: undefined },
			),
		);
		expect(moved.text).toContain("https://x/new");
	});

	it("renders a live fetching line while partial", () => {
		const tool = renderer();
		const context = {
			args: { url: "https://example.com/a" },
			lastComponent: undefined,
			state: {},
			invalidate: () => {},
		};
		const { text } = rendered(
			tool.renderResult({ details: undefined, content: [] }, { expanded: false, isPartial: true }, fakeTheme, context),
		);
		expect(text).toContain("Fetching example.com");
		tool.renderResult(
			{ details: renderPage(), content: [{ type: "text", text: "" }] },
			{ expanded: false },
			fakeTheme,
			context,
		);
	});
});
