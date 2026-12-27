/**
 * The base-pack boundary gate: base does not know its facets.
 *
 * The code, team and wechat packs build on this one. Base may share its `lib/` with them, but it may
 * not name their packages, tools, config sections or records, and its tests may not reach into their
 * directories (AGENTS.md#invariants). This gate measures that edge before the records move: it scans
 * shipped non-test sources for facet imports and vocabulary, scans base tests for sibling-pack
 * references, and pins today's findings in the allowlist below. Each decoupling wave shrinks the
 * list; a new finding reds, and a fixed one whose entry was not removed also reds.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** The base pack, from this suite's foot in `extensions/`. */
const BASE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The three facet suffixes, and the helpers that spell their package and directory names. */
const FACETS = ["code", "team", "wechat"] as const;
const facetName = (facet: string): string => `pi-bytefly-${facet}`;
const facetPackage = (facet: string): string => `@gavin-hu/${facetName(facet)}`;
const facetDirectory = (facet: string): string => `packages/${facetName(facet)}`;
const FACET_PACKAGES = FACETS.map(facetName);
const FACET_NAME = /\bpi-bytefly-(?:code|team|wechat)\b/gi;

/** Base's own npm name, whose `lib/` subpaths are scanned for facet record targets. */
const BASE_PACKAGE = "@gavin-hu/pi-bytefly";

/** A facet package import specifier, scoped and subpath-bearing. */
const FACET_IMPORT = /^@gavin-hu\/pi-bytefly-(?:code|team|wechat)(?:\/|$)/;

/** Facet vocabulary beyond package names: tool names, config sections and record names. */
const VOCABULARY = [
	"card",
	"team",
	"board",
	"code_review",
	"send_wechat",
	"codebase",
	"wechat",
	"file-browse",
	"code-review",
] as const;

/** The record directory names the team facet owns. */
const RECORD_SEGMENTS = new Set(["board", "team", "card"]);

/** Config-section words that are matched only as a section name, not anywhere in prose. */
const SECTION_ONLY = new Set(["codebase", "wechat", "file-browse", "code-review"]);

const temps: string[] = [];
afterAll(() => {
	for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

interface ParsedSource {
	imports: string[];
	literals: string[];
	templates: string[];
	identifiers: string[];
	properties: string[];
	constants: string[];
}

/** Escape a literal for a regular expression. */
function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const TEXT_MATCHERS = VOCABULARY.map((term) => ({
	term,
	pattern: new RegExp(`(^|[^a-z0-9_-])${escapeRegExp(term)}s?($|[^a-z0-9_-])`, "i"),
}));

const MULTI_WORD_TERMS = VOCABULARY.filter((term) => term.includes("_") || term.includes("-")).map((term) => ({
	term,
	pattern: new RegExp(`(^|[^a-z0-9])${escapeRegExp(term)}($|[^a-z0-9])`, "i"),
}));

const SINGLE_WORD_TERMS = new Set<string>(
	VOCABULARY.filter((term) => !term.includes("_") && !term.includes("-") && !SECTION_ONLY.has(term)),
);

/** Every `.ts` file under `root`, relative and posix-slashed, sorted. */
function tsFiles(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === "node_modules") continue;
			const full = join(dir, entry.name);
			if (entry.isDirectory()) {
				walk(full);
				continue;
			}
			if (!entry.name.endsWith(".ts")) continue;
			found.push(relative(root, full).split(sep).join("/"));
		}
	};
	walk(root);
	return found.sort();
}

/** Whether a string literal is a module specifier rather than a value in the source. */
function isModuleSpecifier(node: ts.StringLiteral | ts.NoSubstitutionTemplateLiteral): boolean {
	const parent = node.parent;
	if (parent === undefined) return false;
	if ((ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) && parent.moduleSpecifier === node)
		return true;
	if (ts.isExternalModuleReference(parent) && parent.expression === node) return true;
	if (ts.isCallExpression(parent)) {
		const isImport = parent.expression.kind === ts.SyntaxKind.ImportKeyword;
		const isRequire = ts.isIdentifier(parent.expression) && parent.expression.text === "require";
		if ((isImport || isRequire) && parent.arguments[0] === node) return true;
	}
	return false;
}

