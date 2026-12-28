/**
 * The seam the cards half hands the mail half: the reads only a store, a roster and a lease can answer.
 *
 * `team`'s tool publishes `state` — the seat's four sections — and it answers from `leadFacts`, which is
 * the cards' module. The mail area may not import it (an area imports `lib/` or
 * its own area), so the entry's wiring passes the function in (`TeamDoors`, declared beside the tool that
 * calls it) and this module builds it once, where the session and the record already are.
 *
 * Two shapes, because the gates decide what a build holds rather than whether the tool exists: a build
 * with the cards off still publishes `state`, and the sentence it answers with names the switch instead
 * of failing as if the tool were broken.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BoardSession } from "./card/session.ts";
import { createDeliver } from "./session/client.ts";
import { actorOf } from "./card/session.ts";
import { type BoardDeferred, moduleOf } from "./deferred.ts";
import { formatStillOn, leaveBlockers } from "./member/leave.ts";
import type { TeamDoors } from "./mail/tools.ts";
import { TEAM_TOOL } from "./names.ts";

/** Why `state` cannot answer here: the cards are the half that is off, and `pi config` is where it is on. */
const CARDS_OFF =
	"the cards are off in this build — `state` reads them. Turn the `team` extension on with `pi config`.";

/** The same for a name: `team.names` and the retirements are the two records only the cards read. */
const NAMES_OFF =
	"the cards are off in this build — a name comes from `team.names`, which they hold. Turn the `team` extension on with `pi config`.";

/**
 * The doors for a build with the cards half closed.
 *
 * A refusal rather than a missing verb: a model that met "unknown action" would read the surface as
 * broken, and the fact is one setting away from working.
 */
export function closedDoors(): TeamDoors {
	return {
		state: async () => (await import("./card/answer.ts")).refusal("state", { id: "", label: TEAM_TOOL }, CARDS_OFF),
		name: async () => ({ kind: "refused", error: NAMES_OFF }),
		// The cards are off, so neither the seat nor a card's record exists to hold a session here.
		blockers: async () => undefined,
	};
}

/**
 * One swallowed dispatch trigger for the hooks the round and mail wires call: a pass never costs a
 * write, a send or a turn, and only a team member on a loaded bus dispatches.
 */
export function createDispatchTrigger(
	pi: ExtensionAPI,
	session: BoardSession,
	defer: BoardDeferred,
): (ctx: ExtensionContext, actingBusy: boolean) => Promise<void> {
	const deliver = createDeliver(pi);
	return async (ctx, actingBusy) => {
		if (!pi.getAllTools().some((tool) => tool.name === TEAM_TOOL)) return;
		try {
			const [{ membershipAt }, { runDispatch }, { refileParkedAsk }, { buildRound }, actor] = await Promise.all([
				moduleOf<typeof import("./roster/join.ts")>(defer.join),
				import("./dispatch/dispatch.ts"),
				import("./dispatch/role-ask.ts"),
				import("./board/round.ts"),
				session.who(ctx, ctx.cwd).then(actorOf),
			]);
			const membership = await membershipAt(session, ctx).catch(() => undefined);
			if (membership?.kind !== "member") return;
			await runDispatch({
				store: async () => {
					const store = await session.store(ctx.cwd);
					return { dir: store.dir, lockDir: () => store.lockDir() };
				},
				cards: async () => (await (await session.store(ctx.cwd)).scan()).cards,
				roster: () => session.ownRoster(ctx.cwd),
				who: async () => ({
					...(actor.id === undefined ? {} : { id: actor.id }),
					label: actor.label,
				}),
				now: () => session.now(),
				roundOf: (cards, now) => {
					const round = buildRound(cards, now);
					return { ready: round.ready, unreviewed: round.unreviewed };
				},
				send: async (notice) => {
					const sent = await deliver.send(ctx, { kind: "event", ...notice });
					return sent.ok && sent.delivered.length > 0;
				},
				refileAsk: refileParkedAsk,
				actingBusy,
				...(actor.id === undefined ? {} : { actingId: actor.id }),
			});
		} catch {
			// A pass that cannot read or write the ledger leaves the next event to try again.
		}
	};
}

/**
 * The doors over a live cards half: `state` reads the seat the turn line is drawn from.
 *
 * One `readState`, so the line a seated session reads every turn and the door it can ask cannot
 * describe one round two ways — and the module is deferred, because a session that never asks pays
 * nothing for it.
 */
export function roundDoors(input: { session: BoardSession; defer: BoardDeferred; pi: ExtensionAPI }): TeamDoors {
	const trigger = createDispatchTrigger(input.pi, input.session, input.defer);
	return {
		afterSend: (ctx) => trigger(ctx, true),
		state: async (ctx) => {
			const { readState } = await moduleOf<typeof import("./state-read.ts")>(input.defer.stateRead);
			return readState(
				{ runtime: input.session, ctx, me: actorOf(await input.session.who(ctx, ctx.cwd)) },
				{ load: () => moduleOf<typeof import("./lead-context.ts")>(input.defer.leadContext) },
			);
		},
		/**
		 * The name a join or a rename may take, decided by the same take `/team join` runs.
		 *
		 * Three sets, one session: the project's stated list, the names live records wear and the ones a
		 * person retired. `stated` is the one difference between this door and a person's — a person
		 * typing is the authority for a word this session would otherwise invent.
		 */
		name: async (ctx, wanted) => {
			const [{ namePool }, { takeName }] = await Promise.all([
				moduleOf<typeof import("./roster/join.ts")>(input.defer.join),
				moduleOf<typeof import("./roster/name.ts")>(input.defer.teammate),
			]);
			// What this session actually wears: a session with no teammate name has no name to keep. The
			// display label would hand over the id's tail, and the stated door would keep that tail as if the
			// project had chosen it. The id is the session's own row, so its own name is not a rival and an
			// older claim on a contested name still wins.
			const who = await input.session.who(ctx, ctx.cwd);
			const pool = await namePool(input.session, ctx.cwd, who.name);
			return takeName({
				...pool,
				...(who.id === undefined ? {} : { id: who.id }),
				stated: true,
				...(wanted === undefined ? {} : { wanted }),
			});
		},
		/**
		 * What still holds this session on the round, in `/team leave`'s one sentence: the seat and every
		 * open card it owns. One body with the command's door (`member/leave.ts`), so the two refuse a held
		 * card or seat in the same words and by the same rule.
		 */
		blockers: async (ctx) => {
			const name = await input.session.who(ctx, ctx.cwd);
			const blockers = await leaveBlockers({ session: input.session, cwd: ctx.cwd, name, door: "team" });
			return blockers.length === 0 ? undefined : formatStillOn(blockers);
		},
	};
}
