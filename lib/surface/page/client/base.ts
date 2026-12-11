/**
 * The prefix a page was served under, and its bundle's outermost splice.
 *
 * A session serves several pages on one origin, so a bundle cannot assume it owns the root: `""`
 * at the origin's root, the prefix a mount serves it under otherwise. The attribute is read every
 * time rather than
 * cached, because a fragment runs in whatever order the bundle lists it and none may depend on
 * another having run first. A page's bundle is a stack of fragments, and a fragment's helper is
 * visible only to the ones nested inside it — so this splice goes where every fragment reaches.
 */

import { moduleSource, pageSource } from "../../../base/text.ts";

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
 * {@link pageBase} on its own, for a bundle to splice at its **outermost** scope.
 *
 * A page's bundle is a stack of fragments, and a fragment's helper is only visible to the
 * ones nested inside it — so this one goes where every fragment can reach it, which is not
 * where the rest of the runtime goes.
 */
export const CLIENT_BASE_JS = pageSource(pageBase);

/**
 * {@link pageBase} as a served module exports it, for a page that imports its kit.
 *
 * The same body and the same reason it lives here: a page that imports the kit needs a module
 * path to import it from, and this is the text that path answers with.
 */
export const BASE_MODULE_JS = moduleSource(pageBase);
