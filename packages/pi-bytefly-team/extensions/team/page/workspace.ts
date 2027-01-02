/**
 * The board page as a workspace service: one running page per repository board directory,
 * shared by every Pi session instance in this process.
 *
 * A board is repository state, not transcript state, so `/new` and `/reload` replace the
 * session that opened the page without ending the page itself. The live handle lives in a
 * typed process-wide registry (Pi loads each session's extension with its own module cache)
 * and is removed by the one close path that owns the server.
 */

import {
	createWorkspacePages,
	type WorkspacePageEntry,
	type WorkspacePageValue,
	type WorkspacePages,
} from "@gavin-hu/pi-bytefly/lib/host/workspace-pages.ts";
import type { HttpMount } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { BoardServer } from "../transport/server.ts";
import type { BoardPageStatus } from "./types.ts";

/** One board page serving a repository, as a replacement session reaches it. */
export interface SharedBoardPage extends WorkspacePageValue {
	/** The board directory it serves; the key this entry is filed under. */
	dir: string;
	port: number;
	url: string;
	repo: string;
	where: string;
	/** The note token and mount this page owns, kept across a handler rebuild. */
	token: string;
	mount: HttpMount;
	/** The live server runtime; retired before a replacement implementation takes the mount. */
	server: BoardServer;
	watchers: () => number;
	/** Close this page and clear its note; idempotent. */
	close: () => Promise<boolean>;
	/** What `status` answers for the live page. */
	status: () => Promise<BoardPageStatus>;
	/** The most recent session's notice sink, so an idle close reaches the session still here. */
	notify?: (line: string, tone: "info" | "warning" | "error") => void;
}

/** A registered board page: the registry wrapper carrying its lifetime generation. */
export type BoardWorkspacePage = WorkspacePageEntry<SharedBoardPage>;

/** The process's running board pages, keyed by board directory. */
export function boardWorkspacePages(): WorkspacePages<SharedBoardPage> {
	return createWorkspacePages<SharedBoardPage>("@gavin-hu/my-pi-agent/board-workspace-pages");
}
