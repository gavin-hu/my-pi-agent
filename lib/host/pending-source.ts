/**
 * The source half of the pending drain: one extension's answer, and the two facts
 * that carry it.
 *
 * A source knows when it has something to say and nothing about the turn, so it
 * does three things here and no more. It answers `PENDING_COLLECT_CHANNEL` with the
 * burst it still owes, built from its own runtime, synchronously. It marks what
 * `PENDING_SETTLE_CHANNEL` echoes back — which is the one thing that stops it
 * reporting the same outcome twice, and the reason nothing is marked before a send
 * has happened. And when its runtime fires, it nudges: one empty emit that asks the
 * drain to raise a turn, and nothing that claims one landed.
 *
 * The load→arm ordering is the part that has to hold: a runtime that resolves a
 * repository or opens a store reports nothing until it has loaded, so the answer
 * arrives a turn later rather than from a half-built table — and a source that
 * never answered was never settled, so the outcome is still owed, not lost.
 *
 * The listeners are the long-lived resource: armed on every session start, released
 * on shutdown, because a reload replaces the runtime they close over. Value-only in
 * `lib/`; the two facts are this closure's.
 */

import type {
	ExtensionAPI,
	ExtensionContext,
	SessionShutdownEvent,
	SessionStartEvent,
} from "@earendil-works/pi-coding-agent";
import {
	PENDING_COLLECT_CHANNEL,
	PENDING_NUDGE_CHANNEL,
	PENDING_SETTLE_CHANNEL,
	type PendingBurst,
	type PendingCollectEvent,
	type PendingSettleEvent,
} from "./events.ts";
import type { StartHandle, Teardown } from "./teardown.ts";

/** What one source owes, and how it settles: the whole contract with the drain. */
export interface PendingSourceOptions {
	/** The extension's name, on its burst and in a settle; it must match the burst's `source`. */
	source: string;
	/** The outcomes still owed as one burst, or nothing. Synchronous, and cheap. */
	pending(): PendingBurst | undefined;
	/** Mark the ids a settle named for this source; called for its own ids only. */
	settle(ids: readonly string[], woke: boolean): void;
	/**
	 * Runs on every session start, once the listeners exist: arm the runtime's own
	 * report trigger here, because a trigger armed earlier can nudge before anything
	 * answers a collect, and a nudge with nothing to collect is a lost wake.
	 */
	onSessionStart?(ctx: ExtensionContext, source: PendingSource): void;
	/** Runs before the listeners are released and the runtime drops its table. */
	onSessionShutdown?(): void;
}

/** The session-scoped state a source drives, narrowed to what this channel needs. */
export interface PendingSourceRuntime {
	/**
	 * Start this session's load on every session start, returning the promise it settles on.
	 *
	 * Called, not awaited: the scan runs beside the rest of the reload, so a runtime
	 * that resolves a repository is still fully loaded before a repaint reads it.
	 */
	load(ctx: ExtensionContext, event: SessionStartEvent): void | Promise<void>;
	/** Repaint the status chip; a runtime that publishes none omits it. */
	setStatus?(ctx: ExtensionContext): void;
	/** Release the session's resources; idempotent. */
	shutdown(event: SessionShutdownEvent): Promise<void>;
}

/** What a source keeps: the one call its runtime callbacks make. */
export interface PendingSource {
	/** "I have something": ask the drain to raise a turn, if one was asked for. */
	nudge(): void;
}

/** The seams a source is wired through: the host, plus its runtime. */
export interface PendingSourceOptionsWithRuntime extends PendingSourceOptions {
	/** The runtime whose state the burst describes. */
	runtime: PendingSourceRuntime;
}

/**
 * Wire one source to the drain.
 *
 * The order inside `session_start` is the contract: the runtime loads, and only
 * then are the listeners armed, so a scan that resolves a table while the old
 * listeners are still armed cannot answer with a half-built one. A shutdown
 * releases the listeners before the runtime drops the table they read.
 */
export function registerPendingChannel(
	pi: Pick<ExtensionAPI, "on" | "events">,
	{ runtime, source, pending, settle, onSessionStart, onSessionShutdown }: PendingSourceOptionsWithRuntime,
): PendingSource {
	/** The start this session began, as a handle a shutdown aborts rather than awaits. */
	let armed: StartHandle | undefined;
	/** Bumped by every start and shutdown, so a load that lands afterwards arms nothing. */
	let generation = 0;
	let offs: Array<() => void> = [];
	/** The close seam, loaded with the first start so a session that never started pays nothing. */
	let seam: Promise<Teardown> | undefined;
	const teardownOf = (): Promise<Teardown> =>
		(seam ??= import("./teardown.ts").then((module) => module.createTeardown()));

	/** The one call a runtime callback makes: nothing is collected or claimed here. */
	const nudge = (): void => {
		pi.events.emit(PENDING_NUDGE_CHANNEL, {});
	};

	const answer = (data: unknown): void => {
		const event = data as PendingCollectEvent;
		// A payload without the door is not an answer at all; the drain's own guard
		// covers a source that throws while answering, so this one keeps its shape.
		if (typeof event?.add !== "function") return;
		const burst = pending();
		if (burst !== undefined) event.add([burst]);
	};

	const mark = (data: unknown): void => {
		const event = data as PendingSettleEvent;
		if (event?.source !== source) return;
		settle(event.ids, event.woke);
	};

	const release = (): void => {
		for (const off of offs) off();
		offs = [];
	};

	/** Answer the drain's two channels; the pair is armed together and released together. */
	const arm = (ctx: ExtensionContext): void => {
		release();
		offs = [pi.events.on(PENDING_COLLECT_CHANNEL, answer), pi.events.on(PENDING_SETTLE_CHANNEL, mark)];
		onSessionStart?.(ctx, { nudge });
	};

	pi.on("session_start", async (event, ctx) => {
		release();
		const mine = ++generation;
		const load = Promise.resolve(runtime.load(ctx, event)).then(
			() => {
				// A shutdown or a newer start overtook this load: arming now would put listeners
				// back on a session that has ended.
				if (mine !== generation) return;
				runtime.setStatus?.(ctx);
				arm(ctx);
			},
			(error: unknown) => {
				// The load failed: arm anyway, so a source that still has something to say
				// is not muted for the whole session.
				if (mine === generation) {
					runtime.setStatus?.(ctx);
					arm(ctx);
				}
				throw error;
			},
		);
		const handle = (await teardownOf()).start(() => load);
		handle.done.catch(() => {});
		armed?.abort();
		armed = handle;
	});

	// Tree navigation does not change the pending records; only repaint.
	pi.on("session_tree", async (_event, ctx) => {
		await armed?.done.catch(() => {});
		runtime.setStatus?.(ctx);
	});

	pi.on("session_shutdown", (event) => {
		// The host gets nothing to await: abort the start, release the listeners now, and let
		// the runtime's own close run behind the teardown deadline (#1199).
		generation += 1;
		armed?.abort();
		armed?.done.catch(() => {});
		onSessionShutdown?.();
		release();
		void teardownOf()
			.then((teardown) => teardown.close(source, () => runtime.shutdown(event)))
			.catch(() => {});
	});

	return { nudge };
}
