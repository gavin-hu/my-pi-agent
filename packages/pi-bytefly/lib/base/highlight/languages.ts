/**
 * Which tokenizer a file or a fenced block asks for.
 *
 * Two tables and two lookups, kept apart from the scans: a filename's extension is the page's
 * question, a fence's info string is markdown's, and both answer in the one vocabulary the scanners
 * are named by. An unknown answer is `undefined`, which every caller renders plain.
 */

import { extname } from "node:path";

/** The languages the first-party tokenizer understands. */
export type HighlightLanguage = "js" | "ts" | "json" | "css" | "html" | "shell" | "python" | "java" | "yaml" | "sql";

const EXTENSIONS: Record<string, HighlightLanguage> = {
	js: "js",
	mjs: "js",
	cjs: "js",
	jsx: "js",
	ts: "ts",
	mts: "ts",
	cts: "ts",
	tsx: "ts",
	json: "json",
	jsonc: "json",
	json5: "json",
	css: "css",
	scss: "css",
	sass: "css",
	less: "css",
	html: "html",
	htm: "html",
	xml: "html",
	vue: "html",
	svelte: "html",
	sh: "shell",
	bash: "shell",
	zsh: "shell",
	py: "python",
	pyw: "python",
	pyi: "python",
	java: "java",
	yaml: "yaml",
	yml: "yaml",
	sql: "sql",
};

/** The highlighter language for a filename, or `undefined` for plain text. */
export function detectLanguage(name: string): HighlightLanguage | undefined {
	const base = name.slice(name.lastIndexOf("/") + 1);
	const key = extname(base).replace(/^\./, "").toLowerCase();
	return Object.hasOwn(EXTENSIONS, key) ? EXTENSIONS[key] : undefined;
}

/** Long-form and extra aliases used in fenced code blocks, not filenames. */
const FENCE_ALIASES: Record<string, HighlightLanguage> = {
	javascript: "js",
	node: "js",
	typescript: "ts",
	shell: "shell",
	shellscript: "shell",
	console: "shell",
	python: "python",
	python3: "python",
	yaml: "yaml",
	svg: "html",
	postgres: "sql",
	postgresql: "sql",
	mysql: "sql",
	sqlite: "sql",
};

/**
 * The highlighter language for a fenced code block's info string, or
 * `undefined` when the fence has no language or an unknown one. Accepts both
 * extension-style (`ts`) and long-form (`typescript`) tokens, ignoring the
 * rest of the info string.
 */
export function fenceLanguage(info: string): HighlightLanguage | undefined {
	const token = (info.trim().split(/\s+/)[0] ?? "").replace(/^\./, "").toLowerCase();
	if (token.length === 0) return undefined;
	if (Object.hasOwn(EXTENSIONS, token)) return EXTENSIONS[token];
	return Object.hasOwn(FENCE_ALIASES, token) ? FENCE_ALIASES[token] : undefined;
}
