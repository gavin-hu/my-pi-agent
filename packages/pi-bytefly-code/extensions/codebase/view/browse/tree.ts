/**
 * The browse page's sidebar: the fold control, the lazy tree, and the tree's keyboard model.
 *
 * Its browser body lives in `../browser/browse-tree.js`; this module fills the one fact that
 * crosses the boundary — the page's narrow width — so the source file stays plain JavaScript.
 */

import { CODEBASE_NARROW_PX } from "../../shell/views.ts";
import { browserSource, fillSource } from "../browser-source.ts";

export const TREE_CLIENT_JS = fillSource(browserSource("browse-tree.js"), [
	["__NARROW_PX__", String(CODEBASE_NARROW_PX)],
]);
