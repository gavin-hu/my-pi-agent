/**
 * The `read_doc` handler: extraction, paging, caching, config ceilings, refusals, and abort
 * propagation through the test extraction seam.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_CHECKOUT, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { registerReadTool, type ExtractionRequest, type ReadToolDeps } from "./tool.ts";

interface ToolResult {
	isError?: boolean;
	content: Array<{ type: string; text?: string }>;
	details?: Record<string, unknown>;
	structuredContent?: Record<string, unknown>;
}

interface RegisteredTool {
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: AbortSignal | undefined,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<ToolResult>;
}

const roots: string[] = [];

function dir(...parts: string[]): string {
	const base = mkdtempSync(join(tmpdir(), "bytefly-file-read-tool-"));
	roots.push(base);
	const full = join(base, ...parts);
	mkdirSync(full, { recursive: true });
	return full;
}

function ctxOf(cwd: string): ExtensionContext {
	return { cwd } as unknown as ExtensionContext;
}

function captureTool(deps: ReadToolDeps = {}): { tool: RegisteredTool; requests: ExtractionRequest[] } {
	const tools: RegisteredTool[] = [];
	const requests: ExtractionRequest[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => tools.push(tool),
	} as unknown as ExtensionAPI;
	registerReadTool(pi, {
		...deps,
		extract: async (request) => {
			requests.push(request);
			return deps.extract ? deps.extract(request) : "stub";
		},
	});
	const tool = tools[0];
	if (!tool) throw new Error("read_doc was not registered");
	return { tool, requests };
}

const savedAgentDir = process.env.PI_CODING_AGENT_DIR;
const savedRoot = process.env[ENV_ROOT];
const savedCheckout = process.env[ENV_CHECKOUT];
let agentDir = "";

beforeEach(() => {
	agentDir = dir("agent");
	process.env.PI_CODING_AGENT_DIR = agentDir;
	delete process.env[ENV_ROOT];
	delete process.env[ENV_CHECKOUT];
});

afterAll(() => {
	if (savedAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = savedAgentDir;
	if (savedRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = savedRoot;
	if (savedCheckout === undefined) delete process.env[ENV_CHECKOUT];
	else process.env[ENV_CHECKOUT] = savedCheckout;
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("read_doc execute", () => {
	test("returns the extracted page with mirrored details and structured content", async () => {
		const root = dir();
		writeFileSync(join(root, "doc.pdf"), "pdf bytes");
		const text = "a".repeat(250);
		const { tool, requests } = captureTool({ timeoutMs: 1_234, extract: async () => text });
		const result = await tool.execute(
			"call",
			{ path: "doc.pdf", maxChars: 200 },
			undefined,
			undefined,
			ctxOf(root),
		);
		expect(result.isError).toBeUndefined();
		expect(result.details).toEqual({
			path: "doc.pdf",
			format: "pdf",
			bytes: 9,
			chars: 250,
			startIndex: 0,
			nextIndex: 200,
			truncated: true,
			text: "a".repeat(200),
		});
		expect(result.structuredContent).toEqual(result.details);
		expect(result.content[0].text).toContain("Path: doc.pdf\nFormat: PDF\nSize: 9 bytes");
		expect(result.content[0].text).toContain("truncated at 200 of 250 characters");
		expect(requests).toHaveLength(1);
		expect(requests[0].timeoutMs).toBe(1_234);
		expect(requests[0].format.id).toBe("pdf");
		expect(requests[0].display).toBe("doc.pdf");
	});

	test("respects the configured maxChars ceiling and timeout", async () => {
		const root = dir("project");
		mkdirSync(join(root, ".pi"), { recursive: true });
		writeFileSync(
			join(root, ".pi", "bytefly.json"),
			JSON.stringify({ "file-read": { maxChars: 200, extractTimeoutMs: 4_500 } }),
		);
		writeFileSync(join(root, "doc.pdf"), "pdf");
		const { tool, requests } = captureTool({ extract: async () => "b".repeat(500) });
		const result = await tool.execute(
			"call",
			{ path: "doc.pdf", maxChars: 400 },
			undefined,
			undefined,
			ctxOf(root),
		);
		expect(result.details).toMatchObject({ chars: 500, startIndex: 0, nextIndex: 200, truncated: true });
		expect((result.details?.text as string).length).toBe(200);
		expect(requests[0].timeoutMs).toBe(4_500);
	});

	test("reuses the cached extraction across pages and re-extracts after a rewrite", async () => {
		const root = dir();
		const file = join(root, "doc.pdf");
		writeFileSync(file, "first");
		let calls = 0;
		const { tool } = captureTool({
			extract: async () => {
				calls++;
				return `v${calls}:${"c".repeat(300)}`;
			},
		});
		const ctx = ctxOf(root);
		const first = await tool.execute("call", { path: "doc.pdf", maxChars: 200 }, undefined, undefined, ctx);
		const second = await tool.execute(
			"call",
			{ path: "doc.pdf", startIndex: 200, maxChars: 200 },
			undefined,
			undefined,
			ctx,
		);
		expect(calls).toBe(1);
		expect((first.details?.text as string).startsWith("v1:")).toBe(true);
		expect((second.details?.text as string).startsWith("cccc")).toBe(true);

		writeFileSync(file, "rewritten content with a different size");
		const third = await tool.execute("call", { path: "doc.pdf", maxChars: 200 }, undefined, undefined, ctx);
		expect(calls).toBe(2);
		expect((third.details?.text as string).startsWith("v2:")).toBe(true);
	});

	test("names the format when bytefly.json disables it", async () => {
		const root = dir("project");
		mkdirSync(join(root, ".pi"), { recursive: true });
		writeFileSync(join(root, ".pi", "bytefly.json"), JSON.stringify({ "file-read": { formats: { pdf: false } } }));
		writeFileSync(join(root, "doc.pdf"), "pdf");
		const { tool, requests } = captureTool({ extract: async () => "text" });
		const result = await tool.execute("call", { path: "doc.pdf" }, undefined, undefined, ctxOf(root));
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("PDF extraction is disabled");
		expect(result.structuredContent).toEqual({ error: expect.stringContaining("file-read.formats.pdf = false") });
		expect(requests).toHaveLength(0);
	});

	test("refuses missing, unsupported, malformed, oversized and failed reads", async () => {
		const root = dir();
		const { tool } = captureTool({
			extract: async () => {
				throw new Error("parser exploded");
			},
		});
		const ctx = ctxOf(root);

		const missing = await tool.execute("call", { path: "missing.pdf" }, undefined, undefined, ctx);
		expect(missing.isError).toBe(true);
		expect(missing.structuredContent).toEqual({ error: "File not found: missing.pdf" });

		const unsupported = await tool.execute("call", { path: "notes.txt" }, undefined, undefined, ctx);
		expect(unsupported.content[0].text).toContain(
			"Unsupported file format for read_doc. Supported extensions: .pdf, .docx, .xlsx.",
		);

		const legacy = await tool.execute("call", { path: "old.xls" }, undefined, undefined, ctx);
		expect(legacy.content[0].text).toContain("Legacy .xls is not supported");

		const blank = await tool.execute("call", { path: "   " }, undefined, undefined, ctx);
		expect(blank.content[0].text).toBe("Error: path is required.");

		writeFileSync(join(root, "doc.pdf"), "pdf");
		const failed = await tool.execute("call", { path: "doc.pdf" }, undefined, undefined, ctx);
		expect(failed.isError).toBe(true);
		expect(failed.content[0].text).toBe("Error: parser exploded");
		expect(failed.structuredContent).toEqual({ error: "parser exploded" });

		const limitedRoot = dir("project");
		mkdirSync(join(limitedRoot, ".pi"), { recursive: true });
		process.env.PI_CODING_AGENT_DIR = dir("agent-limit");
		writeFileSync(join(limitedRoot, ".pi", "bytefly.json"), JSON.stringify({ "file-read": { maxFileBytes: 1_024 } }));
		writeFileSync(join(limitedRoot, "big.pdf"), "x".repeat(2_048));
		const limited = await tool.execute("call", { path: "big.pdf" }, undefined, undefined, ctxOf(limitedRoot));
		expect(limited.content[0].text).toBe("Error: File is 2048 bytes, larger than the 1024-byte limit for read_doc.");
	});

	test("an aborted turn propagates the abort instead of returning a failure envelope", async () => {
		const root = dir();
		writeFileSync(join(root, "doc.pdf"), "pdf");
		const controller = new AbortController();
		const { tool } = captureTool({
			extract: async () => {
				throw new Error("cancelled by turn");
			},
		});
		controller.abort(new Error("turn aborted"));
		await expect(
			tool.execute("call", { path: "doc.pdf" }, controller.signal, undefined, ctxOf(root)),
		).rejects.toThrow("cancelled by turn");
	});
});
