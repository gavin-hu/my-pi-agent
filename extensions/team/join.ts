/**
 * The board's side of the team: what a `/board` line says about it.
 *
 * The user's surface is `/board` and `team`; the session bus is the transport under them. The board
 * joins for nobody: `/team join` puts a session on the team and `/lead take` takes the seat, so a page that
 * opened was a second door onto a decision the person had not made (#1053). What the page does instead
 * is read the team and say where the session stands — the clause below, on both of the board's lines.
 *
 * The join itself is `lib/record/workflow/join.ts`'s `joinTeam`, and the board still asks it in one place: the
 * seat's own reconcile (`index.ts`), which is what a take means. `teamLine` is the pure half — a state
 * and a name into a clause — so a suite can pin the words without a bus; `boardTeamClause` is the read.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { busLoaded } from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";
import type { TeamState } from "@gavin-hu/pi-bytefly/lib/record/team/join.ts";
import type { BoardSession } from "./card/session.ts";
import { teamPhrase } from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";

export type { TeamState } from "@gavin-hu/pi-bytefly/lib/record/team/join.ts";
export type { Register } from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";

/**
 * What the team is, as a clause for a `/board` line.
 *
 * A board with no bus still serves, so the failure is a clause and not an error: the page works,
 * and the line says there is no team to hand work over. A record that does not say whether mail
 * will reach the session prints the name alone rather than accusing it.
 *
 * `name` is the team's word for this session, handed in because the two answers disagree by design
 * (card #1059): `teamStatus` and `joinTeam` report the record's label — the address a peer sends to
 * — while this is the line a person reads, and a card records the name.
 */
export function teamLine(state: TeamState | undefined, name?: string): string {
	if (state === undefined) return "";
	const named = "label" in state && name !== undefined ? { ...state, label: name } : state;
	return ` · ${teamPhrase(named)}`;
}

/** What the read needs: the session, the door's context, the host that knows whether a bus is on, and the team module. */
export interface BoardTeamClauseInput {
	session: Pick<BoardSession, "team" | "ownRoster" | "now" | "who" | "defer">;
	ctx: ExtensionContext;
	/** Asked one question: whether the session bus is loaded at all. */
	pi: Pick<ExtensionAPI, "getAllTools">;
	/**
	 * The team module, from the entry's record through the caller that has it (#1208).
	 *
	 * Taken rather than imported: this function has one caller (`commands.ts`), and a second `import()`
	 * here would be a second deferred site for a module the record already loads.
	 */
	join: typeof import("@gavin-hu/pi-bytefly/lib/record/team/join.ts");
}

/**
 * What a `/board` line says about the team, read once for both of the board's lines.
 *
 * Three answers, and the third is the one #1053 is about. A board with no bus says nothing: it is a
 * work list before it is a team, and `/team join` cannot help there — without a bus it refuses and
 * names the switch. A session the bus holds says which team it is on and whether mail reaches it. A
 * session the bus does not hold is sent to the door, in the pair of doors `NOT_ON_TEAM` already
 * refuses a claim with.
 *
 * The read is here rather than in `commands.ts` because both lines need it, and a second copy of the
 * three answers is how one board comes to describe its team two ways. `teamStatus` and `JOIN_DOORS`
 * arrive through the caller, from the entry's record: the entry is registered on the page's own words,
 * and `lib/record/workflow/join.ts` is not in its static graph — a sentence must not put it there. The name is
 * read for the person's line and the address never drawn, which is the rule #1059 set for every line a
 * person reads.
 */
export async function boardTeamClause(input: BoardTeamClauseInput): Promise<string> {
	if (!busLoaded(input.pi)) return "";
	const { JOIN_DOORS, causeOf, teamAnswer } = input.join;
	const [{ answer, state }, me] = await Promise.all([
		teamAnswer(input.session, input.ctx),
		input.session.who(input.ctx, input.ctx.cwd),
	]);
	// The standing first, which is the answer #1053 gave: a record that would not read says so on the
	// line. Only a session with no standing behind it is sent to the door with the cause of its absence.
	if (state !== undefined) return teamLine(state, me.name);
	const cause = causeOf(answer);
	return cause === undefined ? "" : ` · not on the team — ${cause}; join with ${JOIN_DOORS}`;
}
