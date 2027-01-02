/**
 * The round — one shared feature board per repository, and the seat above it.
 *
 * Every Pi session on a repository reads and writes the same cards, and `/board`
 * serves them as a page in the browser that follows the store live. A card is one
 * *feature*, not one step: the steps of the work live in the owner's plan and in
 * `todo`, and the board answers who is holding what and what needs a decision.
 *
 * The half of the entry that is the work: the two tools, `/board`, `/lead`, the page and the lane
 * gate. It is a function rather than the entry itself because the merged extension has two more
 * halves — the mail and the membership — and only the entry may wire them (`./index.ts`).
 *
 * Registration only: the store is opened on first use by the session, the page starts when
 * `/board` asks for it, and `session_shutdown` closes it — so a session that never touches the
 * board writes nothing and binds nothing. The round's collaborators live under `round/`: the seat
 * wiring in `lead.ts`, the lane gate in `gate.ts`, and the session and turn handlers in `events.ts`.
 * Both tools belong to team mode: `member/register.ts` reconciles the model's list from the live
 * active set at every run boundary, while this half gates the turn line, the commands and the calls.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { Claims } from "../card/claims.ts";
import { type BoardSession, openBoardSession } from "../card/session.ts";
import { registerCommands } from "../command/board.ts";
import type { TeamDoors } from "../mail/bus-types.ts";
import { closedDoors, roundDoors } from "./doors.ts";
import { createLazyBoardPage } from "../page/lazy.ts";
import type { BoardPage } from "../page/lifecycle.ts";
import { registerTools } from "../tools.ts";
import { registerPlanArtifactProviders } from "../artifact/providers.ts";
import type { BoardDeferred } from "../deferred.ts";
export type { BoardDeferred } from "../deferred.ts";
import { registerLanded } from "../tui/landed.ts";
import { busLoaded } from "../session/client.ts";
import { registerRoundEvents } from "./events.ts";
import { createRoundGate } from "./gate.ts";
import { createRoundLead, outsideGit } from "./lead.ts";
import type { TeamGate } from "../session/membership.ts";

export { MOVING_TOOLS } from "./gate.ts";

export interface BoardDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the repository identity the session opens under, instead of asking git. */
	repo?: StoreRepo;
	/** Test seam: the page lifecycle, so a test drives it without a socket. */
	page?: BoardPage;
	/**
	 * Test seam: the bus a lane crossing writes to. It reaches the crossing through the session, so
	 * a suite that hands in `session` of its own carries the seam there instead.
	 */
	claims?: Claims;
	/** Activate the member's tools immediately after `/lead take` lands a seat (#1869). */
	activate?: (ctx: ExtensionContext) => Promise<void>;
}

/**
 * Every module this entry defers, behind one `lazy` each: one place, one idiom, and the record is
 * *carried* to the session, the two dispatches and the dep objects this factory builds, so a leaf loads
 * through the same memo (#1208) — and a module two files used to load is now loaded once (#1276).
 *
 * `lazy` drops a rejection, so a failed load is asked again next turn rather than answered for the
 * process's life; required rather than defaulted, because a fallback in a leaf would be a second site.
 */
export function createDeferred(): BoardDeferred {
	return {
		archive: lazy(() => import("../card/archive.ts")),
		boardContext: lazy(() => import("../card/context.ts")),
		claims: lazy(() => import("../card/claims.ts")),
		dispatch: lazy(() => import("../card/dispatch.ts")),
		door: lazy(() => import("../card/door.ts")),
		ended: lazy(() => import("../card/ended.ts")),
		join: lazy(() => import("../roster/join.ts")),
		landing: lazy(() => import("../card/landing.ts")),
		leadContext: lazy(() => import("../lead/context.ts")),
		listing: lazy(() => import("../card/listing.ts")),
		modeState: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts")),
		notice: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/notice.ts")),
		notices: lazy(() => import("../card/notices.ts")),
		policy: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/policy.ts")),
		proof: lazy(() => import("../card/proof.ts")),
		repoState: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/git/read.ts")),
		runtime: lazy(() => import("../lead/runtime.ts")),
		seatLease: lazy(() => import("../card/seat-text.ts")),
		self: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")),
		staleNote: lazy(() => import("../card/stale-note.ts")),
		stateRead: lazy(() => import("../lead/state-read.ts")),
		storePaths: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts")),
		teammate: lazy(() => import("../roster/name.ts")),
		worktreeGate: lazy(() => import("../card/worktree.ts")),
		writeGate: lazy(() => import("../card/write-gate.ts")),
		writes: lazy(() => import("../card/writes.ts")),
	};
}