/** The imports, plain string literals and identifiers of one source, comments excluded. */
function parseSource(file: string, source: string): ParsedSource {
	const parsed: ParsedSource = {
		imports: [],
		literals: [],
		templates: [],
		identifiers: [],
		properties: [],
		constants: [],
	};
	const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
			const specifier = node.moduleSpecifier;
			if (specifier !== undefined && ts.isStringLiteral(specifier)) parsed.imports.push(specifier.text);
		} else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
			const expression = node.moduleReference.expression;
			if (expression !== undefined && ts.isStringLiteral(expression)) parsed.imports.push(expression.text);
		} else if (ts.isCallExpression(node)) {
			const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
			const isRequire = ts.isIdentifier(node.expression) && node.expression.text === "require";
			const argument = node.arguments[0];
			if ((isImport || isRequire) && argument !== undefined && ts.isStringLiteral(argument)) {
				parsed.imports.push(argument.text);
			}
		} else if (ts.isStringLiteral(node)) {
			if (!isModuleSpecifier(node)) parsed.literals.push(node.text);
		} else if (ts.isNoSubstitutionTemplateLiteral(node)) {
			if (!isModuleSpecifier(node)) parsed.templates.push(node.text);
		} else if (ts.isIdentifier(node)) {
			parsed.identifiers.push(node.text);
			if (isPropertyName(node)) parsed.properties.push(node.text);
			if (/^[A-Z][A-Z0-9_]+$/.test(node.text)) parsed.constants.push(node.text);
		}
		ts.forEachChild(node, visit);
	};
	visit(sourceFile);
	return parsed;
}

/** Whether an identifier is the name of a property, member, or binding field. */
function isPropertyName(node: ts.Identifier): boolean {
	const parent = node.parent;
	if (parent === undefined) return false;
	if (
		ts.isPropertyAssignment(parent) ||
		ts.isPropertySignature(parent) ||
		ts.isPropertyDeclaration(parent) ||
		ts.isPropertyAccessExpression(parent) ||
		ts.isShorthandPropertyAssignment(parent) ||
		ts.isBindingElement(parent) ||
		ts.isMethodDeclaration(parent)
	) {
		return parent.name === node;
	}
	if (ts.isQualifiedName(parent)) return parent.right === node;
	return false;
}

/** The lowercased words of an identifier, split on camelCase and separators. */
function identifierWords(name: string): string[] {
	return name
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
		.split(/[^A-Za-z0-9]+/)
		.filter((word) => word !== "")
		.map((word) => word.toLowerCase());
}

/** The facet vocabulary one identifier names. */
function vocabularyOfIdentifier(name: string): string[] {
	const found = new Set<string>();
	const words = identifierWords(name);
	for (const term of SINGLE_WORD_TERMS) {
		if (words.some((word) => word === term || word === `${term}s`)) found.add(term);
	}
	const lower = name.toLowerCase();
	for (const { term, pattern } of MULTI_WORD_TERMS) {
		if (pattern.test(lower)) found.add(term);
	}
	for (const term of SECTION_ONLY) {
		if (lower === term) found.add(term);
	}
	return [...found];
}

/** The facet vocabulary one plain string literal names. */
function vocabularyOfText(text: string): string[] {
	const found: string[] = [];
	const withoutPackages = text.replace(FACET_NAME, " ");
	const trimmed = withoutPackages.trim().toLowerCase();
	for (const { term, pattern } of TEXT_MATCHERS) {
		if (SECTION_ONLY.has(term)) {
			if (trimmed === term || trimmed.startsWith(`${term}.`)) found.push(term);
			continue;
		}
		if (pattern.test(withoutPackages)) found.push(term);
	}
	return found;
}

/** The facet record folder a path sits under, if any. */
function recordFolderOf(path: string): string | undefined {
	const folders = path.split("/").slice(0, -1);
	return folders.find((folder) => RECORD_SEGMENTS.has(folder));
}

/** The path an import resolves to, relative to `baseRoot`, posix-slashed. */
function resolvedTarget(specifier: string, fromFile: string, baseRoot: string): string {
	return relative(baseRoot, resolve(dirname(fromFile), specifier))
		.split(sep)
		.join("/");
}

