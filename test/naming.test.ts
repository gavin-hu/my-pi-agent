/**
 * Naming guard for the model-facing tools this package registers.
 *
 * The convention follows Claude Code's plan/worktree tools (EnterPlanMode,
 * ExitPlanMode, EnterWorktree, ExitWorktree, AskUserQuestion):
 *
 *   - lowercase snake_case;
 *   - a tool that dispatches on `action` is named for its domain, in one word
 *     (`todo`, `goal`, `job`, `subagent`, `board`, `plan`, `session`, `team`,
 *     `watch`) — and a domain whose name is two words keeps them
 *     (`code_review`), because the lifecycle is the artifact, not one verb's turn;
 *   - a tool that does one thing is verb-first (`send_wechat`, `open_path`,
 *     `read_doc`), with `web_search` and `web_fetch` keeping the
 *     spelling Claude Code gave them.
 *
 * Built-in overrides (`read`/`write`/`edit`/`bash`/`grep`/`find`/`ls`) are
 * deliberately excluded: they reuse the built-in names.
 *
 * The extension index, `docs/extensions/README.md`, advertises the tool surface as
 * a table, so the second half of this file holds that table to the registered set:
 * a renamed tool must not linger in it, and a shipped tool must not be missing from
 * it. The front door names no tool at all (`docs-row-text` holds its rows to each
 * page's own summary), so the index is where the surface is stated once.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { registeredTools } from "./helpers/registered.ts";

const NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

/**
 * Multi-word names that are a domain rather than one action: the two Claude Code
 * spellings, and `code_review`, whose four actions make one lifecycle — the
 * artifact a person produces — so a verb-first spelling would name a one-shot.
 */
const NOUN_FIRST_CARVE_OUTS = new Set(["web_search", "web_fetch", "code_review"]);

const LEADING_VERBS = new Set([
	"ask",
	"enter",
	"exit",
	"open",
	"prune",
	"list",
	"write",
	"read",
	"get",
	"set",
	"clear",
	"send",
	"start",
	"stop",
	"kill",
	"wait",
	"run",
]);

const surface = await registeredTools();
const names = surface.map((tool) => tool.name);
const owners = new Map(surface.map((tool) => [tool.name, tool.owner]));
const nameSet = new Set(names);

/** A backticked token shaped like a tool name rather than a `/command` or `--flag`. */
const TOOL_SHAPED = /^[a-z][a-z0-9_]*$/;

/**
 * The tool-shaped tokens in the first column of the `## Tools` table in `markdown`.
 *
 * The index holds two tables: the tools, whose first cell is the name, and the
 * commands, whose first cell starts with `/` and so fails `TOOL_SHAPED`. The section
 * slice keeps a third table, added later, from being read as tools by accident.
 */
export function toolColumn(markdown: string): string[] {
	const lines = markdown.split("\n");
	const start = lines.findIndex((line) => line.trim() === "## Tools");
	if (start < 0) return [];
	const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
	const tokens: string[] = [];
	for (const line of lines.slice(start, end < 0 ? undefined : end)) {
		const trimmed = line.trim();
		if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) continue;
		const cells = trimmed.split("|");
		// cells[0] is the empty run before the leading pipe, so the tool column is 1.
		const column = cells[1] ?? "";
		for (const span of column.matchAll(/`([^`\n]+)`/g)) {
			if (TOOL_SHAPED.test(span[1])) tokens.push(span[1]);
		}
	}
	return tokens;
}

const indexTools = toolColumn(readFileSync(join(import.meta.dir, "..", "docs", "extensions", "README.md"), "utf-8"));

describe("extension tool naming", () => {
	test("every name is lowercase snake_case", () => {
		for (const name of names) {
			expect(NAME_PATTERN.test(name), `${owners.get(name) ?? "?"}: ${name}`).toBe(true);
		}
	});

	test("names are unique", () => {
		expect(new Set(names).size).toBe(names.length);
	});

	test("multi-word names are verb-first (or documented noun-first carve-outs)", () => {
		for (const name of names) {
			if (!name.includes("_") || NOUN_FIRST_CARVE_OUTS.has(name)) continue;
			const leadingVerb = name.split("_")[0];
			expect(LEADING_VERBS.has(leadingVerb), `${name} should be verb-first`).toBe(true);
		}
	});

	test("the full registered set matches the reviewed snapshot", () => {
		expect([...names].sort()).toEqual([
			"card",
			"code_review",
			"git",
			"goal",
			"job",
			"memory",
			"open_path",
			"plan",
			"question",
			"read_doc",
			"send_wechat",
			"subagent",
			"team",
			"todo",
			"watch",
			"web_fetch",
			"web_search",
			"worktree",
		]);
	});
});

describe("the extension index's tool table", () => {
	test("finds the tool column the index is expected to have", () => {
		// A parser that stopped matching would make the checks below vacuous.
		expect(indexTools.length).toBeGreaterThan(0);
	});

	test("names only registered tools in the index", () => {
		const unknown = [...new Set(indexTools)].filter((name) => !nameSet.has(name)).sort();
		expect(unknown, "docs/extensions/README.md names a tool this package does not register").toEqual([]);
	});

	test("advertises every registered tool in the index", () => {
		const advertised = new Set(indexTools);
		const missing = names.filter((name) => !advertised.has(name)).sort();
		expect(missing, "docs/extensions/README.md does not name a registered tool").toEqual([]);
	});
});
