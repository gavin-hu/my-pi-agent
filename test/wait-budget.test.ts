/** Wait-budget guard: the deadlines a test states, the fixed waits it may not take, and the named
 * windows that are allowed to read as a clock.
 *
 * A budget bounds only a *failure*, never a passing case's speed, so a literal under the floor buys
 * nothing and a fixed wait buys less: it asserts the machine was fast enough. Hooks state their own
 * budget because bun's 5 s default drops a browser suite whole, and rules are read on the AST because
 * a call's predicate nests its own parentheses. `settle` is the helper's yield and `settle(20)` a
 * sleep, read through the import from `helpers/process.ts` — a dozen other modules export one too. */

import { readFileSync } from "node:fs";
import { join, relative as relativePath } from "node:path";
import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { CASE_BUDGET_MS, REPORT_MARGIN_MS, SPAWN_WATCHDOG_MS } from "./helpers/budget.ts";
import { BROWSER_SUITES } from "./helpers/browser-suites.ts";
import { posixPath, walkFiles } from "./helpers/files.ts";
import { waitFor } from "./helpers/process.ts";
import { CONTENTION_HINT, type WaitTimeout, waitTimeoutMessage } from "./helpers/wait-site.ts";

const repo = join(import.meta.dir, "..");

/** The shortest budget a `waitFor` call may state as a literal: a second is the floor a loaded parallel run can meet. */
export const MIN_BUDGET_MS = 1000;

/** The shortest budget a browser suite's hooks may state: above bun's 5000 ms default, and below the page-paint budget. */
export const MIN_HOOK_BUDGET_MS = 10_000;

/** The hooks whose budget a browser suite states. */
const HOOKS = new Set(["beforeAll", "beforeEach", "afterAll", "afterEach"]);

/** A source file to check, and the path its failures are reported under. */
export interface Source {
	path: string;
	text: string;
}

/** The directories whose `*.test.ts` files the guard covers: the root's, and the package that holds the library. */
const TEST_DIRS = ["extensions", "packages/pi-bytefly/extensions", "packages/pi-bytefly/lib", "scripts", "test"];

/** The message one offending call reports. */
function offence(path: string, line: number, budget: number): string {
	return `${path}:${line}: waitFor budget ${budget} ms is under the ${MIN_BUDGET_MS} ms floor; drop the argument for the 2000 ms default, or name the budget as a constant`;
}

/** The message one offending hook reports. */
function hookOffence(path: string, line: number, budget: number | undefined): string {
	const stated = budget === undefined ? "no budget" : `${budget} ms`;
	return `${path}:${line}: a hook that boots a browser states its budget (${stated}); stay above ${MIN_HOOK_BUDGET_MS} ms — the 30_000 ms the browser suites use — because bun's hook default is 5000 ms`;
}

/** The suites that boot a browser, named rather than detected: `helpers/browser-suites.ts` is the one
 * list, and a path no longer a test, or no longer booting one, fails as stale. */