/** The findings in one base tree, sorted and unique: `<file> → <rule>:<detail>`. */
function findingsIn(baseRoot: string): string[] {
	const findings = new Set<string>();
	for (const rel of tsFiles(baseRoot)) {
		const absolute = join(baseRoot, rel);
		const parsed = parseSource(absolute, readFileSync(absolute, "utf8"));
		if (rel.endsWith(".test.ts")) {
			for (const text of [...parsed.imports, ...parsed.literals, ...parsed.templates]) {
				const lower = text.toLowerCase();
				for (const name of FACET_PACKAGES) {
					if (lower.includes(name)) findings.add(`${rel} → test-sibling:${name}`);
				}
			}
			continue;
		}

		const folder = recordFolderOf(rel);
		if (folder !== undefined) findings.add(`${rel} → facet-record-path:${folder}`);

		for (const specifier of parsed.imports) {
			if (FACET_IMPORT.test(specifier)) {
				findings.add(`${rel} → facet-import:${specifier}`);
				continue;
			}
			if (specifier.startsWith(".")) {
				const target = resolvedTarget(specifier, absolute, baseRoot);
				if (target.startsWith("..")) {
					findings.add(`${rel} → facet-import:${specifier}`);
					continue;
				}
				if (folder === undefined && recordFolderOf(target) !== undefined) {
					findings.add(`${rel} → facet-record-path:${target}`);
				}
				continue;
			}
			if (folder === undefined && specifier.startsWith(`${BASE_PACKAGE}/`)) {
				const subpath = specifier.slice(BASE_PACKAGE.length + 1);
				if (recordFolderOf(subpath) !== undefined) findings.add(`${rel} → facet-record-path:${subpath}`);
			}
		}

		for (const literal of parsed.literals) {
			const lower = literal.toLowerCase();
			for (const name of FACET_PACKAGES) {
				if (lower.includes(name)) findings.add(`${rel} → facet-package:${name}`);
			}
			for (const term of vocabularyOfText(literal)) findings.add(`${rel} → facet-vocab:${term}`);
		}

		for (const template of parsed.templates) {
			const lower = template.toLowerCase();
			for (const name of FACET_PACKAGES) {
				if (lower.includes(name)) findings.add(`${rel} → facet-package:${name}`);
			}
		}

		for (const identifier of [...parsed.properties, ...parsed.constants]) {
			for (const term of vocabularyOfIdentifier(identifier)) findings.add(`${rel} → facet-vocab:${term}`);
		}
		for (const identifier of parsed.identifiers) {
			if (SINGLE_WORD_TERMS.has(identifier)) findings.add(`${rel} → facet-vocab:${identifier}`);
		}
	}
	return [...findings].sort();
}

/** One facet package finding, spelled without a literal sibling package name in this suite. */
const facetFinding = (file: string, rule: string, facet: string): string => `${file} → ${rule}:${facetName(facet)}`;

