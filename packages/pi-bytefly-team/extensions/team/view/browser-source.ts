/**
 * The browser program's source files, read from beside this module.
 *
 * The client's JavaScript lives as real `.js` files under `browser/` rather than as `String.raw`
 * template bodies, so its syntax is a file rather than literal text. The loader resolves each path
 * from this module's own location, as the stale-rule and verb readers do for their sibling sources,
 * and removes the file's trailing newline so the served text keeps the old template's exact end.
 */

import { readFileSync } from "node:fs";

/** The text of one file under `./browser/`, without its file terminator. */
export function browserSource(name: string): string {
	const text = readFileSync(new URL(`./browser/${name}`, import.meta.url), "utf8");
	return text.endsWith("\n") ? text.slice(0, -1) : text;
}
