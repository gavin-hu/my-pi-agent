/**
 * The round's two verb tables, re-exported from the definitions that own them.
 *
 * `card/params.ts` and `mail/params.ts` each keep one `VerbDef` per verb; the tables below are those
 * definitions' derived view, so the schema, prompt text, policy answers and stray-field table cannot
 * diverge. Base keeps the generic verb-table shape and `git`'s own table; this pack contributes
 * these tables to base policy so the tree-work question can judge their calls.
 */

import { GIT_VERBS, normalize, type Verbs } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { CARD_VERBS, type CardAction } from "../card/params.ts";
import { TEAM_VERBS, type TeamAction } from "../mail/params.ts";

export { CARD_ACTIONS, CARD_VERBS, type CardAction } from "../card/params.ts";
export { TEAM_ACTIONS, TEAM_VERBS, type TeamAction } from "../mail/params.ts";
export { normalize, verbHelp, type Verbs } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";

/** All verb tables this pack reads a peer's field against, base's `git` table included. */
export const VERBS: readonly Verbs<string>[] = [CARD_VERBS, TEAM_VERBS, GIT_VERBS];

/** Any verb this pack publishes. */
export type AnyVerb = CardAction | TeamAction;

/** Whether a value is one of the `card`'s verbs. */
export function normalizeCardAction(raw: unknown): CardAction | undefined {
	return normalize(CARD_VERBS, raw);
}

/** Whether a value is one of the `team`'s verbs. */
export function normalizeTeamAction(raw: unknown): TeamAction | undefined {
	return normalize(TEAM_VERBS, raw);
}
