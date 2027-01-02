/**
 * The `/code` tree page as a workspace page: one running tree per workspace root, shared by
 * every Pi session instance in this process.
 *
 * A tree is a workspace view, not transcript state, so `/new` and `/reload` leave the tree page
 * serving and rebuild its handler over the same mount, while the `/review` page stays a separate
 * session-scoped page that ends with its session. The live handle lives in a typed process-wide
 * registry because Pi loads each session's extension with its own module cache; the entry owns
 * one close path and each session subscribes/unsubscribes its own cleanup.
 */

import { realpathSync } from "node:fs";
import {
	createWorkspacePages,
	type WorkspacePageCleanup,
	type WorkspacePageEntry,
	type WorkspacePageValue,
	type WorkspacePages,
} from "@gavin-hu/pi-bytefly/lib/host/workspace-pages.ts";
import type { HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { Page, PageEnd } from "./types.ts";

/** One running tree page, as a replacement session reaches it. */
export interface SharedCodePage extends WorkspacePageValue {
	/** Canonical workspace root; the key this entry is filed under. */
	root: string;
	/** The directory the page's config was read from, kept for a handler rebuild. */
	cwd: string;
	url: string;
	page: Page;
	/** The live mount handle, when the page has one; lets a reload replace its handler. */
	mount?: HttpMount;
	/** Close the page through the holder that created it. */
	close: () => Promise<void>;
}

/** A registered tree page: the registry wrapper carrying its lifetime generation. */
export type CodeWorkspacePage = WorkspacePageEntry<SharedCodePage>;

/** One root, one spelling, so a session and its replacement meet on the same entry. */
export function workspaceRoot(root: string): string {
	try {
		return realpathSync.native(root);
	} catch {
		return root;
	}
}

/** The process's running tree pages, keyed by canonical root. */
export function codeWorkspacePages(): WorkspacePages<SharedCodePage> {
	return createWorkspacePages<SharedCodePage>("@gavin-hu/my-pi-agent/codebase-workspace-pages");
}

/** Register a replacement session's cleanup; unsubscribing drops it without ending the page. */
export function subscribeSharedCodePage(
	entry: CodeWorkspacePage,
	session: string,
	cleanup: WorkspacePageCleanup,
): () => void {
	return codeWorkspacePages().subscribe(entry, session, cleanup);
}

/** Remove the entry and run every replacement session's cleanup. */
export async function finishSharedCodePage(entry: CodeWorkspacePage, reason: PageEnd): Promise<void> {
	await codeWorkspacePages().finish(entry, reason);
}

/** Close the shared page serving `root`, if this process has one. */
export async function closeSharedCodePage(root: string): Promise<void> {
	const entry = codeWorkspacePages().get(workspaceRoot(root));
	if (entry === undefined) return;
	await finishSharedCodePage(entry, "stop");
}
