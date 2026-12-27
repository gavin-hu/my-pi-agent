/**
 * The socket primitives `serveHttp` is built from: bind, write a response out, and
 * close.
 *
 * Internal to the layer: a page starts a server through `serveHttp`, which
 * composes these, so this module is reached from `serve.ts` and its own suite —
 * not from the kit's barrel. Everything here is behavior a caller
 * cannot get right by accident: a bind on an address the caller names (loopback
 * unless it asked for more), an accept-level `error` listener so a transient
 * failure cannot take the host down, a `HEAD` that sends headers and no body, a
 * `filePath` response streamed instead of buffered, a `stream` response opened as
 * an event stream, and a close that is safe to call twice and drops keep-alive
 * connections. What a server does *around* this — which frames an event stream
 * carries, request bodies, session settling — stays with `serve.ts`.
 */

import { createReadStream } from "node:fs";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { ServeResponse } from "@gavin-hu/pi-bytefly/lib/surface/http/response.ts";
import { settle } from "./compress.ts";
import { revalidate } from "./conditional.ts";

/**
 * Bind `server` to `host:port` and resolve the port it actually bound (`0` asks
 * the OS to pick one). Rejects when the bind fails, so a caller that wants a
 * fallback can retry with another port.
 *
 * `host` is the address the caller is about to print, and every caller in this package
 * names loopback: a page opens one address on this machine, so the URL a reader sees is
 * the whole surface.
 */
export async function bindHost(server: Server, host: string, port: number): Promise<number> {
	await new Promise<void>((resolve, reject) => {
		const onError = (error: Error) => reject(error);
		server.once("error", onError);
		server.listen(port, host, () => {
			server.off("error", onError);
			resolve();
		});
	});
	// An accept-level failure (EMFILE and friends) is emitted on the server, and an
	// `error` event with no listener would take the host down mid-session. The
	// affected request fails on its own and is answered as an error by the caller.
	server.on("error", () => {});
	const address = server.address();
	return typeof address === "object" && address ? address.port : port;
}

/**
 * Bind `server` to `127.0.0.1:port` and resolve the port it actually bound
 * (`0` asks the OS to pick one). Rejects when the bind fails, so a caller that
 * wants a fallback can retry with another port.
 */
export async function bindLoopback(server: Server, port: number): Promise<number> {
	return bindHost(server, "127.0.0.1", port);
}

/**
 * Write one routed response: headers first, then no body for `HEAD`, the file
 * for a `filePath` response, or the buffered body.
 *
 * The body is gzipped here when the client asked and the type is worth it
 * ({@link settle}), which is the one place every mount passes through: a page,
 * a client bundle and a JSON reply reach a socket as the same kind of buffered
 * body, so compressing in the routers would be three copies of one policy. A
 * matching `If-None-Match` answers `304` before the body (or compressed bytes)
 * is sent. The headers are settled before the `HEAD` branch returns, so a `HEAD`
 * answers the headers of the body it would have sent without the body being built.
 *
 * A `stream` response is deliberately not handled here: keeping a connection
 * open is the owning server's lifecycle, so it must check `stream` before
 * calling this and open the stream itself through {@link openEventStream}.
 *
 * `afterFlush` runs once a buffered body is on the wire, which is the point a
 * server may resolve a session without the client seeing a dropped connection.
 * A streamed file has no such single point, so `respond` never calls it for one.
 */
export function respond(
	request: IncomingMessage,
	response: ServerResponse,
	result: ServeResponse,
	afterFlush?: () => void,
): void {
	const settled = settle(result, request.headers["accept-encoding"], request.method);
	const final = revalidate(settled, request.headers["if-none-match"], request.method);
	response.writeHead(final.status, final.headers);
	if (final.status === 304 || (request.method ?? "GET").toUpperCase() === "HEAD") {
		response.end(afterFlush);
		return;
	}
	if (final.filePath) {
		if (final.fileBytes === 0) {
			response.end(afterFlush);
			return;
		}
		// A file that grew after the route stat'd it must not stream past the size it promised.
		const stream = createReadStream(
			final.filePath,
			final.fileBytes === undefined ? undefined : { end: final.fileBytes - 1 },
		);
		stream.on("error", () => response.destroy());
		stream.pipe(response);
		return;
	}
	response.end(final.body ?? "", afterFlush);
}

/**
 * Write the head of a Server-Sent Events response and start its stream: the
 * status and headers, then a `retry:` hint for the browser's own reconnect.
 *
 * The connection itself stays the calling server's lifecycle — `respond` must
 * not be called after this, and the caller owns ending the response. The hint is
 * the caller's, not a default, because it belongs to the reconnect policy that
 * counted the attempts ({@link createSinks}), and the frames after it — the
 * keepalive included — are the sink's.
 */
export function openEventStream(
	response: ServerResponse,
	result: Pick<ServeResponse, "status" | "headers">,
	retryMs: number,
): void {
	response.writeHead(result.status, result.headers);
	response.write(`retry: ${retryMs}\n\n`);
}

/**
 * An idempotent `close()` for `server`.
 *
 * The second call resolves at once, so a shutdown path and a stop path can both
 * await it. `closeAllConnections` is not on the `Server` type of every supported
 * Node version, so it is probed: without it a keep-alive connection could hold
 * the close open.
 */
export function createCloser(server: Server): () => Promise<void> {
	let closed = false;
	return () =>
		new Promise<void>((resolve) => {
			if (closed) {
				resolve();
				return;
			}
			closed = true;
			server.close(() => resolve());
			(server as { closeAllConnections?: () => void }).closeAllConnections?.();
		});
}
