/**
 * team — the lead's round over the shared board.
 *
 * `board` owns the cards and `card` one card's life; `team` owns the round a lead reads over them, and
 * the membership a session needs to be reached at all. Its one command, `/team`, prints the round the
 * board's Team tab draws without a browser, and takes the words that change this session's own
 * membership or answer a question about it: `join`, `exit`, and `who`.
 *
 * There is no `team` tool. A handoff is `card hand`, a question is `session send kind: "ask"`, and the
 * seat is `board seat` — three verbs of two nouns, each on the tool that owns the noun. What is left
 * here is what a command alone can do: a person's door onto a team and the round it asks about.
 *
 * Load with:  pi --extension ./extensions/team --extension ./extensions/session-bus
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/host/env.ts";
import type { TeammateEvent } from "../../lib/host/events.ts";
import { createRegister, createUnregister, type Register, type Unregister } from "../../lib/session/client.ts";
import { type BoardSession, openBoardSession } from "../../lib/workflow/session.ts";
import { registerCommands } from "./commands.ts";

export interface TeamDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the join, so a suite records it instead of asking a bus. */
	team?: Register;
	/** Test seam: the unregister, so a suite records it instead of asking a bus. */
	leave?: Unregister;
}

export default function team(pi: ExtensionAPI, deps: TeamDeps = {}): void {
	if (!isExtensionEnabled("team")) return;
	const session = deps.session ?? openBoardSession(pi);
	// One register for the tool and the command: a round's claim and `/team join` are two doors to
	// the same team, and the command is a request over `pi.events` because it cannot call a tool.
	const team = deps.team ?? createRegister(pi);
	// The other way out of the same team, on the same transport: `/team leave` is a command, so it
	// cannot call the bus's own unregister either.
	const leave = deps.leave ?? createUnregister(pi);

	/**
	 * The membership read a turn makes for the bar's word, and for nothing else.
	 *
	 * `lib/workflow/join.ts` is outside this entry's static graph and loads on the first turn that asks,
	 * because `test/dependencies.test.ts` holds what an entry pays at load.
	 */
	let memberModule: Promise<typeof import("../../lib/workflow/join.ts")> | undefined;
	/**
	 * The name this session was last announced as, so neither a turn nor a door repeats it.
	 *
	 * The bar holds one string and asks it every frame: an announcement of the same name would make a
	 * footer re-render for nothing. A door records through it too, so the next turn does not repeat
	 * what a join or an exit has already said.
	 */
	let announced: { id: string; name?: string } | undefined;
	/** The channel module, loaded on the first announcement and never at registration. */
	let eventsModule: Promise<typeof import("../../lib/host/events.ts")> | undefined;
	const announceTeammate = async (event: TeammateEvent): Promise<void> => {
		const { TEAMMATE_CHANNEL } = await (eventsModule ??= import("../../lib/host/events.ts"));
		pi.events.emit(TEAMMATE_CHANNEL, event);
	};
	/**
	 * The team's word for this transcript, as the bar is told it: the event, or nothing when this
	 * layer cannot state one.
	 *
	 * The name is the team's, so the team is the only layer that can answer it (card #1057): since #1099
	 * it is on the session's own record, which is why this reads one row and no store. A read that throws
	 * is `undefined` rather than a clear: a caller announces nothing instead of taking down a chip the
	 * session may still have earned — this feeds a footer, and a chip is derived state.
	 */
	const teammateFacts = async (ctx: ExtensionContext, on: boolean): Promise<TeammateEvent | undefined> => {
		const id = ctx.sessionManager.getSessionId();
		// No record is no name: a session the bus does not hold has nothing for a bar to draw.
		if (!on) return { id };
		let me: Awaited<ReturnType<typeof session.who>>;
		try {
			me = await session.who(ctx, ctx.cwd);
		} catch {
			return undefined;
		}
		const named = me.name === undefined ? { id: me.id ?? id } : { id: me.id ?? id, name: me.name };
		return named;
	};
	/**
	 * Announce the team's word for this transcript, whatever the last one was.
	 *
	 * A door's form: a person acted once, and the bar must not wait for a turn to hear it — a join
	 * draws its chip on the frame the command returns, and an exit clears it.
	 */
	const announce = async (ctx: ExtensionContext, on: boolean): Promise<void> => {
		const facts = await teammateFacts(ctx, on);
		if (facts === undefined) return;
		announced = facts;
		await announceTeammate(facts);
	};
	/**
	 * The turn's form: one announcement per change, and silence otherwise.
	 *
	 * The bar holds one name and asks it every frame: a publisher that emitted the same name on
	 * every turn would make a footer re-render for nothing, and one that emitted nothing would leave
	 * a chip from the slot this session no longer holds.
	 */
	const announceIfChanged = async (ctx: ExtensionContext, on: boolean): Promise<void> => {
		const facts = await teammateFacts(ctx, on);
		if (facts === undefined) return;
		if (announced?.id === facts.id && announced.name === facts.name) return;
		announced = facts;
		await announceTeammate(facts);
	};
	/**
	 * The model's tool list is no longer this entry's business: `board` and `card` are offered by the
	 * extension that owns them, and a membership changes nothing about which verbs exist. What a turn
	 * does own is the bar's word for this transcript, which is a fact the bus holds and this layer
	 * reads.
	 */
	const offerTools = async (ctx: ExtensionContext): Promise<void> => {
		const gate = await (memberModule ??= import("../../lib/workflow/join.ts"));
		await announceIfChanged(ctx, await gate.onTeam(session, ctx));
	};

	// The doors are given the same announce a turn uses, so `/team join` and `/team leave` reach the
	// bar themselves: a command starts no turn, and a chip that waited for one would be the bug.
	registerCommands(pi, session, { team, leave, announce });
	// The two lifecycle points this entry did not have before the tool had an audience. Both ask the
	// bus's record, so a `/resume` needs nothing stored and a membership change shows up at once.
	pi.on("session_start", async (_event, ctx) => {
		await offerTools(ctx);
	});
	pi.on("before_agent_start", async (_event, ctx) => {
		await offerTools(ctx);
	});
}
