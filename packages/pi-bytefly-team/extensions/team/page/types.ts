/**
 * The page's public shapes: what a caller hands in, what each door answers, and the two idle
 * graces. They live apart from the lifecycle so its collaborators can name them without reading
 * back through `../page.ts`.
 */

import type { ExtensionContext, SessionShutdownEvent } from "@earendil-works/pi-coding-agent";
import type { ArmTimer, RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { Launch } from "@gavin-hu/pi-bytefly/lib/surface/browser.ts";
import type { MountSource } from "@gavin-hu/pi-bytefly/lib/surface/http/mount.ts";
import type { ProbeFetch } from "../card/page-pointer.ts";
import type { BoardDeferred } from "../deferred.ts";
import type { PageView } from "../view/page.ts";

/**
 * How long the page waits for a tab after the last one leaves.
 *
 * Long enough to survive closing the tab to run a command and coming back, short
 * enough that an abandoned page does not answer a port for the rest of the session.
 * `/board` starts it again on the same port.
 */
export const IDLE_STOP_MS = 60_000;

/**
 * How long a page may stand with no tab ever attached.
 *
 * `/board` opens a browser, and a browser that does not open (a swallowed failure, a
 * terminal on a machine with no default browser) would otherwise leave the port bound for
 * the rest of the session. Two minutes is long enough for a person to finish reading the
 * transcript and click the link `/board` printed.
 */
export const IDLE_FIRST_MS = 120_000;

/** What the page's own status answers. */
export interface BoardPageStatus {
	running: boolean;
	/** True when this session opened somebody else's page instead of serving one. */
	attached?: boolean;
	/**
	 * True when that page no longer answers: the note is there, the process behind it is
	 * not, and `/board close` may drop it.
	 */
	stale?: boolean;
	port?: number;
	url?: string;
	/** The repository's name, so `status` says which board the page is. */
	repo?: string;
	where?: string;
	/** How many tabs are attached, while this session serves the page. */
	watchers?: number;
}

/**
 * What `/board` got when it asked for the page.
 *
 * A result rather than a boolean, because the two ways a start can end are told apart by
 * what the command says next — and because *this session is watching somebody else's
 * page* is a third answer a `running: false` could not express.
 */
export type PageStart =
	| { kind: "served"; port: number; url: string; repo: string; where: string }
	| { kind: "attached"; port: number; url: string; repo: string; where: string }
	| { kind: "failed"; reason: string };

/** Test seams and the one place a caller may redirect the browser. */
export interface BoardPageDeps {
	/**
	 * The entry's record of deferred modules.
	 *
	 * Required, so a leaf below never keeps a fallback `import()` of a module the record already loads
	 * (#1208); a suite builds one through `packages/pi-bytefly-team/fixtures/board.ts`.
	 */
	defer: BoardDeferred;
	/** Record the tab the page asked for, instead of launching one (tests). */
	open?: (url: string) => void;
	/** Drive the launcher to a failure, so a case sees the notice (tests). */
	launch?: Launch;
	/** Where the prefix comes from: the workspace server, or a suite's own. */
	mount: MountSource;
	/** The session's live Pi theme setting, read for each `/theme.js` request. */
	theme?: () => string | undefined;
	/** The Pi session that opens the page; its workspace page outlives it. */
	session: () => string;
	interval?: RepeatTimer;
	/** Grace after the last tab leaves; defaults to {@link IDLE_STOP_MS}. */
	idleMs?: number;
	/** Grace for a page no tab ever attached to; defaults to {@link IDLE_FIRST_MS}. */
	firstIdleMs?: number;
	/**
	 * The one-shot seam the idle grace is armed on, so a test fires the grace instead of
	 * waiting a real minute for it. Product default when absent.
	 */
	timer?: ArmTimer;
	/** Whether a page another session left a note about is answering; a test drives it. */
	probe?: ProbeFetch;
}

/**
 * What `/board close` got when it went to drop a note nobody answers.
 *
 * An answer rather than a boolean, because the two ways it can end without dropping anything
 * are said differently: a page that came back is somebody's to close, and a note that is
 * already gone is nothing left to do — calling that one "answering" is how a stale note
 * survived the `/board close` that had just proved it dead. `gone` is also "this session
 * watches nothing", which `/board close` never reaches: `stale` is what sends it here.
 */
export type StaleDrop = "dropped" | "live" | "gone";

/** Why the page is being closed: a Pi shutdown reason or an explicit member withdrawal. */
export type BoardCloseReason = SessionShutdownEvent["reason"] | "withdraw";

/** The page as `/board` and `session_shutdown` drive it. */
export interface BoardPage {
	start: (ctx: ExtensionContext, view?: PageView) => Promise<PageStart>;
	/** Resume every workspace descriptor this module epoch does not yet serve. */
	resume: (ctx: ExtensionContext) => Promise<void>;
	/**
	 * Give the page back. With a context, a replacement session can stop the workspace page
	 * another session opened: the board is one repository page, not one transcript's.
	 */
	stop: (ctx?: ExtensionContext) => Promise<boolean>;
	/** What the page's `status` answers: served here, watched, watched and dead, or absent. */
	status: (ctx?: ExtensionContext) => Promise<BoardPageStatus>;
	/** Drop the note of a page that has stopped answering; `live` when it answers again. */
	dropStale: (ctx: ExtensionContext) => Promise<StaleDrop>;
	/**
	 * The session's end. A workspace page survives session replacement/reload; quit and an explicit
	 * withdrawal close this repository's page, while a no-context call closes only the local page.
	 */
	closeAll: (ctx?: ExtensionContext, reason?: BoardCloseReason) => Promise<void>;
}
