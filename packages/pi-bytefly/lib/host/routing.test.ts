/**
 * The routing table's own invariants: every git action is mapped or exempt with a reason, a shell
 * command resolves only to the action it equals, and a rule reaches the prompt exactly for the tools
 * whose own guideline the host cannot render yet.
 */

import { describe, expect, test } from "bun:test";
import { GIT_ACTIONS, GIT_VERBS } from "./policy/verbs.ts";
import {
	CODEGRAPH_SHELL_VERBS,
	GIT_SHELL_EXCEPTIONS,
	GIT_SHELL_VERBS,
	ROUTE_EXEMPT,
	ROUTES,
	routeNudge,
	routeOf,
	routeReminder,
	routeRule,
	routeRules,
	type RouteToolsInfo,
} from "./routing.ts";
import {
	CODE_ACTIONS,
	CODE_TOOL,
	GIT_TOOL,
	JOB_TOOL,
	OPEN_PATH_TOOL,
	PROJECT_TOOL,
	READ_DOC_TOOL,
	TOOL_SEARCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WORKTREE_TOOL,
} from "./tool-names.ts";

const isTool = (name: string): boolean => ROUTES.some((route) => route.tool === name);

describe("the routing table", () => {
	test("names each tool once, with a one-line rule", () => {
		const tools = ROUTES.map((route) => route.tool);
		expect(new Set(tools).size).toBe(tools.length);
		for (const route of ROUTES) {
			expect(route.rule.trim()).not.toBe("");
			expect(route.rule.includes("\n")).toBe(false);
		}
	});

	test("maps every git action one-to-one, with the exceptions stated and disjoint", () => {
		const mapped = Object.keys(GIT_SHELL_VERBS);
		const exceptions = Object.keys(GIT_SHELL_EXCEPTIONS);
		expect(mapped.filter((verb) => exceptions.includes(verb))).toEqual([]);
		expect([...mapped, ...exceptions].sort()).toEqual([...GIT_ACTIONS].sort());
		for (const [verb, action] of Object.entries(GIT_SHELL_VERBS)) {
			expect(action).toBe(verb);
			expect((GIT_ACTIONS as readonly string[]).includes(verb)).toBe(true);
			expect(GIT_VERBS.kind[action as (typeof GIT_ACTIONS)[number]]).toBeDefined();
		}
		for (const verb of exceptions) {
			expect(GIT_SHELL_EXCEPTIONS[verb]?.trim()).not.toBe("");
		}
	});

	test("gives every base invisible tool a row or a stated exemption, never both", () => {
		const invisible = [CODE_TOOL, PROJECT_TOOL, READ_DOC_TOOL, WEB_FETCH_TOOL, WEB_SEARCH_TOOL, OPEN_PATH_TOOL];
		for (const tool of invisible) {
			const routed = isTool(tool);
			const exempt = Object.prototype.hasOwnProperty.call(ROUTE_EXEMPT, tool);
			expect(routed !== exempt, tool).toBe(true);
		}
		for (const route of ROUTES) expect(Object.prototype.hasOwnProperty.call(ROUTE_EXEMPT, route.tool)).toBe(false);
		for (const reason of Object.values(ROUTE_EXEMPT)) expect(reason.trim()).not.toBe("");
	});

	test("maps every code action to its codegraph subcommand, with query -> search", () => {
		const mapped = Object.entries(CODEGRAPH_SHELL_VERBS);
		const expected = CODE_ACTIONS.map((action) => (action === "search" ? "query" : action)).sort();
		expect(mapped.map(([verb]) => verb).sort()).toEqual(expected);
		for (const [verb, action] of mapped) {
			expect((CODE_ACTIONS as readonly string[]).includes(action), `${verb} -> ${action}`).toBe(true);
			expect(action, verb).toBe(verb === "query" ? "search" : verb);
		}
	});

	test("refuses to build a prompt for a tool that has no row", () => {
		expect(() => routeRule("no-such-tool")).toThrow();
		expect(routeRule(GIT_TOOL)).toContain("instead of `bash`");
	});
});

