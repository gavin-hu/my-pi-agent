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
}

/**
 * Keep a running call repainting once a second, and stop when it finishes.
 *
 * Returns the call's start time so a renderer can print `now - startedAt`.
 * The interval is `unref`'d so it never holds the process open; a final render
 * with `running: false` clears it. Tests pass an explicit `now` for determinism.
 */
export function syncElapsedTimer(
	running: boolean,
	context: ToolRenderClock | undefined,
	now = Date.now(),
): number | undefined {
	if (!context?.state) return undefined;
	const state = context.state as ElapsedState;
	if (running && state.startedAt === undefined) state.startedAt = now;
	if (running && !state.elapsedTimer) {
		state.elapsedTimer = setInterval(() => context.invalidate(), 1000);
		(state.elapsedTimer as { unref?: () => void }).unref?.();
	} else if (!running && state.elapsedTimer) {
		clearInterval(state.elapsedTimer);
		state.elapsedTimer = undefined;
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