/** The baseline: today's coupling, pinned both ways and shrunk one decoupling wave at a time. */
const ALLOWLIST: readonly string[] = [
	"extensions/bytefly/footer/register.ts → facet-record-path:lib/record/board/settings.ts",
	"extensions/bytefly/footer/register.ts → facet-record-path:lib/record/team/open.ts",
	"extensions/bytefly/footer/register.ts → facet-record-path:lib/record/team/teammate.ts",
	"extensions/bytefly/footer/register.ts → facet-vocab:team",
	"extensions/bytefly/project/readiness.ts → facet-vocab:team",
	"extensions/bytefly/project/tool.ts → facet-record-path:lib/record/board/settings.ts",
	"extensions/bytefly/project/tool.ts → facet-vocab:card",
	"extensions/bytefly/project/tool.ts → facet-vocab:team",
	facetFinding("extensions/bytefly/release.test.ts", "test-sibling", "code"),
	facetFinding("extensions/bytefly/release.test.ts", "test-sibling", "team"),
	facetFinding("extensions/bytefly/release.test.ts", "test-sibling", "wechat"),
	facetFinding("extensions/bytefly/release.ts", "facet-package", "code"),
	facetFinding("extensions/bytefly/release.ts", "facet-package", "team"),
	facetFinding("extensions/bytefly/release.ts", "facet-package", "wechat"),
	"extensions/bytefly/settings/catalogue.ts → facet-record-path:lib/record/board/settings.ts",
	"extensions/bytefly/settings/catalogue.ts → facet-vocab:board",
	"extensions/bytefly/settings/catalogue.ts → facet-vocab:card",
	"extensions/bytefly/settings/catalogue.ts → facet-vocab:team",
	"extensions/bytefly/settings/rules.ts → facet-record-path:lib/record/board/settings.ts",
	facetFinding("extensions/bytefly/skill-surface.test.ts", "test-sibling", "code"),
	facetFinding("extensions/bytefly/skill-surface.test.ts", "test-sibling", "team"),
	facetFinding("extensions/bytefly/skill-surface.test.ts", "test-sibling", "wechat"),
	facetFinding("extensions/bytefly/stage-packages.test.ts", "test-sibling", "code"),
	facetFinding("extensions/bytefly/stage-packages.test.ts", "test-sibling", "team"),
	facetFinding("extensions/bytefly/stage-packages.test.ts", "test-sibling", "wechat"),
	facetFinding("extensions/bytefly/update/register.test.ts", "test-sibling", "team"),
	"extensions/capability/register.ts → facet-vocab:team",
	"extensions/memory/store.ts → facet-record-path:lib/record/team/open.ts",
	"extensions/memory/store.ts → facet-vocab:team",
	"extensions/plan/board/live-plans.ts → facet-record-path:board",
	"extensions/plan/board/live-plans.ts → facet-vocab:board",
	"extensions/plan/board/live-plans.ts → facet-vocab:card",
	"extensions/plan/doc/notes.ts → facet-vocab:card",
	"extensions/plan/index.ts → facet-vocab:board",
	"extensions/plan/index.ts → facet-vocab:card",
	"extensions/plan/plan-compose.ts → facet-vocab:card",
	"extensions/plan/plans.ts → facet-vocab:card",
	"extensions/plan/policy.ts → facet-vocab:board",
	"extensions/plan/policy.ts → facet-vocab:code_review",
	"extensions/plan/prune.ts → facet-record-path:extensions/plan/board/live-plans.ts",
	"extensions/plan/prune.ts → facet-vocab:board",
	"lib/base/project.ts → facet-vocab:card",
	"lib/base/project.ts → facet-vocab:team",
	"lib/host/effects.ts → facet-vocab:board",
	"lib/host/events.ts → facet-vocab:card",
	"lib/host/policy/effect-table.ts → facet-vocab:board",
	"lib/host/policy/effect-table.ts → facet-vocab:card",
	"lib/host/policy/effect-table.ts → facet-vocab:code_review",
	"lib/host/policy/effect-table.ts → facet-vocab:send_wechat",
	"lib/host/policy/effect-table.ts → facet-vocab:team",
	"lib/host/policy/mode-stack.ts → facet-vocab:board",
	"lib/host/routing.ts → facet-vocab:code_review",
	"lib/host/routing.ts → facet-vocab:send_wechat",
	"lib/host/tool-names.ts → facet-vocab:card",
	"lib/host/tool-names.ts → facet-vocab:code_review",
	"lib/host/tool-names.ts → facet-vocab:send_wechat",
	"lib/host/tool-names.ts → facet-vocab:team",
	"lib/record/board/card.ts → facet-record-path:board",
	"lib/record/board/card.ts → facet-vocab:card",
	"lib/record/board/contract.ts → facet-record-path:board",
	"lib/record/board/contract.ts → facet-vocab:board",
	"lib/record/board/contract.ts → facet-vocab:card",
	"lib/record/board/escalation.ts → facet-record-path:board",
	"lib/record/board/lane.ts → facet-record-path:board",
	"lib/record/board/lane.ts → facet-vocab:card",
	"lib/record/board/mark.ts → facet-record-path:board",
	"lib/record/board/mark.ts → facet-vocab:card",
	"lib/record/board/path.ts → facet-record-path:board",
	"lib/record/board/path.ts → facet-vocab:board",
	"lib/record/board/path.ts → facet-vocab:card",
	"lib/record/board/pile.ts → facet-record-path:board",
	"lib/record/board/pile.ts → facet-vocab:board",
	"lib/record/board/pile.ts → facet-vocab:card",
	"lib/record/board/settings.ts → facet-record-path:board",
	"lib/record/board/settings.ts → facet-vocab:board",
	"lib/record/board/settings.ts → facet-vocab:team",
	"lib/record/board/sign.ts → facet-record-path:board",
	"lib/record/board/sign.ts → facet-vocab:card",
	"lib/record/board/verification.ts → facet-record-path:board",
	"lib/record/board/verification.ts → facet-vocab:card",
	"lib/record/plans/ledger.ts → facet-vocab:card",
	"lib/record/team/open.ts → facet-record-path:team",
	"lib/record/team/open.ts → facet-vocab:team",
	"lib/record/team/root.ts → facet-record-path:team",
	"lib/record/team/root.ts → facet-vocab:board",
	"lib/record/team/root.ts → facet-vocab:card",
	"lib/record/team/root.ts → facet-vocab:team",
	"lib/record/team/teammate.ts → facet-record-path:team",
	"lib/record/team/teammate.ts → facet-vocab:team",
	"lib/record/workflow/actions.ts → facet-vocab:board",
	"lib/record/workflow/actions.ts → facet-vocab:card",
	"lib/record/workflow/actions.ts → facet-vocab:team",
	"lib/record/workflow/readiness.ts → facet-record-path:lib/record/board/settings.ts",
	"lib/record/workflow/readiness.ts → facet-vocab:card",
	"lib/record/workflow/readiness.ts → facet-vocab:team",
	facetFinding("lib/surface/page/examples.test.ts", "test-sibling", "code"),
	facetFinding("lib/surface/page/examples.test.ts", "test-sibling", "team"),
	facetFinding("lib/surface/page/examples.test.ts", "test-sibling", "wechat"),
	"lib/surface/tui/glyphs.ts → facet-vocab:card",
	"lib/surface/tui/glyphs.ts → facet-vocab:team",
	"lib/surface/tui/glyphs.ts → facet-vocab:wechat",
];

