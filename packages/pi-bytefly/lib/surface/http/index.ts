/**
 * The served-page kit: the loopback HTTP layer `file-browse`, `plan`, and `board`
 * answer on — the response shape, the header policy, the request-envelope
 * helpers and the guards built on them.
 *
 * The request surface is available from this barrel so the layer reads as one kit; a
 * router that needs one request module may also import that leaf directly, but no
 * mount name is ever reached through here. This barrel is deliberately *not* on a registration path: it is only
 * what a page that is actually served needs, so an extension reaches it from the
 * handler that mounts one, never from its factory. The mount contract — the request
 * and reply a mount carries, the idle policy, and `requestMount` — lives in
 * [`./mount.ts`](./mount.ts) and is imported from that leaf directly, because asking
 * for a prefix is what a command does before any page exists and is what `serve`
 * binds; re-exporting it here would pull the mount/stream graph into every
 * response-only import. The explicit names below are the ones served pages use, so a
 * new leaf does not join the barrel by accident.
 *
 * Value-only, like the rest of `lib/`: nothing module-level a caller can mutate.
 */

export { envelopeRefusal, postOnly, requireJsonBody } from "./guard.ts";
export { eventHeaders, jsonHeaders, pageHeaders } from "./headers.ts";
export {
	cssResponse,
	htmlResponse,
	jsonError,
	jsonResponse,
	scriptResponse,
	type ServeResponse,
} from "./response.ts";
export { LOOPBACK_HOSTS, parseRequestUrl } from "./router.ts";
export { mintToken, tokenMatches } from "./token.ts";
