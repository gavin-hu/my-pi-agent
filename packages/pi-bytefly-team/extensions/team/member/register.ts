/**
 * The membership — who is here, and who is on the team.
 *
 * `/team` prints the round the record already holds, `join` puts this session on the team under a
 * name, `leave` takes it off, and `<name>` prints one member. It is a function rather than its own
 * entry now: the cards are the round's work and the mail is how it talks, so all three are one
 * extension and only the entry may wire them (`../index.ts`).
 *
 * Registration only. Every store read, roster read, join and seat load is deferred behind the record
 * below, so a session that never types a `/team` door pays for none of them.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { emitFooterRefresh } from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
import { busLoaded, createRegister, createUnregister } from "../session/client.ts";
import { registerCommands } from "./commands.ts";
import { createMemberTools } from "../roster/member-tools.ts";
import { type TeamDeferred, type TeamWindow, teamWindowFor } from "./window.ts";
import { createPeerOffer } from "./offer.ts";
import type { TeamGate } from "../session/membership.ts";

/**
 * Every module this entry defers, behind one `lazy` each: one place, one idiom, and the record is
 * carried to the window and the doors, so a leaf loads through the same memo (#1208).
 *
 * `lazy` drops a rejection, so a failed load is asked again next turn rather than answered for the
 * process's life.
 */
function createDeferred(): TeamDeferred {
	return {
		self: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")),
		seat: lazy(() => import("./seat.ts")),
		teammate: lazy(() => import("../roster/name.ts")),
		join: lazy(() => import("../roster/join.ts")),
	};
}

/** Test seams: a window of its own, so a suite drives the doors without a repository. */
export interface TeamDeps {
	window?: TeamWindow;
	/** Test seam: the repository identity the member window opens under, instead of asking git. */
	repo?: StoreRepo;
	/** Test seam: whether this directory is a git repository, instead of asking git. */
	hasGit?: (ctx: ExtensionContext) => Promise<boolean>;
	/** Called when a round tool is withdrawn from the active list, so the entry can close the page. */
	onWithdraw?: () => Promise<void>;
}

/** What the entry wires into the other halves: activation and the one team-mode gate. */
export interface MemberRegistration {
	activate(ctx: ExtensionContext): Promise<void>;
	teamGate: TeamGate;
}

export function registerMember(pi: ExtensionAPI, deps: TeamDeps = {}): MemberRegistration {
	// Its own enable name, and the only gate this entry has: with `team` off, a session still holds and
	// lands cards, and with `board` off, this still answers who is here (#1182).
	if (!isExtensionEnabled("team")) {
		return {
			activate: async () => {},
			teamGate: async () => "Not on the team: the team extension is off.",
		};
	}
	const deferred = createDeferred();
	const session =
		deps.window ?? teamWindowFor(pi, { defer: deferred, ...(deps.repo === undefined ? {} : { repo: deps.repo }) });
	// The model's tool list follows the repository and team mode: reconcile it at every run boundary
	// from the live set, never from a cached flag. A join activates immediately through `activate`;
	// a successful leave reconciles immediately through `sync`, so no round tool outlives the join.
	const hasGit =
		deps.hasGit ??
		(async (ctx: ExtensionContext): Promise<boolean> => {
			const { teamGitRefusal } = await import("../board/open.ts");
			return (await teamGitRefusal(pi, ctx.cwd)) === undefined;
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
	const tools = createMemberTools(pi, {
		hasGit,
		joined: async (ctx) => (await teamGate(ctx)) === undefined,
		...(deps.onWithdraw === undefined ? {} : { onWithdraw: deps.onWithdraw }),
	});
	// One register for the tool and the command: a round's claim and `/team join` are two doors to the
	// same team, and the command is a request over `pi.events` because it cannot call a tool.
	const register = createRegister(pi);
	// The other way out of the same team, on the same transport: `/team leave` is a command, so it
	// cannot call the bus's own unregister either.
	const leave = createUnregister(pi);
	/** The bar's redraw: a join or a leave changes who the round draws, and the page is told. */
	const announce = async (): Promise<void> => {
		emitFooterRefresh(pi);
	};
	const peerOffer = createPeerOffer({
		session,
		busLoaded: () => busLoaded(pi),
	});
	pi.on("session_start", async (_event, ctx) => {
		await tools.sync(ctx);
		peerOffer.reset();
	});
	pi.on("session_tree", async (_event, ctx) => {
		await tools.sync(ctx);
	});
	pi.on("before_agent_start", async (_event, ctx) => {
		await tools.sync(ctx);
		await peerOffer.offer(ctx).catch(() => undefined);
	});
	registerCommands(pi, session, {
		team: register,
		leave,
		announce,
		activate: tools.activate,
		sync: tools.sync,
		teamGate,
		defer: deferred,
	});
	return { activate: tools.activate, teamGate };
}
