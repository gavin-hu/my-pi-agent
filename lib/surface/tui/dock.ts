/**
 * The slot: what draws below the editor slot, and the rows a docked screen may fill.
 *
 * Pi mounts a `ctx.ui.custom` screen in the dock's editor slot and draws whatever the pack put under
 * it — bytefly's two-line bar — so a screen's share is `terminal − that chrome`, not the terminal. A
 * screen priced from the terminal claims the bar's rows, and the rows it loses are its own bottom: the
 * hint row and the closing rule.
 *
 * The height is published, never assumed: the surface that draws below the slot registers it, so `pi
 * config` turning that chrome off means nothing is registered and the slot is the whole terminal — a
 * constant cannot say that, and the kit may not import one from an extension.
 *
 * **The entries live on the process, not in this module.** Pi loads each extension with its own module
 * cache, so a module variable would be one copy per entry: bytefly would register into its own copy
 * and `/jobs`' mount would read an empty one. One keyed slot on `globalThis` is the only place a value
 * shared across those caches can live, and it is why nothing here holds module-level state
 * (`test/boundaries.test.ts` states the rule).
 *
 * This module imports nothing, so an entry can reach it without paying for a closure: every mount
 * defers it (`ENTRY_BUDGET` may only fall), once per entry, from the entry's own loader.
 */

/**
 * The slot: what draws **below** the editor slot, and the rows a docked screen may fill.
 *
 * Pi mounts a `ctx.ui.custom` screen in the dock's editor slot and draws whatever the pack put under
 * it — bytefly's two-line bar — so a screen's share is `terminal − that chrome`, not the terminal. A
 * screen priced from the terminal claims the bar's rows, and the rows it loses are its own bottom: the
 * hint row and the closing rule.
 *
 * The height is published, never assumed: the surface that draws below the slot registers it, so `pi
 * config` turning that chrome off means nothing is registered and the slot is the whole terminal — a
 * constant cannot say that, and the kit may not import one from an extension.
 *
 * **The entries live on the process, not in this module.** Pi loads each extension with its own module
 * cache, so a module variable would be one copy per entry: bytefly would register into its own copy
 * and `/jobs`' mount would read an empty one. One keyed slot on `globalThis` is the only place a value
 * shared across those caches can live, and it is why nothing here holds module-level state
 * (`test/boundaries.test.ts` states the rule).
 */

const REGISTRY = Symbol.for("pi.pack.dock.chromeBelow");

/** A registration's identity: one named slot per surface, so re-registering replaces rather than adds. */
const chromeKey = (owner: string): symbol => Symbol.for(`pi.pack.dock.chromeBelow:${owner}`);

/** The process's registry: a named height per surface that draws below the editor slot. */
interface Registry {
	readonly entries: Map<symbol, number>;
}

/** The registry, created on first use. One per process, whichever module cache asked. */
function registry(): Registry {
	const host = globalThis as unknown as Record<symbol, Registry | undefined>;
	const existing = host[REGISTRY];
	if (existing !== undefined) return existing;
	const created: Registry = { entries: new Map() };
	host[REGISTRY] = created;
	return created;
}

/**
 * Register the rows a surface draws below the editor slot, and get its deregistration back.
 *
 * `owner` names the registration, so a second start or a reload **replaces** its own entry instead
 * of stacking a second one. `rows` is floored at zero: chrome cannot give rows back.
 */
export function registerChromeBelow(owner: string, rows: number): () => void {
	const key = chromeKey(owner);
	registry().entries.set(key, Math.max(0, Math.floor(rows)));
	return () => {
		registry().entries.delete(key);
	};
}

/** The rows drawn below the editor slot right now; `0` when nothing is registered. */
export function chromeBelow(): number {
	let total = 0;
	for (const rows of registry().entries.values()) total += rows;
	return total;
}

/**
 * The rows Pi's dock keeps for itself under the editor slot: its own edge row.
 *
 * Measured, not assumed. `scripts/boards-live.ts` priced a frame at exactly the slot and found it
 * losing one row at every height — 36, 31, 30, 25 and 24 — so the loss is relative and constant, not
 * a share of the terminal: a frame one row shorter than the slot keeps its closing rule, and one that
 * fills it loses the rule. That row is the dock's own chrome, and a screen cannot see it.
 */
const DOCK_EDGE = 1;

/**
 * The rows a docked screen may fill: the terminal, less what draws under it and the dock's own edge.
 *
 * `undefined` in, `undefined` out — a terminal nobody has measured is the screen's own fallback, not
 * this module's guess.
 */
export function dockSlot(terminalRows: number | undefined): number | undefined {
	if (terminalRows === undefined || !Number.isFinite(terminalRows)) return undefined;
	return Math.max(1, Math.floor(terminalRows) - chromeBelow() - DOCK_EDGE);
}
