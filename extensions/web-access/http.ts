/**
 * Native-fetch HTTP transport used by the web-access extension.
 *
 * No `curl`, no dependencies: one `fetch` call per request (with optional
 * manual redirect handling), the caller's signal, optional request body, and a
 * size cap enforced while the body is read. The transport owns no time: the
 * deadline is the calling budget's (`lib/kernel/core/budget.ts`), which passes its
 * composed signal in and settles the call even when `fetch` or a body ignores
 * it. `HttpRunner` is the seam tests use to avoid the network.
 */

import { bomCharset, charsetOf, decodeBytes } from "./charset.ts";

/** A request to send. */
interface HttpRequest {
	url: string;
	method?: "GET" | "POST";
	headers?: Record<string, string>;
	/** Raw request body (for example a JSON-RPC payload). */
	body?: string;
	/** Maximum response size in bytes, enforced while the body is read. */
	maxBytes?: number;
	/** Redirect handling: `"follow"` (default) or `"manual"` to inspect each hop. */
	redirect?: "follow" | "manual";
}

export interface HttpResponse {
	status: number;
	body: string;
	contentType: string;
	finalUrl: string;
	sizeBytes: number;
	/** Raw response bytes, for binary content such as PDFs. */
	bytes?: Uint8Array;
	/** The `Location` header, populated when `redirect: "manual"`. */
	location?: string;
}

export type HttpRunner = (request: HttpRequest, signal?: AbortSignal) => Promise<HttpResponse>;

export class HttpAbortError extends Error {
	constructor() {
		super("Request aborted.");
		this.name = "HttpAbortError";
	}
}

export class HttpTooLargeError extends Error {
	constructor(maxBytes: number) {
		super(`Response exceeded the ${maxBytes}-byte limit.`);
		this.name = "HttpTooLargeError";
	}
}

export class HttpUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "HttpUnavailableError";
	}
}

/**
 * Concatenate chunks into one buffer. `total` is the caller's running byte count,
 * so the allocation happens once rather than growing an array per chunk.
 */
function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return merged;
}

/**
 * Read a response body to completion, stopping as soon as it exceeds `maxBytes`
 * or the call's signal aborts. `response.arrayBuffer()` would buffer a whole
 * chunked or compressed response first, which is the case the cap exists to
 * prevent, and it cannot be interrupted, so the streamed path checks the signal
 * per chunk: a body that keeps arriving is not read to the end after an abort.
 */
async function readCappedBody(response: Response, maxBytes?: number, signal?: AbortSignal): Promise<Uint8Array> {
	if (!response.body) {
		const bytes = new Uint8Array(await response.arrayBuffer());
		if (maxBytes !== undefined && bytes.byteLength > maxBytes) throw new HttpTooLargeError(maxBytes);
		if (signal?.aborted) throw new HttpAbortError();
		return bytes;
	}

	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (maxBytes !== undefined && total > maxBytes) {
			await reader.cancel().catch(() => undefined);
			throw new HttpTooLargeError(maxBytes);
		}
		if (signal?.aborted) {
			await reader.cancel().catch(() => undefined);
			throw new HttpAbortError();
		}
		chunks.push(value);
	}
	return concatChunks(chunks, total);
}

/**
 * Create a runner backed by `fetch`.
 *
 * `fetchImpl` is injectable so tests never touch the network.
 */
export function createFetchRunner(fetchImpl: typeof fetch = globalThis.fetch): HttpRunner {
	return async (request, signal) => {
		if (typeof fetchImpl !== "function") {
			throw new HttpUnavailableError("No fetch implementation is available in this runtime.");
		}
		if (signal?.aborted) throw new HttpAbortError();

		try {
			const response = await fetchImpl(request.url, {
				method: request.method ?? "GET",
				headers: request.headers,
				body: request.body,
				signal,
				redirect: request.redirect ?? "follow",
			});

			const contentType = response.headers.get("content-type") ?? "";
			const finalUrl = response.url || request.url;
			const declared = Number(response.headers.get("content-length"));
			if (request.maxBytes !== undefined && Number.isFinite(declared) && declared > request.maxBytes) {
				throw new HttpTooLargeError(request.maxBytes);
			}

			const bytes = await readCappedBody(response, request.maxBytes, signal);
			const body = decodeBytes(bytes, bomCharset(bytes) ?? charsetOf(contentType));
			const location = response.headers.get("location") ?? undefined;

			return {
				status: response.status,
				body,
				contentType,
				finalUrl,
				sizeBytes: bytes.byteLength,
				bytes,
				location,
			};
		} catch (error) {
			// The cap is the honest answer when both fired: the body was read past it.
			if (error instanceof HttpTooLargeError) throw error;
			if (signal?.aborted) throw new HttpAbortError();
			const message = error instanceof Error ? error.message : String(error);
			throw new HttpUnavailableError(`Request failed: ${message}`);
		}
	};
}
