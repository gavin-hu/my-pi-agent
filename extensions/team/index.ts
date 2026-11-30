/**
 * team — the lead's round over the shared board.
 *
 * `board` owns the cards; `team` owns the lead's round over them. `assign` records a session that
 * is already running as the card's owner and then sends it a handoff — dispatch cannot start a
 * peer's turn, and the page and the docs say so — `offer` broadcasts one to whoever is
 * free, and `ask` puts a question to one peer. The three are the verbs that reach another
 * session; a card's own state is `board`'s. Its one command, `/team`, prints the round the
 * board's Team tab draws without a browser, and takes the three words that change this session's
 * own membership or answer a question about it: `join`, `exit`, and `who`.
 *
 * Either extension works without the other: `board` is the work list, and `team` is
 * the lead's half of it. The factory only registers; the store opens on first use, so a
 * session that never works a card writes nothing and binds nothing.
 *
 * Load with:  pi --extension ./extensions/team --extension ./extensions/session-bus
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/env.ts";
import type { TeammateEvent } from "../../lib/events.ts";
import { createTeamJoin, createTeamLeave, type TeamJoin, type TeamLeave } from "../../lib/session-tool.ts";
import { TEAM_TOOL } from "../../lib/tool-names.ts";
import type { MemberTools } from "../../lib/workflow/join.ts";
import { type BoardSession, openBoardSession } from "../../lib/workflow/session.ts";
import { registerCommands } from "./commands.ts";
import { registerTools } from "./tools.ts";

export interface TeamDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the join, so a suite records it instead of asking a bus. */
	team?: TeamJoin;
	/** Test seam: the leave, so a suite records it instead of asking a bus. */
	leave?: TeamLeave;
}

export default function team(pi: ExtensionAPI, deps: TeamDeps = {}): void {
	if (!isExtensionEnabled("team")) return;
	const session = deps.session ?? openBoardSession(pi);
	// One join for the tool and the command: a round's claim and `/team join` are two doors to
	// the same team, and the command is a request over `pi.events` because it cannot call a tool.
	const team = deps.team ?? createTeamJoin(pi);
	// The other way out of the same team, on the same transport: `/team exit` is a command, so it
	// cannot call the bus's own leave either.
	const leave = deps.leave ?? createTeamLeave(pi);

	/**
	 * The model's tool list, as the team's own question: `team` is offered while this session is on
	 * the team, and never otherwise — `solo` is false because there is nothing to hand over with no
	 * bus, which is the one place this differs from `board`. `lib/workflow/join.ts` is outside this
	 * entry's static graph and loads on the first turn that asks, because `test/dependencies.test.ts`
	 * holds what an entry pays at load.
	 */
	let memberModule: Promise<typeof import("../../lib/workflow/join.ts")> | undefined;
	let memberTools: MemberTools | undefined;
	/**
	 * The name this session was last announced as, so neither a turn nor a door repeats it.
	 *
	 * The bar holds one string and asks it every frame: an announcement of the same name would make a
	 * footer re-render for nothing. A door records through it too, so the next turn does not repeat
	 * what a join or an exit has already said.
	 */
	let announced: { id: string; name?: string } | undefined;
	/** The channel module, loaded on the first announcement and never at registration. */
	let eventsModule: Promise<typeof import("../../lib/events.ts")> | undefined;
	const announceTeammate = async (event: TeammateEvent): Promise<void> => {
		const { TEAMMATE_CHANNEL } = await (eventsModule ??= import("../../lib/events.ts"));
		pi.events.emit(TEAMMATE_CHANNEL, event);
	};
	/**
	 * The team's word for this transcript, as the bar is told it: the event, or nothing when this
	 * layer cannot state one.
	 *
	 * The name is the slot's, so the team is the only layer that can answer it (card #1057): the bus
	 * has an address and Pi has a title, and a footer that drew either as a teammate would be reading
	 * one layer's word as another's. A store that will not open, or a read that throws, is `undefined`
	 * rather than a clear: a caller announces nothing instead of taking down a chip the session may
	 * still have earned.
	 */
	const teammateFacts = async (ctx: ExtensionContext, on: boolean): Promise<TeammateEvent | undefined> => {
		const id = ctx.sessionManager.getSessionId();
		// No record is no slot: a session the bus does not hold has no name to draw.
		if (!on) return { id };
		let store: Awaited<ReturnType<typeof session.store>>;
		try {
			store = await session.store(ctx.cwd);
		} catch {
			return undefined;
		}
		// Best-effort **on purpose**, and not the same swallow as `who`'s or `slotTarget`'s (card #1059):
		// this feeds the footer's chip, which is derived state. `who` naming a session over a board it
		// cannot read, or `assign` leaving an owner unresolved, writes a fact somebody is owed mail for;
		// a turn that failed here would take a working session down with a chip. So a read that throws
		// announces nothing rather than failing the turn, and the store's own open above is the other
		// half of the same rule.
		const { readStandings, slotNameOf } = await import("../../lib/workflow/standing.ts");
		const { standings } = await readStandings(store.dir).catch(() => ({ standings: [] }));
		// The id is the whole answer here: a holder with no id is one this turn cannot prove it is, so the
		// empty label matches nothing and the footer keeps what it had.
		const name = slotNameOf(standings, { id, label: "" });
		return name === undefined ? { id } : { id, name };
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
	const offerTools = async (ctx: ExtensionContext): Promise<void> => {
		const module = await (memberModule ??= import("../../lib/workflow/join.ts"));
		memberTools ??= module.createMemberTools(pi, session, [TEAM_TOOL], { solo: false });
		await announceIfChanged(ctx, await memberTools.sync(ctx));
	};

	// The doors are given the same announce a turn uses, so `/team join` and `/team exit` reach the
	// bar themselves: a command starts no turn, and a chip that waited for one would be the bug.
	registerTools(pi, session, { team });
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