describe("routeOf", () => {
	const routed: readonly (readonly [string[], string, string, string | undefined])[] = [
		[["status"], GIT_TOOL, "status", "status"],
		[["-C", "dir", "diff", "--stat"], GIT_TOOL, "diff", "diff"],
		[["-Cdir", "log"], GIT_TOOL, "log", "log"],
		[["-c", "x=y", "show", "HEAD"], GIT_TOOL, "show", "show"],
		[["-cx=y", "rev-parse", "HEAD"], GIT_TOOL, "rev-parse", "rev-parse"],
		[["--no-pager", "log", "-3"], GIT_TOOL, "log", "log"],
		[["--git-dir=/tmp/x", "status"], GIT_TOOL, "status", "status"],
		[["--git-dir", "/tmp/x", "status"], GIT_TOOL, "status", "status"],
		[["worktree", "list"], WORKTREE_TOOL, "worktree", undefined],
		[["-C", "dir", "worktree", "list"], WORKTREE_TOOL, "worktree", undefined],
		[["add", "a.ts"], GIT_TOOL, "add", "add"],
		[["merge", "main"], GIT_TOOL, "merge", "merge"],
		[["push", "origin", "feat"], GIT_TOOL, "push", "push"],
		[["fetch", "upstream", "main"], GIT_TOOL, "fetch", "fetch"],
		[["log", "-C"], GIT_TOOL, "log", "log"],
	];

	for (const [args, tool, verb, action] of routed) {
		test(`git ${args.join(" ")} -> ${tool}`, () => {
			const match = routeOf("git", args);
			expect(match?.route.tool).toBe(tool);
			expect(match?.verb).toBe(verb);
			expect(match?.action).toBe(action);
		});
	}

	const unowned: readonly string[][] = [
		["stash"],
		["branch"],
		["branch", "-d", "old"],
		["--version"],
		[],
		["-C"],
		["-C", "status"],
	];

	for (const args of unowned) {
		test(`git ${args.join(" ")} stays in bash`, () => {
			expect(routeOf("git", args)).toBeUndefined();
		});
	}

	test("routes codegraph subcommands and leaves unowned commands in bash", () => {
		const codegraph: readonly (readonly [string[], string, string])[] = [
			[["query", "auth"], "query", "search"],
			[["--no-color", "explore", "auth"], "explore", "explore"],
			[["node", "login"], "node", "node"],
			[["files"], "files", "files"],
			[["impact", "login"], "impact", "impact"],
			[["affected", "src/a.ts"], "affected", "affected"],
			[["status"], "status", "status"],
		];
		for (const [args, verb, action] of codegraph) {
			const match = routeOf("codegraph", args);
			expect(match?.route.tool, args.join(" ")).toBe(CODE_TOOL);
			expect(match?.verb, args.join(" ")).toBe(verb);
			expect(match?.action, args.join(" ")).toBe(action);
		}
		for (const args of [["init"], ["sync"], ["index"], ["unlock"], ["context", "task"], ["--version"], []]) {
			expect(routeOf("codegraph", args), args.join(" ")).toBeUndefined();
		}
		expect(routeOf("bash", ["status"])).toBeUndefined();
	});
});

