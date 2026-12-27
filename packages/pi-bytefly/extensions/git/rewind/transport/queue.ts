/**
 * The serialized git operation queue.
 *
 * Every snapshot and restore stages through the same per-process temporary index file (see
 * `temp-index.ts`), so operations that touch it run through one queue and cannot interleave.
 * Read-only listings never use the temporary index and need not queue; per-call environment
 * overrides are scoped to the spawn by `lib/host/git/runner.ts` and cannot leak across callers.
 */

export interface OperationQueue {
	/** Run `fn` after every previously enqueued operation, in order. */
	enqueue<T>(fn: () => Promise<T>): Promise<T>;
}

export function createOperationQueue(): OperationQueue {
	let tail: Promise<unknown> = Promise.resolve();
	return {
		enqueue<T>(fn: () => Promise<T>): Promise<T> {
			const next = tail.then(fn, fn);
			tail = next.then(
				() => undefined,
				() => undefined,
			);
			return next;
		},
	};
}
