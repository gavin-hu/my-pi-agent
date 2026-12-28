/**
 * The seat's chip: the word the footer wears and the clock that keeps it honest.
 *
 * A lease lapses without a write and a status is a string, so the chip is drawn from a read and
 * re-drawn on a tick until `disarm`. The runtime owns whether the seat is held; this module owns
 * only the drawing and the ticker, and asks for the read it should draw.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { defaultInterval, type RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { GLYPHS, STATUS_KEYS, setChip } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { type SeatHolder, type SeatRead, seatPlaceOf, termText } from "./card/seat-text.ts";
import { CHIP_TICK_MS } from "./lead-types.ts";

/** What a fresh read hands the chip: the record's answer and its holder. */
export interface SeatChipRead {
	read: SeatRead;
	holder: SeatHolder | undefined;
}

/** What the chip needs from the runtime and the host. */
export interface LeadChipDeps {
	/** The session's clock, so a suite owns the lease's term. */
	now: () => number;
	/** The repeating timer behind the chip's tick; product default when absent. */
	interval?: RepeatTimer;
	/** The runtime's own seated state: a stale read cannot draw after a stand-down. */
	seated: () => boolean;
	/** Read the board's seat, or accept the unreadable answer as no draw. */
	read: (ctx: ExtensionContext) => Promise<SeatChipRead | undefined>;
}

/** The chip's three doors: draw from a read in hand, draw from a fresh read, and stop drawing. */
export interface LeadChip {
	paint(
		ctx: ExtensionContext,
		effective: boolean,
		read: SeatRead,
		holder: SeatHolder | undefined,
		now: number,
	): void;
	paintNow(ctx: ExtensionContext): Promise<void>;
	disarm(): void;
}

export function createLeadChip(deps: LeadChipDeps): LeadChip {
	/** The chip as the footer last took it, so a tick that changed nothing writes nothing. */
	let chip: string | undefined;
	/** The context the tick draws into, and the ticker itself: armed by the first door, stopped at the end. */
	let chipCtx: ExtensionContext | undefined;
	let stopTick: (() => void) | undefined;

	/**
	 * The chip's word for where the record stands, or nothing when the chip is not this session's.
	 *
	 * The drawing only, and it is `seatPlaceOf`'s answer that decides it: `mine` is the office with a
	 * term left, `mine-lapsed` is an office this session is still the one that renews with a keystroke,
	 * and every other place is no chip at all — a live peer's seat and a record nobody can read are not
	 * this session's to wear. The term is `termText`'s, the same minute the page and `holderText` print.
	 * `effective` is the runtime's own seated state: a stale lease read cannot draw the chip after a
	 * membership stand-down or a refused verb has stood this session down.
	 */
	const chipOf = (effective: boolean, read: SeatRead, holder: SeatHolder | undefined, now: number): string | undefined => {
		if (!effective || read.kind !== "lease") return undefined;
		const plan = seatPlaceOf(read, holder, now);
		const term = read.lease.leaseUntil - now;
		if (plan === "mine") return `${GLYPHS.flag} lead · ${termText(term)}`;
		if (plan === "mine-lapsed") return `${GLYPHS.flag} lead · lapsed ${termText(-term)}`;
		return undefined;
	};

	/**
	 * Draw the chip on a clock, because a lease lapses without a write and a status is a string.
	 *
	 * Armed by the first door — `session_start`'s reconcile — and stopped by `disarm` at shutdown, so
	 * the tick lives exactly as long as the session and nothing is left pending (#1407). The draws
	 * never write the lease: a heartbeat here would let an abandoned pane hold the office for ever and
	 * refuse every `/lead take`, which is the one thing the term exists to prevent.
	 */
	const arm = (ctx: ExtensionContext): void => {
		if (stopTick !== undefined) return;
		chipCtx = ctx;
		stopTick = (deps.interval ?? defaultInterval)(CHIP_TICK_MS, () => {
			const into = chipCtx;
			// The draw's promise leaves the tick unwaited — a timer has nobody to hand it to — and a suite's
			// own ticker takes it, so a case awaits one lapse instead of flushing a queue and hoping.
			return into === undefined ? undefined : paintNow(into);
		});
	};

	/**
	 * Draw the chip from a read the caller already made, and only when the word changed.
	 *
	 * A footer repaints from the string it was given, never from a file, so the write is the only way
	 * this surface can move; skipping an unchanged write keeps a fifteen-second tick out of the TUI.
	 * `effective` is passed with the read so the draw follows the seat the session really holds.
	 */
	const paint = (
		ctx: ExtensionContext,
		effective: boolean,
		read: SeatRead,
		holder: SeatHolder | undefined,
		now: number,
	): void => {
		// Every draw arms the tick that will draw the next one: a surface that drew once and then stopped
		// asking is exactly the chip this replaces, and the call is a no-op after the first.
		arm(ctx);
		const next = chipOf(effective, read, holder, now);
		if (next === chip) return;
		chip = next;
		setChip(ctx.ui, STATUS_KEYS.heldMode, next);
	};

	/**
	 * The chip from a read of its own: the tick's one question, and the seats that have no read in hand.
	 *
	 * A store that cannot be read draws nothing rather than writing `undefined` over a chip: the draw
	 * fails closed on its own state, and the next tick asks again — the gate is what a refusal is for.
	 */
	const paintNow = async (ctx: ExtensionContext): Promise<void> => {
		const found = await deps.read(ctx);
		if (found === undefined) return;
		paint(ctx, deps.seated(), found.read, found.holder, deps.now());
	};

	/** Stop drawing: the shutdown's one write, synchronous because the host awaits it with no timeout. */
	const disarm = (): void => {
		stopTick?.();
		stopTick = undefined;
		chipCtx = undefined;
	};

	return { paint, paintNow, disarm };
}
