/**
 * The codebase page's browser source files, read from beside this module.
 *
 * The shell, its browse fragments, and the review composition live as real `.js` files under
 * `browser/` rather than as `String.raw` template bodies, so their syntax is a file rather than
 * literal text. The loader resolves each path from this module's own location and removes the
 * file's trailing newline so the served text keeps the old template's exact end.
 */

import { readFileSync } from "node:fs";

/** The text of one file under `./browser/`, without its file terminator. */
export function browserSource(name: string): string {
	const text = readFileSync(new URL(`./browser/${name}`, import.meta.url), "utf8");
	return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/** Replace each token in declaration order, without interpreting `$` in a body. */
export function fillSource(source: string, fills: ReadonlyArray<readonly [string, string]>): string {
	return fills.reduce((text, [token, value]) => text.split(token).join(value), source);
}
