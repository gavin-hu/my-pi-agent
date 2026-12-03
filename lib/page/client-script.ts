/**
 * The client runtime as one bundle receives it: the bodies, in the order a client reads them.
 *
 * `advance` precedes `liveStream`, because the shell folds each attempt through the table — a
 * bundle that ordered them the other way would throw on its first failure. This assembler is the
 * one `bundle()` replaces when a fragment declares what it provides; until then it is the list,
 * written once so four pages cannot order it four ways.
 */

import { pageSource } from "../core/text.ts";
import { advance, liveStream } from "../stream/client.ts";
import { chipNode, el } from "./client/dom.ts";
import { typing } from "./client/keys.ts";
import { paintLive, paintLiveState, paintStatus } from "./client/status.ts";
import { postJson } from "./client/http.ts";

/**
 * The runtime, as a bundle receives it: the bodies, in the order a client reads them.
 * `advance` comes before `liveStream`, because the shell folds each attempt through the table.
 *
 * `test` holds each to its module body and proves the string is safe to splice.
 */
export const CLIENT_RUNTIME_JS = [
	el,
	chipNode,
	typing,
	paintStatus,
	paintLive,
	paintLiveState,
	postJson,
	advance,
	liveStream,
]
	.map(pageSource)
	.join("\n\n");