describe("routeRules", () => {
	const all = [
		{ name: GIT_TOOL, exposure: "direct" },
		{ name: WORKTREE_TOOL, exposure: "direct" },
		{ name: CODE_TOOL, exposure: "deferred" },
		{ name: JOB_TOOL, exposure: "deferred" },
		{ name: READ_DOC_TOOL, exposure: "deferred" },
		{ name: WEB_FETCH_TOOL, exposure: "deferred" },
		{ name: WEB_SEARCH_TOOL, exposure: "deferred" },
		{ name: OPEN_PATH_TOOL, exposure: "codemode" },
		{ name: TOOL_SEARCH_TOOL, exposure: "model-only" },
	];
	const active = [GIT_TOOL, WORKTREE_TOOL, TOOL_SEARCH_TOOL];
	const loadable = (tool: string): string => `${routeRule(tool)} Load it with \`tool_search\` first.`;

	test("injects only the deferred and codemode rules the host cannot render yet", () => {
		expect(routeRules({ all, active, hidden: [], toolSearch: true })).toEqual([
			loadable(CODE_TOOL),
			loadable(JOB_TOOL),
			loadable(READ_DOC_TOOL),
			loadable(WEB_FETCH_TOOL),
			loadable(WEB_SEARCH_TOOL),
			loadable(OPEN_PATH_TOOL),
		]);
	});

	test("stops injecting a tool's rule once it is active", () => {
		const rules = routeRules({
			all,
			active: [...active, READ_DOC_TOOL],
			hidden: [],
			toolSearch: true,
		});
		expect(rules.some((rule) => rule.startsWith(routeRule(READ_DOC_TOOL)))).toBe(false);
		expect(rules).toContain(loadable(WEB_FETCH_TOOL));
	});

	test("never injects a direct tool's rule, even when a mode deactivated it", () => {
		const rules = routeRules({ all, active: [TOOL_SEARCH_TOOL], hidden: [], toolSearch: true });
		for (const tool of [GIT_TOOL, WORKTREE_TOOL]) {
			expect(rules.some((rule) => rule.startsWith(routeRule(tool)))).toBe(false);
		}
		expect(rules).toContain(loadable(JOB_TOOL));
		expect(rules).toContain(loadable(READ_DOC_TOOL));
	});

	test("omits a tool the session does not offer", () => {
		const rules = routeRules({
			all: all.filter((tool) => tool.name !== WEB_SEARCH_TOOL),
			active,
			hidden: [],
			toolSearch: true,
		});
		expect(rules).not.toContain(loadable(WEB_SEARCH_TOOL));
		expect(rules).toContain(loadable(WEB_FETCH_TOOL));
	});

	test("drops the loader hint when the session offers no tool_search", () => {
		const rules = routeRules({ all, active, hidden: [], toolSearch: false });
		expect(rules).toContain(routeRule(READ_DOC_TOOL));
		expect(rules.some((rule) => rule.includes("tool_search"))).toBe(false);
	});

	test("keeps a hidden tool's rule without the loader hint", () => {
		const rules = routeRules({
			all,
			active: [...active, READ_DOC_TOOL],
			hidden: [READ_DOC_TOOL],
			toolSearch: true,
		});
		expect(rules).toContain(routeRule(READ_DOC_TOOL));
		expect(rules).not.toContain(loadable(READ_DOC_TOOL));
	});
});

describe("routeNudge", () => {
	test("names the matching action for a one-to-one git verb", () => {
		const match = routeOf("git", ["diff"]);
		if (match === undefined) throw new Error("git diff did not route");
		expect(routeNudge(match)).toBe("Use the `git` tool's `diff` action for `git diff` instead of `bash`.");
	});

	test("names the whole tool for a subcommand route", () => {
		const match = routeOf("git", ["worktree", "list"]);
		if (match === undefined) throw new Error("git worktree did not route");
		expect(routeNudge(match)).toBe("Use the `worktree` tool instead of `git worktree` in `bash`.");
	});
});

describe("routeReminder", () => {
	const all = [
		{ name: GIT_TOOL, exposure: "direct" },
		{ name: WORKTREE_TOOL, exposure: "direct" },
		{ name: CODE_TOOL, exposure: "deferred" },
		{ name: TOOL_SEARCH_TOOL, exposure: "model-only" },
	];
	const active = [GIT_TOOL, WORKTREE_TOOL, TOOL_SEARCH_TOOL];
	const info = (overrides: Partial<RouteToolsInfo> = {}): RouteToolsInfo => ({
		all,
		active,
		hidden: [],
		toolSearch: true,
		...overrides,
	});
	const git = () => {
		const match = routeOf("git", ["status"]);
		if (match === undefined) throw new Error("git status did not route");
		return match;
	};
	const code = () => {
		const match = routeOf("codegraph", ["query", "auth"]);
		if (match === undefined) throw new Error("codegraph query did not route");
		return match;
	};

	test("reminds an active direct route tool with the nudge sentence", () => {
		expect(routeReminder(git(), info())).toBe(routeNudge(git()));
	});

	test("reminds an inactive deferred tool with the loader hint", () => {
		expect(routeReminder(code(), info())).toBe(`${routeNudge(code())} Load it with \`tool_search\` first.`);
	});

	test("skips absent, deactivated, hidden and un-loadable tools", () => {
		expect(routeReminder(git(), info({ all: all.filter((tool) => tool.name !== GIT_TOOL) }))).toBeUndefined();
		expect(routeReminder(git(), info({ active: [TOOL_SEARCH_TOOL] }))).toBeUndefined();
		expect(routeReminder(code(), info({ toolSearch: false }))).toBeUndefined();
		expect(
			routeReminder(
				git(),
				info({ all: all.map((tool) => (tool.name === GIT_TOOL ? { ...tool, exposure: "hidden" } : tool)) }),
			),
		).toBeUndefined();
	});
});