/** Every `beforeAll`/`afterAll` in the file that states no usable budget. */
export function hookBudgetProblems(source: Source): string[] {
	const file = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && HOOKS.has(node.expression.text)) {
			const budget = node.arguments[1];
			const { line } = file.getLineAndCharacterOfPosition(node.expression.getStart(file));
			if (budget === undefined) {
				found.push(hookOffence(source.path, line + 1, undefined));
			} else if (ts.isNumericLiteral(budget)) {
				const value = Number(budget.text);
				if (Number.isFinite(value) && value < MIN_HOOK_BUDGET_MS) {
					found.push(hookOffence(source.path, line + 1, value));
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

/** The calls that may state a case's budget. */
const TITLED = new Set(["test", "it"]);

/** The message one offending case budget reports. */
function caseBudgetOffence(path: string, line: number, budget: number): string {
	return `${path}:${line}: a case states its budget as ${budget} ms; name the constant it needs instead — a literal here is the copy-paste form the run's one budget already answers`;
}

/** Every `test(title, fn, <literal>)` that states its own budget as a number, as `path:line` messages. */
export function caseBudgetProblems(source: Source): string[] {
	const file = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && TITLED.has(node.expression.text)) {
			const budget = node.arguments[2];
			if (budget !== undefined && ts.isNumericLiteral(budget)) {
				const { line } = file.getLineAndCharacterOfPosition(budget.getStart(file));
				found.push(caseBudgetOffence(source.path, line + 1, Number(budget.text)));
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

/** Every `waitFor(predicate, <literal>)` below the floor, as `path:line` messages. */
export function budgetProblems(source: Source): string[] {
	const file = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found: string[] = [];
	const visit = (node: ts.Node): void => {
		if (
			ts.isCallExpression(node) &&
			ts.isIdentifier(node.expression) &&
			node.expression.text === "waitFor" &&
			node.arguments.length >= 2
		) {
			const budget = node.arguments[1];
			if (budget !== undefined && ts.isNumericLiteral(budget)) {
				const value = Number(budget.text);
				if (Number.isFinite(value) && value < MIN_BUDGET_MS) {
					const { line } = file.getLineAndCharacterOfPosition(budget.getStart(file));
					found.push(offence(source.path, line + 1, value));
				}
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

/** The fixed sleeps a suite may still take, and why — empty, and an entry names the call's line so a stale one fails. */
const FIXED_SLEEP_EXCEPTIONS: readonly { at: string; why: string }[] = [];

/** The message one fixed sleep reports. */
function fixedSleepOffence(path: string, line: number): string {
	return `${path}:${line}: a case waits on a fixed sleep; wait on the condition the assertion reads — a sleep asserts that this machine was fast enough, which is what reddens a gate under load`;
}

/** The local names a file binds to the process helper's `settle`, the only `settle` here that sleeps:
 * a dozen other modules export one that takes a body, a link or an answer. */
function settleNames(file: ts.SourceFile): Set<string> {
	const names = new Set<string>();
	for (const statement of file.statements) {
		if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
		if (!statement.moduleSpecifier.text.endsWith("helpers/process.ts")) continue;
		const bindings = statement.importClause?.namedBindings;
		if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
		for (const element of bindings.elements)
			if ((element.propertyName ?? element.name).text === "settle") names.add(element.name.text);
	}
	return names;
}

/** The calls a file makes to the helper's `settle`: the literal arguments' lines, and the named windows. */
function settleCalls(source: Source): { literals: number[]; named: string[] } {
	const file = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const sleeps = settleNames(file);
	const literals: number[] = [];
	const named: string[] = [];
	const visit = (node: ts.Node): void => {
		const first = ts.isCallExpression(node) ? node.arguments[0] : undefined;
		if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && sleeps.has(node.expression.text)) {
			if (first !== undefined && ts.isNumericLiteral(first))
				literals.push(file.getLineAndCharacterOfPosition(first.getStart(file)).line + 1);
			else if (first !== undefined) named.push(first.getText(file));
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return { literals, named };
}

/** Every named window a file passes to the helper's `settle`: a declared bet, and the count below holds how many. */
export function namedSettleArguments(source: Source): string[] {
	return settleCalls(source).named;
}

/** Every fixed wait a test file takes — `.waitForTimeout(...)`, or the helper's literal `settle(<number>)` — except the ones {@link FIXED_SLEEP_EXCEPTIONS} names. */
export function fixedSleepProblems(source: Source): string[] {
	const file = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const found = settleCalls(source).literals.map((line) => fixedSleepOffence(source.path, line));
	const visit = (node: ts.Node): void => {
		if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			node.expression.name.text === "waitForTimeout"
		) {
			const { line } = file.getLineAndCharacterOfPosition(node.expression.getStart(file));
			const at = `${source.path}:${line + 1}`;
			if (!FIXED_SLEEP_EXCEPTIONS.some((entry) => entry.at === at)) {
				found.push(fixedSleepOffence(source.path, line + 1));
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return found;
}

/** Every `*.test.ts` the guard reads, as repo-relative posix paths. */
function testFiles(): string[] {
	return TEST_DIRS.flatMap((dir) => walkFiles(join(repo, dir)))
		.filter((file) => file.endsWith(".test.ts"))
		.map((file) => posixPath(relativePath(repo, file)))
		.sort();
}

describe("wait budgets", () => {
	test("no test waits on a literal budget under a second", () => {
		const files = testFiles();
		// A walk that found nothing would make the scan below vacuous.
		expect(files.length).toBeGreaterThan(0);
		const offenders = files.flatMap((path) => budgetProblems({ path, text: readFileSync(join(repo, path), "utf-8") }));
		expect(offenders).toEqual([]);
	});

	test("names a literal below the floor, with its line", () => {
		const problems = budgetProblems({
			path: "example.test.ts",
			text: 'test("x", async () => {\n\tawait waitFor(() => ready(), 200);\n});\n',
		});
		expect(problems).toEqual([offence("example.test.ts", 2, 200)]);
	});

	test("accepts the default, a named constant, and a budget at the floor", () => {
		for (const call of [
			"waitFor(() => ready())",
			"waitFor(() => ready(), ROTATE_BUDGET_MS)",
			`waitFor(() => ready(), ${MIN_BUDGET_MS})`,
			"waitFor(() => ready(), budget + 1)",
		]) {
			expect(budgetProblems({ path: "example.test.ts", text: `await ${call};\n` }), call).toEqual([]);
		}
	});

	test("ignores a call-shaped string, a comment, and another helper", () => {
		const text = [
			'const note = "waitFor(() => ready(), 5)";',
			"// waitFor(() => ready(), 5) in a comment",
			"await settle(20);",
			"await waitUntil(() => ready(), 20);",
		].join("\n");
		expect(budgetProblems({ path: "example.test.ts", text })).toEqual([]);
	});
});

describe("hook budgets", () => {
	/** One declared suite, read from the tree. */
	function suite(path: string): Source {
		return { path, text: readFileSync(join(repo, path), "utf-8") };
	}

	test("every browser suite's hooks state a budget", () => {
		for (const path of BROWSER_SUITES) {
			// A suite with no hook left would make this vacuous, so it must still have one.
			expect(suite(path).text, path).toContain("beforeAll(");
			expect(hookBudgetProblems(suite(path)), path).toEqual([]);
		}
	});

	test("names a hook that states no budget, with its line", () => {
		const text = ["beforeAll(async () => {", "\tawait boot();", "});"].join("\n");
		expect(hookBudgetProblems({ path: "suite.test.ts", text })).toEqual([hookOffence("suite.test.ts", 1, undefined)]);
	});

	test("names a hook whose budget is under the floor", () => {
		const text = ["beforeAll(async () => {}, 5000);", "afterAll(async () => {}, 9000);"].join("\n");
		expect(hookBudgetProblems({ path: "suite.test.ts", text })).toEqual([
			hookOffence("suite.test.ts", 1, 5000),
			hookOffence("suite.test.ts", 2, 9000),
		]);
	});

	test("accepts a budget at the floor, a named constant, and a computed one", () => {
		for (const hook of [
			`beforeAll(async () => {}, ${MIN_HOOK_BUDGET_MS})`,
			"beforeAll(async () => {}, BOOT_MS)",
			"beforeAll(async () => {}, budgetFor())",
			"afterAll(async () => {}, 30_000)",
			"afterEach(async () => {}, 30_000)",
		]) {
			expect(
				hookBudgetProblems({ path: "suite.test.ts", text: `openBoardBrowser({ seed });\n${hook};\n` }),
				hook,
			).toEqual([]);
		}
	});
});

describe("fixed sleeps", () => {
	test("no test waits on a fixed sleep but the one whose assertion is time", () => {
		const files = testFiles();
		// A walk that found nothing would make the scan below vacuous.
		expect(files.length).toBeGreaterThan(0);
		const offenders = files.flatMap((path) =>
			fixedSleepProblems({ path, text: readFileSync(join(repo, path), "utf-8") }),
		);
		expect(offenders).toEqual([]);
		// A named window is a declared bet, so the set is closed: a new one reds here (#1436).
		const named = files.flatMap((path) =>
			namedSettleArguments({ path, text: readFileSync(join(repo, path), "utf-8") }),
		);
		expect(named).toHaveLength(24);
	});

	test("every exception still names a sleep that is there", () => {
		// A line number is a promise this list has to keep: when it moves, the entry is stale and
		// the reason it holds is no longer the reason the code has.
		const stale = FIXED_SLEEP_EXCEPTIONS.filter((entry) => {
			const at = entry.at.lastIndexOf(":");
			const path = entry.at.slice(0, at);
			const line = Number(entry.at.slice(at + 1));
			const text = readFileSync(join(repo, path), "utf-8").split("\n")[line - 1] ?? "";
			return !text.includes("waitForTimeout");
		}).map((entry) => `${entry.at}: no waitForTimeout on that line any more`);
		expect(stale).toEqual([]);
	});

	test("the exception list stays empty", () => {
		expect(FIXED_SLEEP_EXCEPTIONS).toEqual([]);
	});

	test("names a fixed sleep with its line, and lets a condition wait through", () => {
		const text = [
			'import { settle } from "./helpers/process.ts";',
			'test("x", async () => {',
			"\tawait page.waitForTimeout(100);",
			"\tawait drawn(page);",
			"\tawait settle(20);",
			"\tawait settle(RACE_MS);",
			"\tawait settle();",
			"\tawait waitFor(async () => ready(), 5000);",
			"});",
		].join("\n");
		expect(fixedSleepProblems({ path: "example.test.ts", text })).toEqual([
			fixedSleepOffence("example.test.ts", 5),
			fixedSleepOffence("example.test.ts", 3),
		]);
		// `settle` is also exported by a dozen modules that take a body, a link or an answer.
		const other =
			'import { settle } from "@gavin-hu/pi-bytefly/lib/surface/http/compress.ts";\nconst seen = settle(buffered(body), "gzip", "GET");';
		expect(fixedSleepProblems({ path: "example.test.ts", text: other })).toEqual([]);
	});
});

/** A stack in the shape Bun prints, one frame per `path:line:column` given. */
function stackOf(...frames: string[]): string {
	return ["Error: waitFor timeout", ...frames.map((frame) => `    at async <anonymous> (${frame})`)].join("\n");
}

/** A test file whose titles a stack can point into. */
const PAGE_SUITE = [
	'describe("a board page", () => {',
	'\ttest("closes on its grace", async () => {',
	"\t\tawait waitFor(() => notifications.length > 0);",
	"\t});",
	"});",
].join("\n");

/** A timeout with the real budget, ready for a fabricated stack. */
function expired(stack: string): WaitTimeout {
	return { budgetMs: 2000, elapsedMs: 2004, predicate: "() => notifications.length > 0", stack };
}

/** Read the page suite for its own path, and nothing else. */
function readPageSuite(path: string): string {
	if (path !== pageTestFile) throw new Error(`unexpected read of ${path}`);
	return PAGE_SUITE;
}

const pageTestFile = join(repo, "extensions", "team", "page.test.ts");
const pageHelper = join(repo, "test", "helpers", "board-page.ts");
describe("the run's clocks", () => {
	test("one case budget, and a spawn watchdog that leaves it room to report", () => {
		expect(SPAWN_WATCHDOG_MS).toBeLessThan(CASE_BUDGET_MS);
		expect(CASE_BUDGET_MS - SPAWN_WATCHDOG_MS, "the margin a failure reports in").toBeGreaterThanOrEqual(MIN_BUDGET_MS);
		expect(SPAWN_WATCHDOG_MS).toBe(CASE_BUDGET_MS - REPORT_MARGIN_MS);
	});
	test("holds both gate names to the same wrapper and the same budget", () => {
		const scripts = (
			JSON.parse(readFileSync(join(repo, "package.json"), "utf-8")) as { scripts: Record<string, string> }
		).scripts;
		// Two names, one owner: `check` decides how wide to run and `check:all` asks it for the full
		// sweep, so a landing and a CI job still share one lock and one budget rather than two chains
		// that can drift apart.
		expect(scripts.check, "bun run check is the wrapper").toContain("scripts/check.ts");
		expect(scripts["check:all"], "bun run check:all is the same wrapper, with --all").toBe(
			"bun run scripts/check.ts --all",
		);
		// `bunfig.toml` has no key for `--timeout` and `setDefaultTimeout` does not reach a hook, so the
		// number still has to ride the command a person types — now the one in the wrapper. The narrow
		// plan carries it on both of its test commands, which `scripts/check.test.ts` asks of every plan.
		const wrapper = readFileSync(join(repo, "scripts", "check.ts"), "utf-8");
		const flag = /"--timeout",\s*"(\d+)"/.exec(wrapper);
		expect(flag?.[1], "scripts/check.ts passes the case budget as --timeout").toBe(String(CASE_BUDGET_MS));
	});

	test("names a case budget written as a literal, with its line", () => {
		const problems = caseBudgetProblems({
			path: "example.test.ts",
			text: ['test("x", () => {}, 5_000);', 'test("y", () => {});'].join("\n"),
		});
		expect(problems).toEqual([caseBudgetOffence("example.test.ts", 1, 5000)]);
	});

	test("accepts a case budget given as a constant or a computed one", () => {
		for (const call of [
			'test("x", () => {}, CASE_BUDGET_MS);',
			'test("x", () => {}, budgetFor());',
			'test("x", () => {});',
			'it("x", () => {}, CASE_BUDGET_MS);',
		]) {
			expect(caseBudgetProblems({ path: "example.test.ts", text: `${call}\n` }), call).toEqual([]);
		}
	});

	test("no test states its budget as a number", () => {
		const files = testFiles();
		expect(files.length).toBeGreaterThan(0);
		const offenders = files.flatMap((path) =>
			caseBudgetProblems({ path, text: readFileSync(join(repo, path), "utf-8") }),
		);
		expect(offenders).toEqual([]);
	});
});

describe("a wait that ran out", () => {
	const cases: Array<{ what: string; timeout: WaitTimeout; read?: (path: string) => string; contains: string }> = [
		{
			what: "names the suite and test that waited, with the line it waited on",
			timeout: expired(stackOf(`${pageTestFile}:3:9`)),
			read: readPageSuite,
			contains: '"a board page > closes on its grace" (extensions/team/page.test.ts:3)',
		},
		{
			what: "keeps walking to the test when a helper issued the wait",
			timeout: expired(stackOf(`${pageHelper}:88:5`, `${pageTestFile}:3:9`)),
			read: readPageSuite,
			contains: '"a board page > closes on its grace" (extensions/team/page.test.ts:3)',
		},
		{
			what: "falls back to the site when no test frame appears",
			timeout: expired(stackOf(`${pageHelper}:88:5`)),
			contains: "test/helpers/board-page.ts:88, predicate:",
		},
		{
			what: "says so when a test file line sits outside every title",
			timeout: expired(stackOf(`${pageTestFile}:1:1`)),
			read: () => 'import { test } from "bun:test";\n',
			contains: "extensions/team/page.test.ts:1 (no enclosing test found), predicate:",
		},
		{
			what: "names no site at all when the stack carries none",
			timeout: expired("Error: waitFor timeout\n    at processTicksAndRejections (node:internal/process:1:1)"),
			contains: "— an unknown call site, predicate:",
		},
	];

	for (const { what, timeout, read, contains } of cases) {
		test(what, async () => {
			const message = await waitTimeoutMessage(timeout, read);
			expect(message).toContain(contains);
			expect(message).toContain("waitFor timed out after 2004ms of a 2000ms budget");
			// A red on a busy box says what to do with itself, not just where it happened.
			expect(message).toContain(CONTENTION_HINT);
			expect(message).toContain("a second red on that same test is a card");
		});
	}

	test("names its own test, file, and budget when a real wait expires", async () => {
		const ready = () => false;
		const message = await waitFor(ready, MIN_BUDGET_MS).then(
			() => "the wait resolved",
			(error: unknown) => (error instanceof Error ? error.message : String(error)),
		);
		expect(message).toContain('"a wait that ran out > names its own test, file, and budget when a real wait expires"');
		expect(message).toMatch(/\(test\/wait-budget\.test\.ts:\d+\)/);
		expect(message).toMatch(/after \d+ms of a 1000ms budget/);
		expect(message).toContain("predicate: ");
		expect(message).toContain(CONTENTION_HINT);
	});

	test("keeps a multi-line predicate on one line, and short", async () => {
		const predicate = `() => ${Array.from({ length: 40 }, (_, index) => `ready(${index})`).join(" && ")}`;
		const message = await waitTimeoutMessage({ ...expired(stackOf(`${pageTestFile}:3:9`)), predicate }, readPageSuite);
		expect(message.split("\n")).toHaveLength(1);
		expect(message).toContain("predicate: () => ready(0) && ready(1)");
		expect(message).toContain("...");
		expect(message.length).toBeLessThan(predicate.length);
	});
});
