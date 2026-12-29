/**
 * The seam the cards half hands the mail half: the reads only a store, a roster and a lease can answer.
 *
 * `team`'s tool publishes `state` — the seat's four sections — and it answers from `leadFacts`, which is
 * the cards' module. The mail area may not import it (an area imports `lib/` or
 * its own area), so the entry's wiring passes the function in (`TeamDoors`, declared in the mail half's
 * `bus-types.ts`) and this module builds it once, where the session and the record already are.
 *
 * Two shapes, because the gates decide what a build holds rather than whether the tool exists: a build
 * with the cards off still publishes `state`, and the sentence it answers with names the switch instead
 * of failing as if the tool were broken.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { BoardSession } from "../card/session.ts";
import { busLoaded, createDeliver } from "../session/client.ts";
import { actorOf } from "../card/session.ts";
import type { BoardDeferred } from "../deferred.ts";
import type { TeamDoors } from "../mail/bus-types.ts";
import type { SeatReadDetails } from "../tool/wire.ts";

/** Why `state` cannot answer here: the cards are the half that is off, and `pi config` is where it is on. */
const CARDS_OFF =
	"the cards are off in this build — `state` reads them. Turn the `team` extension on with `pi config`.";

/**
 * The doors for a build with the cards half closed.
 *
 * A refusal rather than a missing verb: a model that met "unknown action" would read the surface as
 * broken, and the fact is one setting away from working.
 */
export function closedDoors(): TeamDoors {
	return {
		state: async () => {
			const { toolError } = await import("@gavin-hu/pi-bytefly/lib/host/tool-result.ts");
			const details: SeatReadDetails = { action: "state", me: { id: "", label: "team" }, error: CARDS_OFF };
			return toolError<SeatReadDetails>(CARDS_OFF, details);
		},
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
		if (!busLoaded(pi)) return;
		try {
			const [{ membershipAt }, { runDispatch }, { refileParkedAsk }, { buildRound }, actor] = await Promise.all([
				defer.join.get(),
				import("../dispatch/dispatch.ts"),
				import("../dispatch/role-ask.ts"),
				import("../board/round.ts"),
				session.who(ctx, ctx.cwd).then(actorOf),
			]);
			const membership = await membershipAt(session, ctx).catch(() => undefined);
			if (membership?.kind !== "member") return;
			await runDispatch({
				store: async () => {
					const store = await session.store(ctx.cwd);
					return {
						dir: store.dir,
						lockDir: () => store.lockDir(),
						perOwner: store.config().wip.perOwner,
					};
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
			const { readState } = await input.defer.stateRead.get();
			return readState(
				{ runtime: input.session, ctx, me: actorOf(await input.session.who(ctx, ctx.cwd)) },
				{ load: () => input.defer.leadContext.get() },
			);
		},
	};
}
