/**
 * team — the round: who is here, and who is on the team.
 *
 * `/team` prints the round the board's record already holds, `join` puts this session on the team under
 * a name, `leave` takes it off, and `<name>` prints one member. It is its own entry because it is its own
 * subject: the cards are the board's, and who is holding them is a question a session asks before it
 * holds any.
 *
 * The factory only registers. Every read the round needs is deferred behind the record below, so a
 * session that never types `/team` pays for no store, no roster and no seat.
 *
 * Load with:  pi --extension ./extensions/team
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/host/env.ts";
import { lazy } from "../../lib/host/lazy.ts";
import { createRegister, createUnregister } from "../../lib/record/session/client.ts";
import { registerCommands } from "./commands.ts";
import { type TeamDeferred, type TeamWindow, teamWindowFor } from "./window.ts";

/**
 * Every module this entry defers, behind one `lazy` each: one place, one idiom, and the record is
 * carried to the window and the doors, so a leaf loads through the same memo (#1208).
 *
 * `lazy` drops a rejection, so a failed load is asked again next turn rather than answered for the
 * process's life.
 */
function createDeferred(): TeamDeferred {
	return {
		self: lazy(() => import("../../lib/record/session/self.ts")),
		seat: lazy(() => import("../../lib/record/team/seat.ts")),
		teammate: lazy(() => import("../../lib/record/team/teammate.ts")),
		storePaths: lazy(() => import("../../lib/record/store/store-paths.ts")),
		join: lazy(() => import("../../lib/record/team/join.ts")),
		name: lazy(() => import("../../lib/record/team/name.ts")),
	};
}

/** Test seams: a window of its own, so a suite drives the doors without a repository. */
export interface TeamDeps {
	window?: TeamWindow;
}

export default function team(pi: ExtensionAPI, deps: TeamDeps = {}): void {
	// Its own enable name, and the only gate this entry has: with `team` off, a session still holds and
	// lands cards, and with `board` off, this still answers who is here (#1182).
	if (!isExtensionEnabled("team")) return;
	const deferred = createDeferred();
	const session = deps.window ?? teamWindowFor(pi, { defer: deferred });
	// One register for the tool and the command: a round's claim and `/team join` are two doors to the
	// same team, and the command is a request over `pi.events` because it cannot call a tool.
	const register = createRegister(pi);
	// The other way out of the same team, on the same transport: `/team leave` is a command, so it
	// cannot call the bus's own unregister either.
	const leave = createUnregister(pi);
	const events = lazy(() => import("../../lib/host/events.ts"));
	/** The bar's redraw: a join or a leave changes who the round draws, and the page is told. */
	const announce = async (): Promise<void> => {
		const { TEAMMATE_CHANNEL } = await events.get();
		pi.events.emit(TEAMMATE_CHANNEL, undefined);
	};
	registerCommands(pi, session, { team: register, leave, announce, defer: deferred });
}