/**
 * What this half hands the entry's wiring: the reads only the cards can answer, passed to the mail half
 * rather than either area reaching the other; the door and the page-close seam are always returned.
 */
export function registerRound(
	pi: ExtensionAPI,
	deps: BoardDeps = {},
): { doors: TeamDoors; closePage: () => Promise<void> } {
	/** The entry's one deferred record: closures per factory, never module scope, no catches. */
	const deferred = createDeferred();
	const closeNone = async (): Promise<void> => {};
	// The cards are closed in this build and the round's tool is not: `state` still names its reason.
	if (!isExtensionEnabled("board")) return { doors: closedDoors(), closePage: closeNone };
	// Register the landed transcript renderer at load so a resumed transcript draws its record before any
	// landing is typed; it reads no store and binds no session.
	registerLanded(pi);
	// Answer base plan's neutral artifact collects from this round's cards; registration loads no store.
	registerPlanArtifactProviders(pi);
	const session =
		deps.session ??
		openBoardSession(pi, {
			defer: deferred,
			...(deps.claims === undefined ? {} : { claims: deps.claims }),
			...(deps.repo === undefined ? {} : { repo: deps.repo }),
		});
	/** The opening session's id; the board mount lands on a workspace server shared across sessions. */
	let sessionId = "";
	/** The latest session context, so an explicit withdrawal closes this repository's shared page. */
	let liveCtx: ExtensionContext | undefined;
	const page =
		deps.page ??
		createLazyBoardPage(session, {
			// The record the page's leaves load through: `SnapshotContext` takes two modules from it rather
			// than importing them a second time (#1208).
			defer: deferred,
			// The mount travels with the page it serves: a session that never opens one pays nothing for the
			// contract, and every module kept out of the registration graph is one a start does not pay for.
			mount: (spec) =>
				import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts").then((module) => module.requestMount(pi, spec)),
			theme: () => pi.getSettings().theme,
			session: () => sessionId,
		});
	const outside = (ctx: ExtensionContext): Promise<string | undefined> => outsideGit(pi, ctx);
	const lead = createRoundLead(pi, {
		session,
		deferred,
		outsideGit: outside,
		...(deps.activate === undefined ? {} : { activate: deps.activate }),
	});
	const teamGate: TeamGate = async (ctx) => {
		if (!busLoaded(pi)) return "Not on the team: the session bus is not loaded. Join with `/team join <label>`.";
		const join = await deferred.join.get().catch(() => undefined);
		if (join === undefined) {
			return "Not on the team: the team membership could not be read. Join with `/team join <label>`.";
		}
		return await join
			.teamGateRefusal(session, ctx)
			.catch(() => "Not on the team: the team membership could not be read. Join with `/team join <label>`.");
	};
	const gate = createRoundGate({ pi, session, deferred, outsideGit: outside });
	registerTools(pi, session, { defer: deferred, teamGate });
	registerCommands(pi, session, page, { defer: deferred, teamGate });
	// `/lead` is the mode's one door, registered here because this is where the seat's door lives.
	lead.registerCommand();
	registerRoundEvents({
		pi,
		session,
		page,
		deferred,
		claims: deps.claims,
		outsideGit: outside,
		lead,
		gate,
		setSessionId: (id) => {
			sessionId = id;
		},
		setCtx: (ctx) => {
			liveCtx = ctx;
		},
	});
	/**
	 * The round's tool's one read only this half can answer (#1607): the seat's four sections.
	 *
	 * Built in `round/doors.ts` from the session and the record that are already here, and handed to the mail
	 * half by the entry's wiring — so `team state` and the turn line it is owed by read one `leadFacts`.
	 */
	return {
		doors: roundDoors({ session, defer: deferred, pi }),
		closePage: async () => {
			await page.closeAll(liveCtx, "withdraw").catch(() => undefined);
		},
	};
}
