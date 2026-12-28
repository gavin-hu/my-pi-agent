/**
 * One TTL memo for the codebase readers: share an in-flight read, reuse its result for `ttlMs`,
 * and stamp the window when the read starts so a failure the caller maps to a value is cached for
 * the same window instead of retrying on every page render.
 */

/** How long a memoized read is reused, and the clock it is measured on. */
export interface TtlMemoOptions {
	/** How long a resolved value is reused, in ms. */
	ttlMs: number;
	/** Wall-clock seam; defaults to the real clock. */
	now?: () => number;
}

/** Memoize `read` for `ttlMs`, sharing an in-flight call. */
export function createTtlMemo<T>(read: () => Promise<T>, options: TtlMemoOptions): () => Promise<T> {
	const now = options.now ?? (() => Date.now());
	let cached: T | undefined;
	let hasValue = false;
	let startedAt = 0;
	let pending: Promise<T> | undefined;
	return () => {
		if (pending !== undefined) return pending;
		const time = now();
		if (hasValue && time - startedAt < options.ttlMs) return Promise.resolve(cached as T);
		startedAt = time;
		pending = read()
			.then((next) => {
				cached = next;
				hasValue = true;
				return next;
			})
			.finally(() => {
				pending = undefined;
			});
		return pending;
	};
}
