/**
 * The shared browser kit, as served modules: one table of module sources and the per-mount route
 * map every page router builds from it.
 *
 * A module page imports relative `./kit/*.js` paths, so the mount prefix never enters the import
 * block. The router owns the prefix table and answers these paths before any token guard — a
 * browser import carries no credential — and a page adds its own page-only modules beside these.
 */

import { BASE_MODULE_JS } from "./client/base.ts";
import { RUNTIME_MODULE_JS } from "./client-script.ts";
import { MARKDOWN_SHAPE_MODULE_JS } from "../web/markdown.ts";
import { INLINE_MODULE_JS } from "../../base/markdown/inline.ts";
import { NOTE_COMPOSER_MODULE_JS } from "./note/composer.ts";
import { NOTE_DRAFT_MODULE_JS } from "./note/draft.ts";
import { NOTE_KEYS_MODULE_JS } from "./note/keys.ts";

/** The kit modules every module page may import, keyed by the relative file name it writes. */
export const PAGE_KIT_MODULES: Readonly<Record<string, string>> = {
	"base.js": BASE_MODULE_JS,
	"runtime.js": RUNTIME_MODULE_JS,
	"inline.js": INLINE_MODULE_JS,
	"shape.js": MARKDOWN_SHAPE_MODULE_JS,
	"note/draft.js": NOTE_DRAFT_MODULE_JS,
	"note/composer.js": NOTE_COMPOSER_MODULE_JS,
	"note/keys.js": NOTE_KEYS_MODULE_JS,
};

/**
 * Turn a module table into the absolute path map one router answers.
 *
 * `prefix` is the kit path the page's own entry is served under, without its file name: the plan
 * mount's kit directory, or the path left after the codebase or team mount prefix is stripped.
 */
export function kitRoutes(
	prefix: string,
	modules: Readonly<Record<string, string>> = PAGE_KIT_MODULES,
): Readonly<Record<string, string>> {
	const head = prefix.endsWith("/") ? prefix : `${prefix}/`;
	const routes: Record<string, string> = {};
	for (const [name, source] of Object.entries(modules)) routes[`${head}${name}`] = source;
	return routes;
}

/** The module source a router answers for `pathname`, or nothing. */
export function kitModuleSource(routes: Readonly<Record<string, string>>, pathname: string): string | undefined {
	return Object.hasOwn(routes, pathname) ? routes[pathname] : undefined;
}
