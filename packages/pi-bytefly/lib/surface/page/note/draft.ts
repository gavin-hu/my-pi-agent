/**
 * The browser draft store every note page shares: one JSON slot, safe failure, bounded writes,
 * and an id minted against the records already held.
 */

import { moduleSource } from "../../../base/page-source.ts";

/** The slice of `sessionStorage` a draft store reads and writes. */
export interface DraftStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

/** Read and parse one stored draft; absent, unreadable, or malformed data is no draft. */
export function readStoredDraft(store: DraftStorage, key: string): unknown {
	try {
		const raw = store.getItem(key);
		return raw === null || raw === "" ? undefined : JSON.parse(raw);
	} catch {
		return undefined;
	}
}

/** Write one draft, skipping a value over the character budget; storage refusals are silent. */
export function writeStoredDraft(
	store: DraftStorage,
	key: string,
	value: unknown,
	options: { limit?: number } = {},
): void {
	try {
		const text = JSON.stringify(value);
		if (options.limit !== undefined && text.length > options.limit) return;
		store.setItem(key, text);
	} catch {
		// A full or blocked store is not a reason to lose the page.
	}
}

/** Drop one stored draft, ignoring a refused storage. */
export function clearStoredDraft(store: DraftStorage, key: string): void {
	try {
		store.removeItem(key);
	} catch {
		// A refused removal leaves the old text in the tab's own storage only.
	}
}

/** Mint a draft id unique against the records already held, not just against the clock. */
export function mintDraftId(now: number, random: number, taken: (id: string) => boolean): string {
	let minted = 0;
	let id = "";
	do {
		minted += 1;
		id = "d" + now.toString(36) + "-" + minted.toString(36) + "-" + random.toString(36).slice(2, 7);
	} while (taken(id));
	return id;
}

/** The draft store as a served module. */
export const NOTE_DRAFT_MODULE_JS = [readStoredDraft, writeStoredDraft, clearStoredDraft, mintDraftId]
	.map(moduleSource)
	.join("\n\n");
