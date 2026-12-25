/**
 * Conditional GET support for cacheable assets: the weak validator the routers put in `ETag` is
 * what a browser sends back in `If-None-Match`, and a match is answered as `304` instead of
 * re-sending the body.
 *
 * Weak comparison is what HTTP asks of `If-None-Match`: the `W/` prefix is ignored on both sides,
 * comma-separated lists are accepted, and `*` matches any current representation. The decision is
 * a pure function of the response and the request header, so it is testable without a socket.
 */

import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/response.ts";

type HeaderValue = string | string[] | undefined;

/** One entity tag without its weak prefix, trimmed; a malformed empty tag never matches. */
function opaque(tag: string): string {
	const trimmed = tag.trim();
	if (trimmed === "") return "";
	return trimmed.startsWith("W/") ? trimmed.slice(2) : trimmed;
}

/** Whether an `If-None-Match` header names the response's ETag under weak comparison. */
export function matchesIfNoneMatch(header: HeaderValue, etag: string): boolean {
	if (header === undefined || etag === "") return false;
	const raw = Array.isArray(header) ? header.join(",") : header;
	if (raw.trim() === "*") return true;
	const expected = opaque(etag);
	return raw.split(",").some((candidate) => {
		const given = opaque(candidate);
		return given !== "" && given === expected;
	});
}

/**
 * Turn a matching `GET`/`HEAD` 200 asset response into a `304`, or return the response unchanged.
 *
 * The cache headers and the validator stay so the browser refreshes its stored entry; the body and
 * the representation-only headers leave, because a `304` carries neither.
 */
export function revalidate(result: ServeResponse, ifNoneMatch: HeaderValue, method: string | undefined): ServeResponse {
	const upper = (method ?? "GET").toUpperCase();
	if (upper !== "GET" && upper !== "HEAD") return result;
	if (result.status !== 200) return result;
	const etag = result.headers["ETag"];
	if (etag === undefined || !matchesIfNoneMatch(ifNoneMatch, etag)) return result;
	const headers = { ...result.headers };
	delete headers["Content-Encoding"];
	delete headers["Content-Length"];
	return { status: 304, headers };
}
