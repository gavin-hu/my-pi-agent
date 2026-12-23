/**
 * The capability repair reaches the three surfaces that can run a program: bash and
 * PowerShell directly, and the job/watcher log or match tails whose record reports a
 * completed non-zero exit.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import capability from "./index.ts";

interface ToolResultEvent {
	toolName: string;
	content: ReadonlyArray<{ type: string; text?: string }>;
	isError: boolean;
	structuredContent?: unknown;
}

interface ToolResultPatch {
	content?: Array<{ type?: string; text?: string }>;
	structuredContent?: unknown;
}

function toolResultHandler(): (event: ToolResultEvent) => ToolResultPatch | undefined {
	let handler: ((event: ToolResultEvent) => ToolResultPatch | undefined) | undefined;
	const pi = {
		on: (name: string, fn: unknown) => {
			if (name === "tool_result") handler = fn as (event: ToolResultEvent) => ToolResultPatch | undefined;
			return () => {};
		},
		registerCommand: () => {},
	} as unknown as ExtensionAPI;
	capability(pi);
	if (handler === undefined) throw new Error("capability registered no tool_result handler");
	return handler;
}

const missing = "/bin/sh: 1: ffmpeg: not found";

describe("capability repair for background logs", () => {
	test("appends the install line to a job log whose record exited 127", () => {
		const structured = { action: "logs", job: { exitCode: 127, status: "exited" }, logs: missing };
		const patch = toolResultHandler()({
			toolName: "job",
			content: [{ type: "text", text: missing }],
			isError: false,
			structuredContent: structured,
		});
		expect(patch?.content?.[0]?.text).toContain("`ffmpeg` is not installed.");
		expect(patch?.structuredContent).toEqual(structured);
	});

	test("repairs a watcher's matches when its command exited 127", () => {
		const structured = { action: "matches", watch: { exitCode: 127, status: "exited" }, matches: missing };
		const patch = toolResultHandler()({
			toolName: "watch",
			content: [{ type: "text", text: missing }],
			isError: false,
			structuredContent: structured,
		});
		expect(patch?.content?.[0]?.text).toContain("`ffmpeg` is not installed.");
	});

	test("leaves a successful or non-127 job result alone", () => {
		const handler = toolResultHandler();
		expect(
			handler({
				toolName: "job",
				content: [{ type: "text", text: missing }],
				isError: false,
				structuredContent: { action: "status", job: { exitCode: 127 } },
			}),
		).toBeUndefined();
		expect(
			handler({
				toolName: "job",
				content: [{ type: "text", text: missing }],
				isError: false,
				structuredContent: { action: "logs", job: { exitCode: 1 } },
			}),
		).toBeUndefined();
	});
});
