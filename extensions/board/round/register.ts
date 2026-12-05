/**
 * The round half of the `board` entry: the lead's view over the shared board.
 *
 * `board` owns the cards and `card` one card's life; this half owns the round a lead reads over them, and
 * the membership a session needs to be reached at all. Its one command, `/team`, prints the round the
 * board's Team tab draws without a browser, and takes the words that change this session's own
 * membership or answer a question about it: `join`, `leave`, and a member's name.
 *
 * There is no `team` tool. A handoff is `card hand`, a question is `session send kind: "ask"`, and the
 * seat is `/lead take` — two tool verbs, each on the noun that owns it, and one command a person types.
 * What is left
 * here is what a command alone can do: a person's door onto a team and the round it asks about.
 *
 * The bar's chip is no longer this entry's to tell: a name is a fact of the session's record, so the
 * footer reads the row itself (`extensions/bytefly/footer`) and a door only says that the row changed.
 *
 * A view over the cards, so it loads with `extensions/board/index.ts` and not on its own: one entry,
 * one registration. The switch is still its own — `isExtensionEnabled("team")` reads the same name it
 * always did, so `PI_DISABLED_EXTENSIONS=team` and `doctor` keep working across the move.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../../lib/kernel/host/env.ts";
import {
	createRegister,
	createUnregister,
	type Register,
	type Unregister,
} from "../../../lib/shared/session/client.ts";
import { lazy } from "../../../lib/kernel/core/lazy.ts";
import { type BoardSession, openBoardSession } from "../domain/session.ts";
import type { BoardDeferred } from "../index.ts";
import { registerCommands } from "./commands.ts";

export interface TeamDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the join, so a suite records it instead of asking a bus. */
	team?: Register;
	/** Test seam: the unregister, so a suite records it instead of asking a bus. */
	leave?: Unregister;
	/**
	 * The entry's record of deferred modules.
	 *
	 * Required, and built by `board()` before it calls here: this half runs before the cards' own gate,
	 * so the record has to outlive it — and a leaf with a fallback literal would be a second deferred
	 * site for a module the record already loads (#1208).
	 */
	defer: BoardDeferred;
}

export function registerRound(pi: ExtensionAPI, deps: TeamDeps): void {
	if (!isExtensionEnabled("team")) return;
	const session = deps.session ?? openBoardSession(pi, { defer: deps.defer });
	// One register for the tool and the command: a round's claim and `/team join` are two doors to
	// the same team, and the command is a request over `pi.events` because it cannot call a tool.
	const team = deps.team ?? createRegister(pi);
	// The other way out of the same team, on the same transport: `/team leave` is a command, so it
	// cannot call the bus's own unregister either.
	const leave = deps.leave ?? createUnregister(pi);

	/**
	 * The channel a door asks the bar to redraw on, loaded by the first door that fires.
	 *
	 * `lazy`, not a `??=` closure over the load — a rejection would be this half's for the life of the
	 * process (#1206). Its own rather than the entry's record: `registerRound` runs before
	 * `board()`'s closure exists, so the one module this half defers has no record to join.
	 */
	const events = lazy(() => import("../../../lib/kernel/host/events.ts"));
	/**
	 * Tell the bar that this session's row changed, and nothing else.
	 *
	 * No name and no id: the row is the fact, and the bar reads it back through the row that is this
	 * session's own. A command starts no turn, so a door that said nothing would leave the chip to the
	 * next tick.
	 */
	const announce = async (): Promise<void> => {
		const { TEAMMATE_CHANNEL } = await events.get();
		pi.events.emit(TEAMMATE_CHANNEL, undefined);
	};

	registerCommands(pi, session, { team, leave, announce, defer: deps.defer });
}
