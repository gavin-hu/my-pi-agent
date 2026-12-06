/**
 * The one JSON POST a page makes: the body read on both branches, so a refusal can say why.
 */

/** One answer from the server: whether it accepted, its status, and its parsed body. */
interface PostResult {
	ok: boolean;
	status: number;
	body: unknown;
}

/**
 * POST JSON and read the reply's body, whatever the status.
 *
 * A page that only honoured the happy path would report `server returned 409` where the
 * server had said *why*, so the body is parsed on both branches and the caller decides.
 */
export function postJson(url: string, payload: unknown): Promise<PostResult> {
	return fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	}).then((response: { ok: boolean; status: number; json(): Promise<unknown> }) =>
		response.json().then(
			(body: unknown): PostResult => ({ ok: response.ok, status: response.status, body }),
			(): PostResult => ({ ok: response.ok, status: response.status, body: null }),
		),
	);
}

/**
 * GET JSON and read the reply's body, or `null` when there is nothing to read.
 *
 * `postJson` is not this: a read carries no body. What a read *is* used for is a comparison — has
 * this moved? — and every way that question can fail means the same thing: a refused status, an
 * unreachable server, and an unparsable body are all "cannot tell". So none of them rejects;
 * each resolves `null`, and the caller checks the one shape it expects.
 */
export function getJson(url: string): Promise<unknown> {
	return fetch(url, { headers: { Accept: "application/json" } }).then(
		(response: { ok: boolean; json(): Promise<unknown> }) => (response.ok ? response.json().catch(() => null) : null),
		() => null,
	);
}
