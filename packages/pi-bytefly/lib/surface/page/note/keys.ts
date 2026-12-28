/**
 * The keyboard gate shared by the note pages: Escape always routes to the page's own ladder,
 * typing and modifiers block shortcuts, a modal blocks everything, `?` toggles the sheet, and the
 * sheet or a page-wide shortcuts-off state owns the rest.
 */

import { moduleSource } from "../../../base/page-source.ts";

/** One keydown event as the gate reads it. */
export interface KeyGateEvent {
	key?: string;
	target?: unknown;
	metaKey?: boolean;
	ctrlKey?: boolean;
	altKey?: boolean;
	preventDefault(): void;
}

/** What a page tells the gate about its own state. */
export interface KeyGateDeps {
	typing(target: unknown): boolean;
	modalOpen(): boolean;
	sheetOpen(): boolean;
	shortcutsOn?(): boolean;
}

/** How a key is routed before the page's own key table acts. */
export type KeyRoute = "escape" | "toggle-sheet" | "blocked" | "shortcut";

/** Decide which layer owns one keydown. */
export function keyRoute(event: KeyGateEvent, deps: KeyGateDeps): KeyRoute {
	if (event.key === "Escape") return "escape";
	if (deps.typing(event.target)) return "blocked";
	if (event.metaKey || event.ctrlKey || event.altKey) return "blocked";
	if (deps.modalOpen()) return "blocked";
	if (event.key === "?") return "toggle-sheet";
	if (deps.sheetOpen()) return "blocked";
	if (deps.shortcutsOn !== undefined && !deps.shortcutsOn()) return "blocked";
	return "shortcut";
}

/** Run Escape layers in order until one handles it; optionally claim the key first. */
export function peelEscape(
	layers: ReadonlyArray<() => boolean>,
	event: { preventDefault(): void },
	options: { preventDefault?: boolean } = {},
): boolean {
	if (options.preventDefault === true) event.preventDefault();
	for (const layer of layers) if (layer()) return true;
	return false;
}

/** The keyboard gate as a served module. */
export const NOTE_KEYS_MODULE_JS = [keyRoute, peelEscape].map(moduleSource).join("\n\n");
