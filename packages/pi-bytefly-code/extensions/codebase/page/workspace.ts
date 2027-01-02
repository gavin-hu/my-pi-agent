/**
 * The `/code` tree page as a workspace page: one running tree per workspace root, shared by
 * every Pi session instance in this process.
 *
 * A tree is a workspace view, not transcript state, so `/new` and `/reload` leave a tree-only
 * page serving while a review session's page still ends with its session. The live handle lives
 * in a process-wide slot because Pi loads each session's extension with its own module cache;
 * the holder that created the page owns its close path, and every later session registers its
 * own cleanup on the shared entry.
 */

import { realpathSync } from "node:fs";
import { processSlot } from "@gavin-hu/pi-bytefly/lib/host/process-state.ts";
import type { Page, PageEnd, ReviewSeam } from "./types.ts";

/** One running tree page, as a replacement session reaches it. */
export interface SharedCodePage {
	/** Canonical workspace root; the key this entry is filed under. */
	root: string;
	url: string;
	page: Page;
	/** Close the page through the holder that created it. */
	close: () => Promise<void>;
	/** The cleanups of later sessions that adopted this page. */
	ends: Set<(reason: PageEnd) => void | Promise<void>>;
}

/** The review seam a tree page uses when no live session owns its review routes. */
export const UNAVAILABLE_REVIEW: ReviewSeam = {
	read: () => undefined,
	ready: async () => undefined,
};

/** One root, one spelling, so a session and its replacement meet on the same entry. */
export function workspaceRoot(root: string): string {
	try {
		return realpathSync.native(root);
	} catch {
		return root;
	}
}

/** The process's running tree pages, keyed by canonical root. */
export function codeWorkspacePages(): Map<string, SharedCodePage> {
	return processSlot<Map<string, SharedCodePage>>("@gavin-hu/my-pi-agent/codebase-workspace-pages", () => new Map());
}

/** Remove the entry and run every replacement session's cleanup. */
export async function finishSharedCodePage(entry: SharedCodePage, reason: PageEnd): Promise<void> {
	const map = codeWorkspacePages();
	if (map.get(entry.root) === entry) map.delete(entry.root);
	const cleanups = [...entry.ends];
	entry.ends.clear();
	for (const cleanup of cleanups) await cleanup(reason);
}

/** Close the shared page serving `root`, if this process has one. */
export async function closeSharedCodePage(root: string): Promise<void> {
	const entry = codeWorkspacePages().get(workspaceRoot(root));
	if (entry === undefined) return;
	await entry.close();
}
