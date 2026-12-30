/**
 * The pure tool-guide policy: one guideline set per session and ordered, seen-aware reminders for a
 * bash result, naming codemode only when it is reachable and route tools only when the session reaches
 * them.
 */

import { describe, expect, test } from "bun:test";
import type { RouteToolsInfo } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import {
	CODE_TOOL,
	CODEMODE_TOOL,
	GIT_TOOL,
	TOOL_SEARCH_TOOL,
	WORKTREE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import {
	CODEMODE_INLINE_CODE_GUIDELINE,
	contentWithReminder,
	INLINE_CODE_GUIDELINE,
	INLINE_CODE_NUDGE,
	remindersOf,
	sessionGuidelines,
} from "./advisory.ts";

const ALL = [
	{ name: GIT_TOOL, exposure: "direct" },
	{ name: WORKTREE_TOOL, exposure: "direct" },
	{ name: CODE_TOOL, exposure: "deferred" },
	{ name: CODEMODE_TOOL, exposure: "model-only" },
	{ name: TOOL_SEARCH_TOOL, exposure: "model-only" },
];
const ACTIVE = [GIT_TOOL, WORKTREE_TOOL, TOOL_SEARCH_TOOL];

const info = (overrides: Partial<RouteToolsInfo> = {}): RouteToolsInfo => ({
	all: ALL,
	active: ACTIVE,
	hidden: [],
	toolSearch: true,
	...overrides,
});

describe("sessionGuidelines", () => {
	test("ends with the declared-tools rule when codemode is not active", () => {
		expect(sessionGuidelines(info())).toContain(INLINE_CODE_GUIDELINE);
		expect(sessionGuidelines(info())).not.toContain(CODEMODE_INLINE_CODE_GUIDELINE);
	});

	test("names codemode while it is offered, active and not hidden", () => {
		const active = info({ active: [...ACTIVE, CODEMODE_TOOL] });
		expect(sessionGuidelines(active)).toContain(CODEMODE_INLINE_CODE_GUIDELINE);
		expect(sessionGuidelines(active)).not.toContain(INLINE_CODE_GUIDELINE);
	});

	test("keeps the declared-tools rule when codemode is hidden or absent", () => {
		const hidden = info({ active: [...ACTIVE, CODEMODE_TOOL], hidden: [CODEMODE_TOOL] });
		expect(sessionGuidelines(hidden)).toContain(INLINE_CODE_GUIDELINE);
		const absent = info({
			all: ALL.filter((tool) => tool.name !== CODEMODE_TOOL),
			active: [...ACTIVE, CODEMODE_TOOL],
		});
		expect(sessionGuidelines(absent)).toContain(INLINE_CODE_GUIDELINE);
	});
});

describe("contentWithReminder", () => {
	test("appends to the last text part, keeping other parts and the original array untouched", () => {
		const content = [
			{ type: "text" as const, text: "first" },
			{ type: "image" as const, data: "aGVsbG8=", mimeType: "image/png" },
			{ type: "text" as const, text: "last" },
		];
		const withNudge = contentWithReminder(content, "nudge");
		expect(withNudge).toEqual([
			{ type: "text", text: "first" },
			{ type: "image", data: "aGVsbG8=", mimeType: "image/png" },
			{ type: "text", text: "last\n\nnudge" },
		]);
		expect(content[2]?.text).toBe("last");
	});

	test("keeps existing whitespace and adds a text part when none exists", () => {
		expect(contentWithReminder([{ type: "text" as const, text: "ok\n" }], "nudge")).toEqual([
			{ type: "text", text: "ok\n\nnudge" },
		]);
		expect(contentWithReminder([{ type: "text" as const, text: "" }], "nudge")).toEqual([
			{ type: "text", text: "nudge" },
		]);
		expect(contentWithReminder([{ type: "image" as const, data: "a", mimeType: "image/png" }], "nudge")).toEqual([
			{ type: "image", data: "a", mimeType: "image/png" },
			{ type: "text", text: "nudge" },
		]);
	});

	test("returns undefined when any text part already carries the reminder", () => {
		const content = [
			{ type: "text" as const, text: "done\n\nnudge" },
			{ type: "text" as const, text: "tail" },
		];
		expect(contentWithReminder(content, "nudge")).toBeUndefined();
	});
});

describe("remindersOf", () => {
	test("returns the inline reminder only while codemode is active and unseen", () => {
		const codemode = info({ active: [...ACTIVE, CODEMODE_TOOL] });
		expect(remindersOf("python -c '1'", new Set(), codemode)).toEqual([
			{ key: CODEMODE_TOOL, text: INLINE_CODE_NUDGE },
		]);
		expect(remindersOf("python -c '1'", new Set([CODEMODE_TOOL]), codemode)).toEqual([]);
		expect(remindersOf("python -c '1'", new Set(), info())).toEqual([]);
	});

	test("returns route reminders for reachable route tools with the loader hint when deferred", () => {
		const git = remindersOf("git status", new Set(), info());
		expect(git).toHaveLength(1);
		expect(git[0]?.key).toBe(GIT_TOOL);
		expect(git[0]?.text).toBe("Use the `git` tool's `status` action for `git status` instead of `bash`.");
		const code = remindersOf("codegraph query auth", new Set(), info());
		expect(code[0]?.text).toBe(
			"Use the `code` tool's `search` action for `codegraph query` instead of `bash`. Load it with `tool_search` first.",
		);
		expect(remindersOf("git status", new Set([GIT_TOOL]), info())).toEqual([]);
	});

	test("skips route tools the session does not offer or cannot reach", () => {
		expect(remindersOf("codegraph query auth", new Set(), info({ toolSearch: false }))).toEqual([]);
		expect(remindersOf("git status", new Set(), info({ active: [TOOL_SEARCH_TOOL] }))).toEqual([]);
		expect(remindersOf("git status", new Set(), info({ all: ALL.filter((tool) => tool.name !== GIT_TOOL) }))).toEqual(
			[],
		);
	});

	test("returns both reminders in order for a command that does both", () => {
		const codemode = info({ active: [...ACTIVE, CODEMODE_TOOL] });
		const reminders = remindersOf("git status && python -c '1'", new Set(), codemode);
		expect(reminders.map((reminder) => reminder.key)).toEqual([CODEMODE_TOOL, GIT_TOOL]);
	});
});
