/**
 * Pi's built-in tools, as the gallery draws them.
 *
 * Each fixture is resolved through Pi's public `createXToolDefinition(cwd)`
 * factories, so the renderer is the one a session uses. Every path here is
 * synthetic: the gallery ships in the repo.
 */

import { refusal } from "@gavin-hu/pi-bytefly/extensions/capability/packet.ts";
import { fragmentOf } from "@gavin-hu/pi-bytefly/extensions/capability/shape.ts";
import type { ToolFixture } from "./types.ts";

/**
 * The gate's own refusal for one command, in the product's words.
 *
 * The text is not written here: `fragmentOf` decides what the call is and `refusal` builds the
 * three lines, so a picture of a refusal cannot promise a door the gate does not open. The
 * command is the family that needs no platform and no tool list — an in-place edit, whose
 * answer is `edit`.
 */
function refusalLines(command: string): string {
	const fragment = fragmentOf(command);
	if (fragment === undefined) throw new Error(`${command} is not refused, so it cannot picture a refusal`);
	return refusal(fragment, undefined, "darwin", []);
}

/** One entry per built-in tool surface, in gallery order. */
export const BUILTIN_FIXTURES: ToolFixture[] = [
	{
		name: "read",
		group: "builtin",
		label: "a file excerpt (expanded)",
		args: { path: "src/cli.ts", offset: 1, limit: 8 },
		// A collapsed read renders nothing, so the gallery shows it expanded.
		options: { expanded: true },
		result: {
			content: [
				{
					type: "text",
					text: [
						"#!/usr/bin/env node",
						'import { parseArgs } from "node:util";',
						'import { run } from "./run.js";',
						"",
						'const { values } = parseArgs({ options: { help: { type: "boolean" } } });',
						"",
						"if (values.help) {",
						'  console.log("usage: my-cli [--help]");',
						"}",
					].join("\n"),
				},
			],
		},
	},
	{
		name: "write",
		group: "builtin",
		label: "a created file (content shown on the call)",
		args: {
			path: "src/hello.ts",
			content: ["export function hello(name: string): string {", "  return `Hello, ${name}!`;", "}", ""].join("\n"),
		},
		result: { content: [{ type: "text", text: "Successfully wrote to src/hello.ts" }] },
	},
	{
		name: "write-long",
		tool: "write",
		group: "builtin",
		label: "a long create (the host folds the preview)",
		args: {
			path: "src/values.ts",
			content: `${Array.from({ length: 210 }, (_, index) => `export const value${index} = ${index};`).join("\n")}\n`,
		},
		result: { content: [{ type: "text", text: "Successfully wrote to src/values.ts" }] },
	},
	{
		name: "write-overwrite",
		tool: "write",
		group: "builtin",
		label: "a write over an existing file (the same frame; no created word)",
		args: {
			path: "src/config.ts",
			content: ["export const retries = 3;", "export const timeoutMs = 30_000;", ""].join("\n"),
		},
		result: { content: [{ type: "text", text: "Successfully wrote to src/config.ts" }] },
	},
	{
		name: "edit",
		group: "builtin",
		// The one built-in whose body the package draws (`extensions/bytefly/block/diff.ts`),
		// and the only one measured by `COLLAPSED_ROWS`: two hunks, so the gallery shows the
		// grid's break mark, its hunk header and its counted fold rather than four rows.
		label: "a two-hunk diff, drawn by the pack",
		// `argsComplete: false` skips the renderer's async on-disk preview; the
		// result then supplies `details.diff`, which is what a session shows.
		options: { argsComplete: false },
		args: {
			path: "src/greet.ts",
			edits: [{ oldText: "  return `Hello, ${name}!`;", newText: "  return `Hello, ${name}, welcome back!`;" }],
		},
		result: {
			content: [{ type: "text", text: "Successfully replaced 2 block(s) in src/greet.ts." }],
			details: {
				diff: [
					"  40 export function greet(name: string) {",
					"- 41   return `Hello, ${name}!`;",
					"+ 41   return `Hello, ${name}, welcome back!`;",
					"  42 }",
					"    ...",
					'- 88 const greeting = greet("Ada");',
					'+ 88 const greeting = greet("Ada", { title: "Dr" });',
					'+ 89 const farewell = greet("Ada", { title: "Dr" });',
					"  90 console.log(greeting, farewell);",
					"  91 ",
					"+ 92 export function farewellPlan(name: string): string[] {",
					"+ 93   return [`Goodbye, ${name}.`, `See you soon, ${name}.`];",
					"+ 94 }",
					"+ 95 ",
					"+ 96 export const RETRIES = 3;",
					"+ 97 export const TIMEOUT_MS = 30_000;",
					"+ 98 export const BACKOFF_MS = 250;",
					"+ 99 export const MAX_ATTEMPTS = 5;",
					"+100 export const JITTER = 0.2;",
					'+101 export const BASE_URL = "https://example.com/api/v1";',
				].join("\n"),
				patch: "",
				firstChangedLine: 41,
			},
		},
	},
	{
		// The four-line diff the hero window draws: the gallery's `edit` is deliberately
		// two hunks, so the chrome frame would spend its window on the fold.
		name: "edit-hero",
		tool: "edit",
		group: "builtin",
		label: "a diff, in the window frame",
		options: { argsComplete: false },
		args: {
			path: "src/greet.ts",
			edits: [{ oldText: "  return `Hello, ${name}!`;", newText: "  return `Hello, ${name}, welcome back!`;" }],
		},
		result: {
			content: [{ type: "text", text: "Successfully replaced 1 block(s) in src/greet.ts." }],
			details: {
				diff: [
					" 1 export function greet(name: string) {",
					"-2   return `Hello, ${name}!`;",
					"+2   return `Hello, ${name}, welcome back!`;",
					" 3 }",
				].join("\n"),
				patch: "",
				firstChangedLine: 2,
			},
		},
	},
	{
		name: "bash",
		group: "builtin",
		label: "a command that failed (collapsed)",
		args: { command: "bun run check", timeout: 60 },
		options: { expanded: false, durationMs: 1420 },
		result: {
			isError: true,
			content: [
				{
					type: "text",
					text: [
						"Checked 128 files in 214ms",
						"src/cli.ts(12,1): error TS2304: Cannot find name 'run'.",
						"",
						"Command exited with code 1",
					].join("\n"),
				},
			],
		},
	},
	{
		name: "bash-success",
		tool: "bash",
		group: "builtin",
		label: "a command that passed (its output, no verdict row)",
		args: { command: "bun test lib/surface/tui/", timeout: 60 },
		options: { durationMs: 1020 },
		result: {
			content: [
				{
					type: "text",
					text: [" 64 pass", " 0 fail", "Ran 64 tests across 9 files. [1.02s]"].join("\n"),
				},
			],
		},
	},
	{
		name: "bash-refused",
		tool: "bash",
		group: "builtin",
		label: "the gate's refusal: an in-place edit, and the door out",
		args: { command: "sed -i 's/retry/backoff/' src/http.ts" },
		result: {
			isError: true,
			content: [{ type: "text", text: refusalLines("sed -i 's/retry/backoff/' src/http.ts") }],
		},
	},
	{
		name: "bash-running",
		tool: "bash",
		group: "builtin",
		label: "a command still running (live elapsed)",
		args: { command: "bun run check:all", timeout: 120 },
		options: { isPartial: true, elapsedMs: 600 },
		result: { content: [{ type: "text", text: "checking 3 suites…" }] },
	},
	{
		name: "grep",
		group: "builtin",
		label: "matches found so far (still running)",
		args: { pattern: "renderCall", path: "extensions", glob: "*.ts", limit: 100 },
		// The accent rail: a running call is the one block that spends colour.
		options: { isPartial: true },
		result: {
			content: [
				{
					type: "text",
					text: [
						"extensions/read/index.ts:42:     renderCall(call, theme, ctx) {",
						"extensions/read/index.ts:57:     renderResult(result, opts, theme, ctx) {",
						"extensions/edit/index.ts:88:         renderCall,",
						"extensions/edit/index.ts:89:         renderResult,",
					].join("\n"),
				},
			],
		},
	},
	{
		name: "find",
		group: "builtin",
		label: "matched paths",
		args: { pattern: "**/*.test.ts", path: "extensions", limit: 1000 },
		result: {
			content: [
				{
					type: "text",
					text: ["extensions/read/index.test.ts", "extensions/edit/index.test.ts", "extensions/grep/tui.test.ts"].join(
						"\n",
					),
				},
			],
		},
	},
	{
		name: "ls",
		group: "builtin",
		label: "a directory listing",
		args: { path: "extensions/read", limit: 500 },
		result: {
			content: [{ type: "text", text: ["README.md", "index.test.ts", "index.ts", "tui/"].join("\n") }],
		},
	},
];