/** A synthetic base tree written to a temp dir and scanned by the same walker. */
function syntheticBase(files: Record<string, string>): string {
	const root = mkdtempSync(join(tmpdir(), "bytefly-pack-boundary-"));
	temps.push(root);
	const base = join(root, "pi-bytefly");
	for (const [path, source] of Object.entries(files)) {
		const full = join(base, path);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	return base;
}

describe("base-pack boundary", () => {
	test("names no facet in base sources and no sibling pack in base tests, with the allowlist both ways", () => {
		const measured = findingsIn(BASE_ROOT);
		const declared = [...ALLOWLIST].sort();
		expect(measured).toEqual(declared);
	});

	test("flags a facet import, package, tool, config, record path and sibling test reference", () => {
		const base = syntheticBase({
			"extensions/a/index.ts": [
				`import { one } from "${facetPackage("code")}/extensions/x.ts";`,
				`const pkg = "${facetName("team")}";`,
				'const tool = "card";',
				'const section = "wechat";',
				'const state = { boardStore: "x", teamStore: "y" };',
				'const lookalike = "discard";',
			].join("\n"),
			"lib/record/board/thing.ts": "export const thing = 1;\n",
			"extensions/b/use.ts": `import { open } from "${BASE_PACKAGE}/lib/record/team/open.ts";\nexport const use = open;\n`,
			"extensions/c/use.test.ts": `const p = "${facetDirectory("wechat")}/extensions";\nexport const p2 = p;\n`,
		});
		expect(findingsIn(base)).toEqual(
			[
				`extensions/a/index.ts → facet-import:${facetPackage("code")}/extensions/x.ts`,
				`extensions/a/index.ts → facet-package:${facetName("team")}`,
				"extensions/a/index.ts → facet-vocab:board",
				"extensions/a/index.ts → facet-vocab:card",
				"extensions/a/index.ts → facet-vocab:team",
				"extensions/a/index.ts → facet-vocab:wechat",
				"extensions/b/use.ts → facet-record-path:lib/record/team/open.ts",
				`extensions/c/use.test.ts → test-sibling:${facetName("wechat")}`,
				"lib/record/board/thing.ts → facet-record-path:board",
			].sort(),
		);
	});

	test("ignores comments and words that only contain a facet word", () => {
		const base = syntheticBase({
			"extensions/clean/index.ts": [
				"// card team board wechat codebase code_review send_wechat",
				`/* ${facetName("code")} */`,
				'const ok = "discard";',
				'const room = "boardroom";',
				'const css = "--radius-card:10px";',
				"const editingCard = 1;",
				"const cards: string[] = [];",
				"export const plain = ok + room + css + editingCard + cards.length;",
			].join("\n"),
		});
		expect(findingsIn(base)).toEqual([]);
	});
});
