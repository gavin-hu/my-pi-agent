/**
 * The client runtime as a served module: the bodies, in the order a client reads them.
 *
 * `next` precedes `liveStream`, because the shell folds each attempt through the table — a
 * module that ordered them the other way would throw on its first failure. The list is written
 * once so every module page imports the same bodies in the same order.
 */

import { moduleSource } from "../../base/page-source.ts";
import { liveStream, next } from "../stream/client.ts";
import { chipNode, documentOf, drawKeyed, el, framesOf, tabItemNode } from "./client/dom.ts";
import { typing } from "./client/keys.ts";
import { liveBind, paintLive, paintLiveState, paintStatus } from "./client/status.ts";
import { getJson, postJson } from "./client/http.ts";

/**
 * The runtime's bodies, in the order a client reads them.
 *
 * `next` comes before `liveStream`, because the shell folds each attempt through the table.
 * Each entry matches its module body and the string is safe to splice.
 */
const RUNTIME = [
	el,
	documentOf,
	framesOf,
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

/**
 * The runtime as a served module: the same bodies, in the same order, each one exported.
 *
 * A page that imports its kit gets one file it can `import { el, postJson } from`; the list is
 * the single order every page shares.
 */
export const RUNTIME_MODULE_JS = RUNTIME.map(moduleSource).join("\n\n");
