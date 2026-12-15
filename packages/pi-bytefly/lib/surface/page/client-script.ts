/**
 * The client runtime as one bundle receives it: the bodies, in the order a client reads them.
 *
 * `next` precedes `liveStream`, because the shell folds each attempt through the table — a
 * bundle that ordered them the other way would throw on its first failure. The list is written
 * once so four pages cannot order it four ways, and {@link RUNTIME_PROVIDES} is derived from it,
 * so a page that splices the runtime under `bundle()` declares the bodies it actually binds.
 */

import { moduleSource, pageSource } from "../../base/text.ts";
import { liveStream, next } from "../stream/client.ts";
import { chipNode, drawKeyed, el, tabItemNode } from "./client/dom.ts";
import { typing } from "./client/keys.ts";
import { liveBind, paintLive, paintLiveState, paintStatus } from "./client/status.ts";
import { getJson, postJson } from "./client/http.ts";

/**
 * The runtime's bodies, in the order a client reads them.
 *
 * `next` comes before `liveStream`, because the shell folds each attempt through the table.
 * `test/spliced-bodies.test.ts` holds each to its module body and proves the string is safe to
 * splice.
 */
const RUNTIME = [
	el,
	chipNode,
	tabItemNode,
	drawKeyed,
	typing,
	paintStatus,
	paintLive,
	paintLiveState,
	liveBind,
	postJson,
	getJson,
	next,
	liveStream,
];

/** The names the runtime binds in a page's scope, in the order its bodies are spliced. */
export const RUNTIME_PROVIDES: readonly string[] = RUNTIME.map((body) => body.name);

/** The runtime, as a bundle receives it: the bodies, joined in load order. */
export const CLIENT_RUNTIME_JS = RUNTIME.map(pageSource).join("\n\n");

/**
 * The runtime as a served module: the same bodies, in the same order, each one exported.
 *
 * A page that imports its kit gets one file it can `import { el, postJson } from` rather than a
 * closure it must be spliced inside, and because both renderings come from {@link RUNTIME}, a
 * body added to the runtime reaches both without a second list to forget.
 */
export const RUNTIME_MODULE_JS = RUNTIME.map(moduleSource).join("\n\n");
