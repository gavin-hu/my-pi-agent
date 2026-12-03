/**
 * The round half of the `board` entry: the lead's view over the shared board.
 *
 * `board` owns the cards and `card` one card's life; this half owns the round a lead reads over them, and
 * the membership a session needs to be reached at all. Its one command, `/team`, prints the round the
 * board's Team tab draws without a browser, and takes the words that change this session's own
 * membership or answer a question about it: `join`, `leave`, and a member's name.
 *
 * There is no `team` tool. A handoff is `card hand`, a question is `session send kind: "ask"`, and the
 * seat is `board seat` — three verbs of two nouns, each on the tool that owns the noun. What is left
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
import { isExtensionEnabled } from "../../../lib/host/env.ts";
import { createRegister, createUnregister, type Register, type Unregister } from "../../../lib/session/client.ts";
import { type BoardSession, openBoardSession } from "../../../lib/workflow/session.ts";
import { registerCommands } from "./commands.ts";

export interface TeamDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the join, so a suite records it instead of asking a bus. */
	team?: Register;
	/** Test seam: the unregister, so a suite records it instead of asking a bus. */
	leave?: Unregister;
}

export function registerRound(pi: ExtensionAPI, deps: TeamDeps = {}): void {
	if (!isExtensionEnabled("team")) return;
	const session = deps.session ?? openBoardSession(pi);
	// One register for the tool and the command: a round's claim and `/team join` are two doors to
	// the same team, and the command is a request over `pi.events` because it cannot call a tool.
	const team = deps.team ?? createRegister(pi);
	// The other way out of the same team, on the same transport: `/team leave` is a command, so it
	// cannot call the bus's own unregister either.
	const leave = deps.leave ?? createUnregister(pi);

	/**
	 * The channel module, loaded when a door first asks a bar to look again.
	 *
	 * Not imported at load: `test/dependencies.test.ts` holds what an entry pays for its static graph,
	 * and a door that is never opened must not pay for the channel it would have used.
	 */
	let eventsModule: Promise<typeof import("../../../lib/host/events.ts")> | undefined;
	/**
	 * Tell the bar that this session's row changed, and nothing else.
	 *
	 * No name and no id: the row is the fact, and the bar reads it back through the row that is this
	 * session's own. A command starts no turn, so a door that said nothing would leave the chip to the
	 * next tick.
	 */
	const announce = async (): Promise<void> => {
		const { TEAMMATE_CHANNEL } = await (eventsModule ??= import("../../../lib/host/events.ts"));
		pi.events.emit(TEAMMATE_CHANNEL, undefined);
	};

	registerCommands(pi, session, { team, leave, announce });
}
