/**
 * Cross-extension ordering for the above-editor "rail" widgets.
 *
 * Pi renders above-editor extension widgets in insertion order and re-inserts a
 * widget every time it is set (`InteractiveMode.setExtensionWidget`), so the
 * widget updated most recently sinks to the bottom. There is no order option.
 *
 * The rails are meant to read as one family, top to bottom: `goal` (the *what*),
 * then `todo` (the *how*), then `where` (the *where*). To keep that order stable, each
 * rail re-asserts itself whenever a rail above it changes: re-insertion always appends,
 * so re-asserting pins the rail to the bottom of the stack. A rail that re-asserts must
 * announce in turn if another rail sits below it, or only the rails it can see would
 * follow. The chain is therefore:
 *
 *   goal  → announces only (top rail)
 *   todo  → re-asserts on goal, announces (a rail sits below it)
 *   where → re-asserts on goal and todo (bottom rail, so it announces nothing)
 *
 * A rail only ever subscribes to rails strictly above it, so the chain can
 * never ping-pong back up. Subscribing to *all* uppers (not just the immediate
 * one) keeps the order correct when a middle extension is not loaded.
 *
 * Extensions load with isolated module caches, so this module is value-only:
 * constants and pure helpers that operate on the caller's `pi.events` bus.
 * Never keep shared state here.
 *
 * The same bus carries dock-screen suppression. Pi mounts a `ctx.ui.custom`
 * screen in the dock's editor slot, which shares the terminal with the rails,
 * so a screen that wants the rails out of the way emits open/close and each
 * rail hides until the last screen closes. See `withRailsSuppressed`.
 *
 * The third thing on it is the border status: one line a verb with a long run
 * publishes for the right end of the composer's top border, and clears when it
 * is done (#1769). It is not a notice — `notice` is already the transcript's and
 * the card's — and not a line, which is a command's answer.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { accepted, type Channel, decodeVoid, defineChannel, isRecord, refused } from "./channel.ts";

/** Rails in render order, top to bottom. */
const RAIL_ORDER = ["goal", "todo", "where"] as const;

/** Identifier for one above-editor rail. */
type RailId = (typeof RAIL_ORDER)[number];

/** EventBus channel: the rail at `id` just re-set its widget. */
function channel(id: RailId): string {
	return `my-pi-agent/rails-changed/${id}`;
}

const RAIL_CHANNELS: Readonly<Record<RailId, Channel<void>>> = {
	goal: defineChannel<void>(channel("goal"), decodeVoid),
	todo: defineChannel<void>(channel("todo"), decodeVoid),
	where: defineChannel<void>(channel("where"), decodeVoid),
};

/** Announce that the rail at `id` changed. Call after `ctx.ui.setWidget(...)`. */
export function announceRailChanged(pi: Pick<ExtensionAPI, "events">, id: RailId): void {
	RAIL_CHANNELS[id].emit(pi, undefined);
}

/** Run `handler` whenever any rail above `id` announces; returns an unsubscribe. */
export function onUpperRailChanged(pi: Pick<ExtensionAPI, "events">, id: RailId, handler: () => void): () => void {
	const upper = RAIL_ORDER.slice(0, RAIL_ORDER.indexOf(id));
	const unsubs = upper.map((rail) => RAIL_CHANNELS[rail].on(pi, () => handler()));
	return () => {
		for (const unsub of unsubs) unsub();
	};
}

/** EventBus channel: a dock screen opened (true) or closed (false). */
const SCREEN_CHANNEL = "my-pi-agent/rails-screen";

const SCREEN = defineChannel<boolean>(SCREEN_CHANNEL, (data) =>
	typeof data === "boolean" ? accepted(data) : refused(),
);

/** Tell the rails whether a dock screen is open. */
function setRailsSuppressed(pi: Pick<ExtensionAPI, "events">, suppressed: boolean): void {
	SCREEN.emit(pi, suppressed);
}

/** Run an async dock screen with every rail hidden; always restores afterwards. */
export async function withRailsSuppressed<T>(pi: Pick<ExtensionAPI, "events">, fn: () => Promise<T>): Promise<T> {
	setRailsSuppressed(pi, true);
	try {
		return await fn();
	} finally {
		setRailsSuppressed(pi, false);
	}
}

/**
 * Subscribe to suppression. The depth counter lives in this closure (never
 * module state), so nested open/close pairs keep `suppressed` true until the
 * last screen closes.
 */
export function onRailsSuppressed(
	pi: Pick<ExtensionAPI, "events">,
	onChange: (suppressed: boolean) => void,
): () => void {
	let depth = 0;
	return SCREEN.on(pi, (data) => {
		depth = Math.max(0, depth + (data ? 1 : -1));
		onChange(depth > 0);
	});
}

/**
 * One line for the right end of the composer's top border, in the two widths it may be drawn at.
 *
 * Two spellings, not four: the drawer knows the row's width and the publisher does not, so the
 * publisher states the sentence whole and the short form it falls back to, and the widest that fits
 * wins. Both are composed where the fact is known, so the drawer never edits a sentence.
 */
export interface BorderStatus {
	/** The whole sentence: `▸ landing #1768 · merge 9s`. */
	text: string;
	/** The same fact when the row is short: `▸ merge 9s`. */
	brief: string;
}

/** EventBus channel: the border status a long-running verb is in, or `undefined` for none. */
const BORDER_CHANNEL = "my-pi-agent/border-status";

const BORDER = defineChannel<BorderStatus | undefined>(BORDER_CHANNEL, (data) => {
	if (data === undefined) return accepted(undefined);
	if (!isRecord(data) || typeof data.text !== "string" || typeof data.brief !== "string") return refused();
	return accepted({ text: data.text, brief: data.brief });
});

/**
 * Publish, or clear, the border status. `undefined` is the clear, and a clear nobody asked for
 * costs nothing: an editor with no status draws the row it was given.
 */
export function setBorderStatus(pi: Pick<ExtensionAPI, "events">, status: BorderStatus | undefined): void {
	BORDER.emit(pi, status);
}

/** Run `onChange` on every published border status, cleared ones included; returns the unsubscribe. */
export function onBorderStatus(
	pi: Pick<ExtensionAPI, "events">,
	onChange: (status: BorderStatus | undefined) => void,
): () => void {
	return BORDER.on(pi, onChange);
}
