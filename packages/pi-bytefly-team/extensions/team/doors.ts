/**
 * The seam the cards half hands the mail half: the reads only a store, a roster and a lease can answer.
 *
 * `team`'s tool publishes `state` — the seat's four sections — and it answers from `leadFacts`, which is
 * the cards' module. The mail area may not import it (`test/layering.test.ts`: an area imports `lib/` or
 * its own area), so the entry's wiring passes the function in (`TeamDoors`, declared beside the tool that
 * calls it) and this module builds it once, where the session and the record already are.
 *
 * Two shapes, because the gates decide what a build holds rather than whether the tool exists: a build
 * with the cards off still publishes `state`, and the sentence it answers with names the switch instead
 * of failing as if the tool were broken.
 */

import type { BoardSession } from "./card/session.ts";
import { actorOf } from "./card/session.ts";
import type { BoardDeferred } from "./round.ts";
import type { TeamDoors } from "./mail/tools.ts";
import { TEAM_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";

/** Why `state` cannot answer here: the cards are the half that is off, and `/bytefly` is where it is on. */
const CARDS_OFF = "the cards are off in this build — `state` reads them. Turn the `team` extension on in `/bytefly`.";

/** The same for a name: `team.teammates` and the retirements are the two records only the cards read. */
const NAMES_OFF =
	"the cards are off in this build — a name comes from `team.teammates`, which they hold. Turn the `team` extension on in `/bytefly`.";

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
	};
}

/**
 * The doors over a live cards half: `state` reads the seat the turn line is drawn from.
 *
 * One `readState`, so the line a seated session reads every turn and the door it can ask cannot
 * describe one round two ways — and the module is deferred, because a session that never asks pays
 * nothing for it.
 */
export function roundDoors(input: { session: BoardSession; defer: BoardDeferred }): TeamDoors {
	return {
		state: async (ctx) => {
			const { readState } = await input.defer.stateRead.get();
			return readState(
				{ runtime: input.session, ctx, me: actorOf(await input.session.who(ctx, ctx.cwd)) },
				{ load: input.defer.leadContext.get },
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
			const [{ namePool }, { takeName }] = await Promise.all([input.defer.join.get(), input.defer.name.get()]);
			// What this session already wears, so a join that names nothing keeps it rather than drawing a second.
			const mine = actorOf(await input.session.who(ctx, ctx.cwd)).label;
			const pool = await namePool(input.session, ctx.cwd, mine);
			return takeName({ ...pool, stated: true, ...(wanted === undefined ? {} : { wanted }) });
		},
	};
}
