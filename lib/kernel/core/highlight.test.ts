/**
 * The escape-first tokenizer behind a code block: which language a fence names, the lines a code
 * block draws escaped at the boundary so file content cannot become markup, and the guard that keeps
 * a scan loop from spinning.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import ts from "typescript";
import { createBudget } from "./highlight-scan.ts";
import { detectLanguage, fenceLanguage, highlightLines, type HighlightLanguage } from "./highlight.ts";

/** One loop that repeats over a line in the tokenizer's source, and where it sits. */
interface ScanLoop {
	/** The line the loop opens on, in the source it was read from. */
	line: number;
	/** Whether it cannot spin: its condition spends a step, or its own header advances. */
	guarded: boolean;
}

/** Whether a loop's one-line body is the advance itself: `i++`, `--j`, `i += 2`. */
function advances(body: ts.Statement): boolean {
	const expression = ts.isExpressionStatement(body) ? body.expression : body;
	if (ts.isPostfixUnaryExpression(expression) || ts.isPrefixUnaryExpression(expression)) return true;
	if (!ts.isBinaryExpression(expression)) return false;
	const operator = expression.operatorToken.kind;
	return operator === ts.SyntaxKind.PlusEqualsToken || operator === ts.SyntaxKind.MinusEqualsToken;
}

/**
 * The loops in one tokenizer module that repeat over a line, and whether each one is guarded.
 *
 * Parsed, not scanned: a `while` in a comment, a string or a keyword table is not a loop. A classic
 * `for` header with an incrementor cannot spin, and neither can a one-line body that is the advance,
 * so both count as guarded. A block body has to name `spendStep` in its condition even when every
 * branch advances today, because the branch that forgets is the one nobody sees — that is #1036,
 * and a spin blocks bun's timer, so only a kill from outside ends the run. `for…of` and `for…in`
 * walk a value the module built; their bodies are visited and the loops themselves are not read.
 */
