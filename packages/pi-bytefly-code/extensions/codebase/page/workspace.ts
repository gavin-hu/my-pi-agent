/**
 * The `/code` tree page as a workspace service: one data descriptor per canonical root, plus the
 * runtime current module epoch serves from it.
 *
 * A tree is a workspace view, not transcript state. The registry keeps the root and its config
 * directory across `/new` and `/reload`; the runtime belongs to the extension module epoch that
 * created it and is handed off (detached synchronously, closed in the background) when that epoch
 * ends. The replacement session resumes the descriptor with its own code on the same workspace
 * server and port. `/review` remains a separate session-scoped page with its own mount and seam.
 */

import { realpathSync } from "node:fs";
import {
	createWorkspacePages,
	type WorkspacePageEntry,
	type WorkspacePageRuntime,
	type WorkspacePages,
} from "@gavin-hu/pi-bytefly/lib/host/workspace-pages.ts";
import type { Page } from "./types.ts";

/** The durable identity of one tree page. */
export interface TreePageDescriptor {
	/** Canonical root the server serves; the registry key. */
	root: string;
	/** The directory config is read from on resume. */
	cwd: string;
}

/** A running tree page, owned by the extension module epoch that serves it. */
export interface TreePageRuntime extends WorkspacePageRuntime {
	readonly root: string;
	readonly cwd: string;
	readonly url: string;
	readonly page: Page;
	/** Attach a session to this page's port chip; returns the detach. */
	attach(session: string): () => void;
	close(reason: string): Promise<void>;
}

/** A registered tree page: the registry wrapper carrying its lifetime generation. */
export type CodeWorkspacePage = WorkspacePageEntry<TreePageDescriptor, TreePageRuntime>;

/** One root, one spelling, so a session and its replacement meet on the same entry. */
export function workspaceRoot(root: string): string {
	try {
		return realpathSync.native(root);
	} catch {
		return root;
	}
}

/** The process's running tree pages, keyed by canonical root. */
export function codeWorkspacePages(): WorkspacePages<TreePageDescriptor, TreePageRuntime> {
	return createWorkspacePages<TreePageDescriptor, TreePageRuntime>("@gavin-hu/my-pi-agent/codebase-workspace-pages");
}
