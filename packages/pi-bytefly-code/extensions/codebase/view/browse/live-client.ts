/**
 * The live status block of the browse client script.
 *
 * Its browser body lives in `../browser/browse-live.js`; everything it paints is text it was
 * handed — a branch name, a path, a count — so a repository cannot inject markup into the page
 * through a status frame. It does nothing unless the server rendered the connection chip, which
 * is what makes `live: false` and JS-off leave the page exactly as it was.
 */

import { browserSource } from "../browser-source.ts";

export const LIVE_CLIENT_JS = browserSource("browse-live.js");
