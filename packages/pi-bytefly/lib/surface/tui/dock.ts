/**
 * The slot: what draws below the editor slot, and the rows a docked screen may fill.
 *
 * Pi mounts a `ctx.ui.custom` screen in the dock's editor slot and draws a footer under it — two rows,
 * the path and the status — so a screen's share is `terminal − those rows`, not the terminal. A screen
 * priced from the terminal claims the footer's rows, and the rows it loses are its own bottom: the hint
 * row and the closing rule.
 *
 * The pack's chrome is published, never assumed: the surface that draws under the slot registers its
 * height (bytefly's two-line bar). **A pack without that surface still owes the host's footer**, so a
 * registered height is the pack's claim on rows Pi would otherwise draw, never a subtraction from the
 * terminal that leaves it whole: nothing registered means Pi's own two rows, which no extension can
 * publish because no extension draws them — `HOST_FOOTER_ROWS` is the floor.
 *
 * **The entries live on the process, not in this module.** Pi loads each extension with its own module
 * cache, so a module variable would be one copy per entry: bytefly would register into its own copy
 * and `/jobs`' mount would read an empty one. One keyed slot on `globalThis` is the only place a value
 * shared across those caches can live, and it is why nothing here holds module-level state.
 *
 * This module imports one thing — the status keys' table, for the row a chip adds below the footer
 * (`glyphs.ts`) — and that is already in every entry that mounts a screen, so a mount still pays
 * no new module for this:
 *
 * The host's footer is not always two rows: Pi folds every extension `setStatus` into one more row
 * beneath it while any chip is up, and a pack that publishes a chip is the only thing that can say
 * so (#1401). A chip the pack did not write — another extension's, or the host's own — is a row
 * this module cannot see, and the limit is stated where it is paid: nothing here invents a row it
 * has not been told about.
 */

import { chipRows } from "./glyphs.ts";

const REGISTRY = Symbol.for("pi.pack.dock.chromeBelow");

/** A registration's identity: one named slot per surface, so re-registering replaces rather than adds. */
const chromeKey = (owner: string): symbol => Symbol.for(`pi.pack.dock.chromeBelow:${owner}`);

/** One registration's rows and identity, so an old unregister cannot remove its replacement. */
interface ChromeEntry {
	readonly rows: number;
	readonly token: object;
}

/** The process's registry: a named height per surface that draws below the editor slot. */
interface Registry {
	readonly entries: Map<symbol, ChromeEntry>;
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
	const token = {};
	registry().entries.set(key, { rows: Math.max(0, Math.floor(rows)), token });
	return () => {
		const entries = registry().entries;
		if (entries.get(key)?.token !== token) return;
		entries.delete(key);
	};
}

/** The rows drawn below the editor slot right now; `0` when nothing is registered. */
export function chromeBelow(): number {
	let total = 0;
	for (const entry of registry().entries.values()) total += entry.rows;
	return total;
}

/**
 * The rows Pi's dock keeps for itself under the editor slot: its own edge row.
 *
 * Measured, not assumed. A live frame priced at exactly the slot lost one row at every height —
 * 36, 31, 30, 25 and 24 — so the loss is relative and constant, not
 * a share of the terminal: a frame one row shorter than the slot keeps its closing rule, and one that
 * fills it loses the rule. That row is the dock's own chrome, and a screen cannot see it.
 */
const DOCK_EDGE = 1;

/**
 * The rows Pi's own footer keeps under the editor slot: two, whoever draws them, and a third while
 * any of the pack's status chips is up.
 *
 * Measured, not assumed. Every terminal the live sweep drives draws a path row and a status row under
 * a docked screen — 120x36, 120x24, 120x40, and 80x24, where the path clips rather than wrapping — and
 * bytefly's bar *replaces* those two rows instead of adding to them. So a pack with bytefly switched
 * off is not handed the whole terminal: `/plans`' closed place drew 35 rows at a 36-row terminal, its
 * closing rule landed under Pi's path row, and the status row went off the screen. Subtracting these
 * two rows is what makes that frame end on its rule at every height (#1399).
 *
 * The third row is the one Pi folds every extension `setStatus` into, and it is not this module's to
 * assume: `chipRows()` answers only while one of the pack's own chips is up (#1401), because a chip
 * this pack cannot see must not be invented — and one it can see must not be ignored.
 */
const HOST_FOOTER_ROWS = 2;

/**
 * The rows a docked screen may fill: the terminal, less what draws under it and the dock's own edge.
 *
 * The larger of the pack's chrome and the host's rows, because the two want the same rows: a bar
 * taller than Pi's footer moves the slot up, and a bar shorter than it still leaves the footer's
 * rows unclaimed. The host's rows are two, plus the one Pi draws while a chip is up — but only
 * when nothing is registered, because a bar is drawn in the footer's place and its own measurement
 * reads `bar 2` with a chip up. `undefined` in, `undefined` out — a terminal nobody has measured is
 * the screen's own fallback, not this module's guess.
 */
export function dockSlot(terminalRows: number | undefined): number | undefined {
	if (terminalRows === undefined || !Number.isFinite(terminalRows)) return undefined;
	const chrome = chromeBelow();
	const footer = chrome > 0 ? HOST_FOOTER_ROWS : HOST_FOOTER_ROWS + chipRows();
	return Math.max(1, Math.floor(terminalRows) - Math.max(chrome, footer) - DOCK_EDGE);
}
