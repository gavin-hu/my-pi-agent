/**
 * The children this session started.
 *
 * One pool per factory: `plan` is admission (the `MAX_LIVE_CHILDREN` bound, reserved by
 * the call that plans the children and released in its `finally`) and `open` hands each
 * call one controller, so the session has something to abort when it ends. A foreground
 * child leads its own process group, and nothing else would stop it outliving the session.
 *
 * Two lifetimes meet here — a call's (`open`, `close`) and the session's (`abortAll`) — so
 * the arithmetic and the set are readable apart from the tool that drives them.
 */

import { MAX_LIVE_CHILDREN } from "./schema.ts";

export interface LiveChild {
	/** What the run watches: the call's own signal, mirroring the host's. */
	signal: AbortSignal;
	/** Drop the mirrored listener and the controller: the call settled. */
	close(): void;
}

export interface LiveChildren {
	/** Reserve what a call plans, or return the refusal when that would exceed the bound. */
	plan(count: number): string | undefined;
	/** Release what `plan` reserved. */
	settle(count: number): void;
	/** One controller for a call, mirroring `caller` so either abort reaches the child. */
	open(caller?: AbortSignal): LiveChild;
	/** Abort every open child: the session is ending, so nothing may keep running. */
	abortAll(): void;
}

export function createLiveChildren(limit = MAX_LIVE_CHILDREN): LiveChildren {
	let inFlight = 0;
	const controllers = new Set<AbortController>();

	return {
		plan(count) {
			if (inFlight + count > limit) {
				return `Too many delegated children: ${inFlight} in flight, this call plans ${count}, the session runs at most ${limit}. Wait for one to finish.`;
			}
			inFlight += count;
			return undefined;
		},

		settle(count) {
			inFlight -= count;
		},

		open(caller) {
			const controller = new AbortController();
			controllers.add(controller);
			const mirror = () => controller.abort();
			// `AbortSignal.any` would drop the listener with the caller's signal and leave no
			// way to take it back, so the edge is one listener this call removes itself.
			if (caller?.aborted) controller.abort();
			else caller?.addEventListener("abort", mirror, { once: true });
			return {
				signal: controller.signal,
				close() {
					caller?.removeEventListener("abort", mirror);
					controllers.delete(controller);
				},
			};
		},

		abortAll() {
			for (const controller of controllers) controller.abort();
		},
	};
}
