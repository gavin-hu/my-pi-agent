/**
 * The prefix a page was served under, as the kit module every page imports.
 */

import { moduleSource } from "../../../base/page-source.ts";

/**
 * The prefix this page was served under, as the server wrote it on `<html data-base>`.
 *
 * A session serves several pages on one origin, so a bundle cannot assume it owns the
 * root: `""` at the origin's root, the prefix a mount serves it under otherwise. The
 * attribute is read every
 * time rather than cached at load, because a fragment runs in whatever order the bundle
 * lists it and none of them may depend on another having run first.
 */
export function pageBase(): string {
	// Cast for the same reason as `el`: this project compiles without a DOM lib, and the
	// page guarantees a document with a root element.
	const root = (
		globalThis as unknown as { document: { documentElement: { getAttribute(name: string): string | null } } }
	).document.documentElement;
	return root.getAttribute("data-base") ?? "";
}

/**
 * {@link pageBase} as a served module exports it.
 */
export const BASE_MODULE_JS = moduleSource(pageBase);
