/**
 * The shell rail's fold: one body for both served drawings of the same disclosure.
 *
 * Browse's tree and the Review's files both wear the shell's sidebar, and the sidebar folds to
 * its summary row at a narrow width. The tree carried the fold inline; the review had none, so
 * at the same width it opened spent as a band above the diff. The rule belongs to the shell's
 * document, not to either page's tree: `syncSide` takes the panel and the page's own width
 * query, and the page supplies both numbers.
 *
 * Value-only, like every `lib/` module: the state is the panel's and the query's.
 */

import { moduleSource, pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";

/** The rail's disclosure, as far as the fold reads and writes it. */
export interface SidePanel {
	open: boolean;
}

/** The width the rail folds below: `window.matchMedia`'s answer. */
export interface SideQuery {
	readonly matches: boolean;
	addEventListener?: (type: string, run: () => void) => void;
	addListener?: (run: () => void) => void;
}

/**
 * Fold the rail from the width query, and keep it folded as the window crosses the fold.
 *
 * Sets the panel immediately from the query's current answer, then on every change. A missing
 * panel or an absent query is a no-op, so a page can call it without guarding its own element.
 */
export function syncSide(panel: SidePanel | null | undefined, query: SideQuery | null | undefined): void {
	if (panel === null || panel === undefined || query === null || query === undefined) return;
	const sync = (): void => {
		panel.open = !query.matches;
	};
	sync();
	if (query.addEventListener) query.addEventListener("change", sync);
	else if (query.addListener) query.addListener(sync);
}

/** The fold's behaviour, as a page bundle receives it. */
export const SIDE_FOLD_JS = pageSource(syncSide);

/** The fold's behaviour as a served module export. */
export const SIDE_FOLD_MODULE_JS = moduleSource(syncSide);