function scanLoops(source: string): ScanLoop[] {
	const file = ts.createSourceFile("tokenizer.ts", source, ts.ScriptTarget.ESNext);
	const loops: ScanLoop[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isForStatement(node)) {
			const condition = ts.isForStatement(node) ? node.condition : node.expression;
			const spends = condition !== undefined && condition.getText(file).includes("spendStep(");
			const advancesInHeader = ts.isForStatement(node)
				? node.incrementor !== undefined
				: !ts.isBlock(node.statement) && advances(node.statement);
			loops.push({
				line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
				guarded: spends || advancesInHeader,
			});
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	return loops;
}

/** The tokenizer's modules: the scans that walk a line, the vocabulary, and the character reads. */
const TOKENIZER_MODULES = [
	"highlight.ts",
	"highlight-scan.ts",
	"highlight/css.ts",
	"highlight/html.ts",
	"highlight/python.ts",
	"highlight/sql.ts",
	"highlight/yaml.ts",
	"highlight/shell.ts",
	"highlight/languages.ts",
	"highlight/markup.ts",
];

/** Highlight and join lines so token assertions read as one string. */
function highlighted(lines: string[], language: HighlightLanguage): string {
	return highlightLines(lines, language).join("\n");
}

describe("detectLanguage", () => {
	test("maps the supported extensions, case-insensitively and by basename", () => {
		expect(detectLanguage("a.ts")).toBe("ts");
		expect(detectLanguage("dir/App.TSX")).toBe("ts");
		expect(detectLanguage("app.jsx")).toBe("js");
		expect(detectLanguage("package.json")).toBe("json");
		expect(detectLanguage("theme.scss")).toBe("css");
		expect(detectLanguage("index.html")).toBe("html");
		expect(detectLanguage("run.sh")).toBe("shell");
		expect(detectLanguage("script.py")).toBe("python");
		expect(detectLanguage("Main.java")).toBe("java");
		expect(detectLanguage("config.yml")).toBe("yaml");
		expect(detectLanguage("query.sql")).toBe("sql");
	});

	test("returns nothing for plain or unmapped files", () => {
		expect(detectLanguage("a.txt")).toBeUndefined();
		expect(detectLanguage("README.md")).toBeUndefined();
		expect(detectLanguage("Makefile")).toBeUndefined();
	});
});

describe("fenceLanguage", () => {
	test("maps extension-style and long-form fence tokens", () => {
		expect(fenceLanguage("ts")).toBe("ts");
		expect(fenceLanguage("typescript")).toBe("ts");
		expect(fenceLanguage(".py")).toBe("python");
		expect(fenceLanguage("Python3")).toBe("python");
		expect(fenceLanguage("bash")).toBe("shell");
		expect(fenceLanguage("postgresql")).toBe("sql");
		expect(fenceLanguage("yml")).toBe("yaml");
	});

	test("ignores the rest of the info string and unknown tokens", () => {
		expect(fenceLanguage("ts title=x.ts")).toBe("ts");
		expect(fenceLanguage("")).toBeUndefined();
		expect(fenceLanguage("mystery")).toBeUndefined();
	});
});

describe("highlightLines", () => {
	test("keeps one output line per input line", () => {
		expect(highlightLines(["", "x", ""], "js")).toEqual(["", "x", ""]);
	});

	test("highlights JavaScript keywords, numbers, literals, and comments", () => {
		const html = highlighted(["const x = 1;", "if (a) return true; // note"], "js");
		expect(html).toContain(`<span class="tok-keyword">const</span>`);
		expect(html).toContain(`<span class="tok-number">1</span>`);
		expect(html).toContain(`<span class="tok-keyword">if</span>`);
		expect(html).toContain(`<span class="tok-literal">true</span>`);
		expect(html).toContain(`<span class="tok-comment">// note</span>`);
	});

	test("escapes file content instead of emitting it as markup", () => {
		const html = highlighted([`const a = "</span><img src=x onerror=1>";`], "js");
		expect(html).toContain("&lt;/span&gt;&lt;img");
		expect(html).not.toContain("<img");
	});

	test("carries a block comment and a template literal across lines", () => {
		const html = highlighted(["/* a", "b */", "const c = `x", "y`;"], "js");
		expect(html).toContain(`<span class="tok-comment">/* a</span>`);
		expect(html).toContain(`<span class="tok-comment">b */</span>`);
		expect(html).toContain(`<span class="tok-keyword">const</span>`);
		expect(html).toContain(`<span class="tok-string">\`x</span>`);
		expect(html).toContain(`<span class="tok-string">y\`</span>`);
	});

	test("highlights JSON keys as properties and values as strings", () => {
		const html = highlighted(['{"name": "serve", "ok": true, "n": null}'], "json");
		expect(html).toContain(`<span class="tok-prop">&quot;name&quot;</span>`);
		expect(html).toContain(`<span class="tok-string">&quot;serve&quot;</span>`);
		expect(html).toContain(`<span class="tok-literal">true</span>`);
		expect(html).toContain(`<span class="tok-literal">null</span>`);
	});

	test("highlights CSS properties inside a block but not the selector", () => {
		const html = highlighted(["a:hover {", "  color: #fff;", "  width: 12px;", "}"], "css");
		expect(html).toContain("a:hover {");
		expect(html).not.toContain(`<span class="tok-prop">a</span>`);
		expect(html).toContain(`<span class="tok-prop">color</span>`);
		expect(html).toContain(`<span class="tok-number">#fff</span>`);
		expect(html).toContain(`<span class="tok-prop">width</span>`);
		expect(html).toContain(`<span class="tok-number">12px</span>`);
	});

	test("highlights CSS comments and at-rules", () => {
		const html = highlighted(["/* c */", "@media (min-width: 600px) {"], "css");
		expect(html).toContain(`<span class="tok-comment">/* c */</span>`);
		expect(html).toContain(`<span class="tok-keyword">@media</span>`);
	});

	test("highlights HTML tags, attributes, and values", () => {
		const html = highlighted([`<a href="/view" class='x'>y</a>`], "html");
		expect(html).toContain(`<span class="tok-tag">a</span>`);
		expect(html).toContain(`<span class="tok-attr">href</span>`);
		expect(html).toContain(`<span class="tok-string">&quot;/view&quot;</span>`);
		expect(html).toContain(`<span class="tok-string">&#39;x&#39;</span>`);
	});

	test("carries an HTML comment and an open tag across lines", () => {
		const html = highlighted(["<!-- a", "b -->", "<div", `  class="x">`, "</div>"], "html");
		expect(html).toContain(`<span class="tok-comment">&lt;!-- a</span>`);
		expect(html).toContain(`<span class="tok-comment">b --&gt;</span>`);
		expect(html).toContain(`<span class="tok-tag">div</span>`);
		expect(html).toContain(`<span class="tok-attr">class</span>`);
	});

	test("treats a stray angle bracket in HTML text as text", () => {
		const html = highlighted(["a < b"], "html");
		expect(html).toBe("a &lt; b");
	});

	test("highlights shell variables, comments, strings, and keywords", () => {
		const html = highlighted([`x=$HOME # note`, `if [ -f 'a b' ]; then`, "  echo hi"], "shell");
		expect(html).toContain(`<span class="tok-var">$HOME</span>`);
		expect(html).toContain(`<span class="tok-comment"># note</span>`);
		expect(html).toContain(`<span class="tok-keyword">if</span>`);
		expect(html).toContain(`<span class="tok-keyword">then</span>`);
		expect(html).toContain(`<span class="tok-string">&#39;a b&#39;</span>`);
	});

	test("highlights Python keywords, literals, decorators, and comments", () => {
		const html = highlighted(["@decorator", "def f(x):", "    return None  # done"], "python");
		expect(html).toContain(`<span class="tok-keyword">@decorator</span>`);
		expect(html).toContain(`<span class="tok-keyword">def</span>`);
		expect(html).toContain(`<span class="tok-keyword">return</span>`);
		expect(html).toContain(`<span class="tok-literal">None</span>`);
		expect(html).toContain(`<span class="tok-comment"># done</span>`);
	});

	test("carries a Python triple-quoted string across lines", () => {
		const html = highlighted(['x = """a', 'b"""', "y = 1"], "python");
		expect(html).toContain(`<span class="tok-string">&quot;&quot;&quot;a</span>`);
		expect(html).toContain(`<span class="tok-string">b&quot;&quot;&quot;</span>`);
		expect(html).toContain(`<span class="tok-number">1</span>`);
	});

	test("highlights Java keywords, annotations, and literals", () => {
		const html = highlighted(["@Override", "public boolean ok() { return true; }"], "java");
		expect(html).toContain(`<span class="tok-keyword">@Override</span>`);
		expect(html).toContain(`<span class="tok-keyword">public</span>`);
		expect(html).toContain(`<span class="tok-keyword">return</span>`);
		expect(html).toContain(`<span class="tok-literal">true</span>`);
	});

	test("highlights YAML keys, literals, and comments", () => {
		const html = highlighted(["name: serve", "  - enabled: true", "count: 3 # note", "---"], "yaml");
		expect(html).toContain(`<span class="tok-prop">name</span>`);
		expect(html).toContain(`<span class="tok-prop">enabled</span>`);
		expect(html).toContain(`<span class="tok-literal">true</span>`);
		expect(html).toContain(`<span class="tok-number">3</span>`);
		expect(html).toContain(`<span class="tok-comment"># note</span>`);
		expect(html).toContain(`<span class="tok-keyword">---</span>`);
	});

	test("keeps a sign inside a YAML number instead of stalling on it", () => {
		// A lockfile line from a stuck agent: `+0` in an integrity hash. Read from the sign, the scan
		// used to return to the same index and spin there forever.
		const html = highlighted(
			["x: +5", "x: -3", "x: a+1", "    resolution: {integrity: sha512-k0hagDDq/6w4v+0Sp4w"],
			"yaml",
		);
		expect(html).toContain(`: <span class="tok-number">+5</span>`);
		expect(html).toContain(`: <span class="tok-number">-3</span>`);
		expect(html).toContain(`a<span class="tok-number">+1</span>`);
		expect(html).toContain(`w4v<span class="tok-number">+0</span>Sp4w`);
	});

	test("highlights SQL keywords case-insensitively and escapes doubled quotes", () => {
		const html = highlighted(["SELECT * FROM t WHERE name = 'it''s'", "-- note", "/* block */"], "sql");
		expect(html).toContain(`<span class="tok-keyword">SELECT</span>`);
		expect(html).toContain(`<span class="tok-keyword">FROM</span>`);
		expect(html).toContain(`<span class="tok-keyword">WHERE</span>`);
		expect(html).toContain(`<span class="tok-string">&#39;it&#39;&#39;s&#39;</span>`);
		expect(html).toContain(`<span class="tok-comment">-- note</span>`);
		expect(html).toContain(`<span class="tok-comment">/* block */</span>`);
	});
});

describe("the step budget", () => {
	/** One line per language the tokenizer knows, each long enough to need a second step. */
	const SAMPLE: Record<HighlightLanguage, string> = {
		js: 'const x = "s";',
		ts: "const x: number = 1;",
		json: '{"n": 1}',
		css: "a { color: red; }",
		html: '<a href="/x">y</a>',
		shell: "x=$HOME # c",
		python: "def f(): return None",
		java: "public int x = 1;",
		yaml: "name: serve # c",
		sql: "SELECT 1",
	};

	test("a spent pass answers the plain escaped lines, and says so", () => {
		const budget = createBudget(1);
		const out = highlightLines(['const a = "<b>";'], "ts", budget);
		expect(budget.spent).toBe(true);
		expect(out).toEqual(["const a = &quot;&lt;b&gt;&quot;;"]);
	});

	test("stops every language's scan, so no tokenizer can hold the page", () => {
		// The guard is one step per loop iteration, in each of the eight scanners. A language missing
		// its guard leaves `spent` false here — which is the shape of a render that never returns.
		const unguarded = (Object.keys(SAMPLE) as HighlightLanguage[]).filter((language) => {
			const budget = createBudget(1);
			highlightLines([SAMPLE[language]], language, budget);
			return !budget.spent;
		});
		expect(unguarded).toEqual([]);
	});

	test("counts steps, so a pass given enough finishes the line a low one was denied", () => {
		const denied = createBudget(1);
		highlightLines(["const x = 1;"], "ts", denied);
		expect(denied.spent).toBe(true);
		const allowed = createBudget(100);
		expect(highlightLines(["const x = 1;"], "ts", allowed)[0]).toContain('<span class="tok-keyword">const</span>');
		expect(allowed.spent).toBe(false);
	});
});

describe("the scan loops' guard", () => {
	test("every loop that repeats over a line spends a step or advances in its own header", () => {
		// A budget bounds a loop that spends, and nothing bounds a loop that was added without the call:
		// it spins, bun's own timer never fires, and only a kill from outside ends the run. So the shape
		// is read here, where a missing guard fails a case instead of wedging the suite.
		const unguarded = TOKENIZER_MODULES.flatMap((module) =>
			scanLoops(readFileSync(join(import.meta.dir, module), "utf8")).map((loop) => ({ module, ...loop })),
		)
			.filter((loop) => !loop.guarded)
			.map(
				(loop) =>
					`lib/kernel/core/${loop.module}:${loop.line}: a loop that repeats over a line without \`spendStep\`, so a branch that forgets to advance spins for ever; add the guard to its condition, or advance in its own header`,
			);
		expect(unguarded, "an unguarded scan loop hangs the run instead of failing a case").toEqual([]);
	});

	test("reads a guarded loop, a header advance, and the shapes that spin", () => {
		// The reader's own inverse: a case that only ever sees this tree cannot tell a rule that holds
		// from one that stopped matching, so every shape is manufactured here.
		const source = [
			"function a(line: string) {",
			"  while (i < line.length && spendStep(budget)) { i++; }",
			"  while (i < line.length) { i++; }",
			"  while (i < line.length) i++;",
			"  do { i++; } while (i < line.length && spendStep(budget));",
			"  for (let i = 0; i < line.length; i++) {}",
			"  for (;;) { i++; }",
			"  while (i < line.length) doThing();",
			"  for (const ch of line) { i++; }",
			"}",
		].join("\n");
		expect(scanLoops(source)).toEqual([
			{ line: 2, guarded: true },
			{ line: 3, guarded: false },
			{ line: 4, guarded: true },
			{ line: 5, guarded: true },
			{ line: 6, guarded: true },
			{ line: 7, guarded: false },
			{ line: 8, guarded: false },
		]);
	});
});
