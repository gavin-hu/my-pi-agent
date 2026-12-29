/**
 * First-party, escape-first syntax highlighting for the browse code view.
 *
 * This file is the entry and the public surface: it dispatches, and re-exports the names a caller
 * needs. The tokenizer itself is one module per language in `./highlight/` — `languages.ts` answers
 * which scan a file or a fence asks for, `markup.ts` holds the token classes and the one
 * escape-first emitter, and each language has the module its name says.
 *
 * A deliberately small tokenizer for the file types that dominate a repository
 * (JavaScript/TypeScript, JSON, CSS, HTML/XML, shell, Python, Java, YAML, and SQL). It has no
 * dependency and no third-party asset: every literal is escaped with `escapeHtml` as it is emitted,
 * so a highlighted line is exactly as safe as the plain one it replaces. Only a token class name
 * ever reaches the markup.
 *
 * `highlightLines` walks a whole file, so the tokenizers can carry state across lines (block
 * comments, template literals, open HTML tags) without the caller tracking anything. Unknown file
 * types return `undefined` from `detectLanguage` and are rendered plain.
 */

import { escapeHtml } from "./escape.ts";
import { JAVA_KEYWORDS, JAVA_LITERALS, JS_KEYWORDS, JS_LITERALS, NO_KEYWORDS, scanCLike } from "./highlight/clike.ts";
import { scanCss } from "./highlight/css.ts";
import { scanHtml } from "./highlight/html.ts";
import { scanPython } from "./highlight/python.ts";
import { scanShell } from "./highlight/shell.ts";
import { scanSql } from "./highlight/sql.ts";
import { scanYaml } from "./highlight/yaml.ts";
import type { HighlightLanguage } from "./highlight/languages.ts";
import { createState, type TokenClass } from "./highlight/markup.ts";
import { createBudget, type ScanBudget } from "./highlight-scan.ts";

/** Which language a file or a fence asks for: `./highlight/languages.ts`. */
export { detectLanguage, fenceLanguage } from "./highlight/languages.ts";
export type { HighlightLanguage };

/** The token classes a scan emits: `./highlight/markup.ts`. */
export type { TokenClass };

/**
 * Highlight a file's lines, carrying state (block comments, template literals,
 * open HTML tags, CSS brace depth, Python triple-quoted strings) across them.
 * Returns one HTML string per input line, without a wrapper; empty lines stay
 * empty.
 *
 * `budget` is the pass's step allowance (`./highlight-scan.ts`). When it is spent the answer is
 * every line escaped and unhighlighted, never partial markup, and `budget.spent` says which
 * answer this is — so a call that passes no budget still gets a page, just without the note.
 */
export function highlightLines(
	lines: string[],
	language: HighlightLanguage,
	budget: ScanBudget = createBudget(),
): string[] {
	const state = createState(budget);
	const out = lines.map((line) => {
		switch (language) {
			case "js":
			case "ts":
				return scanCLike(line, state, { keywords: JS_KEYWORDS, literals: JS_LITERALS });
			case "json":
				return scanCLike(line, state, { keywords: NO_KEYWORDS, literals: JS_LITERALS, props: true });
			case "java":
				return scanCLike(line, state, {
					keywords: JAVA_KEYWORDS,
					literals: JAVA_LITERALS,
					annotations: true,
				});
			case "css":
				return scanCss(line, state);
			case "html":
				return scanHtml(line, state);
			case "python":
				return scanPython(line, state);
			case "yaml":
				return scanYaml(line, state);
			case "sql":
				return scanSql(line, state);
			case "shell":
				return scanShell(line, state);
			default: {
				const exhaustive: never = language;
				return exhaustive;
			}
		}
	});
	return budget.spent ? lines.map((line) => escapeHtml(line)) : out;
}
