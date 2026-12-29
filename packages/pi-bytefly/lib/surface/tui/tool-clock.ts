/**
 * The running-call clock and progress handshake every tool renderer shares.
 *
 * Pi repaints a running call only when its renderer asks, so the kit keeps a call's
 * start time in the caller's render state and arms one unref'd interval while the
 * call runs. Value-only: the state lives on Pi's render context, never at module
 * scope — Pi loads each extension with an isolated module cache, so module state
 * would be one copy per extension.
 */

import type { AgentToolUpdateCallback, Theme } from "@earendil-works/pi-coding-agent";
import { formatDuration } from "../../base/text.ts";
import { SEPARATORS } from "./glyphs.ts";
import { paint } from "./tokens.ts";

/** The render context fields the elapsed timer needs. */
export interface ToolRenderClock {
	/** Pi's per-call render state, opaque here: this module only ever casts it. */
	state: unknown;
	invalidate(): void;
}

interface ElapsedState {
	/** The first render of this call, in ms. */
	startedAt?: number;
	/** The 1s repaint loop, present only while the call is running. */
	elapsedTimer?: ReturnType<typeof setInterval>;
	/** The repaint callback kept on the row state, so the interval holds only a weak ref. */
	elapsedInvalidate?: () => void;
}

/** Optional timer seam: tests substitute fake intervals and a weak ref, production omits it. */
interface ClockTimers {
	setInterval?: (handler: () => void, timeout: number) => ReturnType<typeof setInterval>;
	clearInterval?: (handle: ReturnType<typeof setInterval>) => void;
	weakRef?: (target: object) => { deref(): object | undefined };
}

/**
 * Keep a running call repainting once a second, and stop when it finishes.
 *
 * Returns the call's start time so a renderer can print `now - startedAt`.
 * The interval is `unref`'d so it never holds the process open, and it reaches the
 * row state only through a `WeakRef` so an abandoned running row can be collected
 * and its interval clears itself on the next tick. A final render with
 * `running: false` clears it immediately. Tests pass an explicit `now` and seam.
 */
export function syncElapsedTimer(
	running: boolean,
	context: ToolRenderClock | undefined,
	now = Date.now(),
	timers: ClockTimers = {},
): number | undefined {
	const target = context?.state;
	if (typeof target !== "object" || target === null) return undefined;
	const state = target as ElapsedState;
	if (running && state.startedAt === undefined) state.startedAt = now;
	const clearTimer = timers.clearInterval ?? clearInterval;
	if (running) {
		state.elapsedInvalidate = () => context?.invalidate();
		if (state.elapsedTimer === undefined) {
			const schedule = timers.setInterval ?? setInterval;
			const makeWeakRef = timers.weakRef ?? ((value: object) => new WeakRef(value));
			const ref = makeWeakRef(target);
			const timer = schedule(() => {
				const live = ref.deref() as ElapsedState | undefined;
				if (live === undefined || live.elapsedInvalidate === undefined) {
					clearTimer(timer);
					return;
				}
				live.elapsedInvalidate();
			}, 1000) as ReturnType<typeof setInterval>;
			(timer as { unref?: () => void }).unref?.();
			state.elapsedTimer = timer;
		}
	} else {
		if (state.elapsedTimer !== undefined) {
			clearTimer(state.elapsedTimer);
			state.elapsedTimer = undefined;
		}
		state.elapsedInvalidate = undefined;
	}
	return state.startedAt;
}

/**
 * A faint ` · 1.2s` completion suffix, or `""`.
 *
 * A duration is only worth a column when the wait was perceptible, so the
 * default floor is one second; an unknown duration prints nothing.
 */
export function elapsedSuffix(theme: Theme, durationMs: number | undefined, minMs = 1000): string {
	if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < minMs) return "";
	return paint(theme, "faint", `${SEPARATORS.item}${formatDuration(durationMs)}`);
}

/**
 * Hand Pi a partial result so its result renderer runs while the tool works.
 *
 * Pi only calls `renderResult` once a result exists; without an update, a
 * long-running tool shows nothing to repaint. The empty content is never shown
 * (the renderer's `isPartial` branch draws its own running line) and the host
 * replaces it with the final result.
 */
export function startToolProgress(onUpdate: AgentToolUpdateCallback | undefined): void {
	onUpdate?.({ content: [], details: undefined });
}
