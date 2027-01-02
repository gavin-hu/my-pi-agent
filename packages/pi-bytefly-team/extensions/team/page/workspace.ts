/**
 * The board page as a workspace service: a data descriptor per repository board directory, shared
 * by every Pi session instance in this process, and the runtime currently serving it.
 *
 * A board is repository state, not transcript state. The registry keeps the page's directory,
 * config directory, token and start time across `/new` and `/reload`; the runtime belongs to the
 * extension module epoch that created it and is handed off (detached synchronously, closed in the
 * background) when that epoch ends. The replacement session resumes the descriptor with its own
 * code on the same workspace server and port.
 */

import {
	createWorkspacePages,
	type WorkspacePageEntry,
	type WorkspacePageRuntime,
	type WorkspacePages,
} from "@gavin-hu/pi-bytefly/lib/host/workspace-pages.ts";
import type { BoardPageStatus } from "./types.ts";

/** The durable identity of one repository board page. */
export interface BoardPageDescriptor {
	/** The board directory this page serves; the registry key. */
	dir: string;
	/** The directory its config and workspace server port are read from. */
	cwd: string;
	/** The credential every read uses; retained across a controlled restart. */
	token: string;
	/** When the page first started, retained so a resumed note keeps its identity. */
	startedAt: number;
}

/** A board page runtime, owned by the extension module epoch that serves it. */
export interface BoardRuntime extends WorkspacePageRuntime {
	readonly dir: string;
	readonly port: number;
	readonly url: string;
	readonly repo: string;
	readonly where: string;
	readonly token: string;
	/** Attach a session to this page's port chip; returns the detach. */
	attach(session: string): () => void;
	status(): Promise<BoardPageStatus>;
	close(reason: string): Promise<void>;
}

/** A registered board page: the registry wrapper carrying its lifetime generation. */
export type BoardWorkspacePage = WorkspacePageEntry<BoardPageDescriptor, BoardRuntime>;

/** The process's running board pages, keyed by board directory. */
export function boardWorkspacePages(): WorkspacePages<BoardPageDescriptor, BoardRuntime> {
	return createWorkspacePages<BoardPageDescriptor, BoardRuntime>("@gavin-hu/my-pi-agent/board-workspace-pages");
}
