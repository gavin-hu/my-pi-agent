/**
 * A tool's other states, where its main entry lives in another module.
 *
 * A rejected fetch, a document read still in flight, and a memory subject
 * long enough to wrap: the shapes a gallery of settled calls would not show.
 */

import type { ToolFixture } from "./types.ts";

/** One entry per tool variant, in gallery order. */
export const VARIANT_FIXTURES: ToolFixture[] = [
	{
		name: "web_fetch-rejected",
		tool: "web_fetch",
		group: "package",
		label: "a denied call (sanitized error, no details)",
		args: { url: "https://example.com/private" },
		result: {
			content: [{ type: "text", text: "Error: Permission denied: web_fetch" }],
			details: {},
			isError: true,
		},
	},
	{
		name: "session-join-refused",
		tool: "session",
		group: "package",
		label: "a membership action the tool does not have (the door is `/team join`)",
		args: { action: "join", label: "billing-lead" },
		result: {
			content: [{ type: "text", text: 'unknown action "join".' }],
			details: { action: "status", error: 'unknown action "join".' },
			isError: true,
		},
	},
	{
		name: "read_doc-running",
		tool: "read_doc",
		group: "package",
		label: "a partial read (live elapsed)",
		args: { path: "docs/architecture.pdf" },
		options: { isPartial: true, elapsedMs: 3200 },
		result: { content: [] },
	},
	{
		name: "memory-long-subject",
		tool: "memory",
		group: "package",
		label: "a long note (clipped call line)",
		args: {
			action: "add",
			note: "Prefers bun over npm, and never runs npm install in a repository with a bun.lock",
			scope: "project",
		},
		result: {
			content: [{ type: "text", text: "Added to project memory" }],
			details: {
				action: "add",
				scope: "project",
				project: ["Prefers bun over npm, and never runs npm install in a repository with a bun.lock"],
				global: [],
				changed: true,
				entry: "Prefers bun over npm, and never runs npm install in a repository with a bun.lock",
			},
		},
	},
	{
		name: "memory-update",
		tool: "memory",
		group: "package",
		label: "an update (the verdict and the handle, no count)",
		args: { action: "update", to: "the ticket is closed", text: "The ticket is closed and merged", scope: "project" },
		result: {
			content: [{ type: "text", text: "Updated project memory\nNow 1 project, 0 global." }],
			details: {
				action: "update",
				scope: "project",
				project: ["The ticket is closed and merged"],
				global: [],
				changed: true,
				entry: "The ticket is closed and merged",
				to: "the ticket is closed",
				id: "f0a1b2c",
			},
		},
	},
	{
		name: "open_path-absolute",
		tool: "open_path",
		group: "package",
		label: "an absolute path under open: the call line is the whole block",
		args: { path: "/home/u/repo/project/src/http.ts" },
		result: {
			content: [{ type: "text", text: "Opened /home/u/repo/project/src/http.ts" }],
			details: { target: "/home/u/repo/project/src/http.ts", reveal: false },
		},
	},
	{
		name: "open_path-revealed",
		tool: "open_path",
		group: "package",
		label: "revealed, and the path was already absolute",
		args: { path: "/home/u/repo/project/README.md", reveal: true },
		result: {
			content: [{ type: "text", text: "Revealed /home/u/repo/project/README.md" }],
			details: { target: "/home/u/repo/project/README.md", reveal: true },
		},
	},
];
