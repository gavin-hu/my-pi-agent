/**
 * The seat: the name the page serves as, and the actor it is shown as.
 *
 * A page outlives the session that opened it — a `/resume`, a rename, or a fresh session
 * taking the page over would otherwise change who the page says it is. So the page is a *seat*
 * rather than a session: one name for its whole life, one id derived from it, and the same
 * identity however many sessions have served it.
 *
 * That name is `team.lead` — the lead's team name, read by `config.ts` — so a page's identity and
 * the role's are one word. What makes a session the lead is the lease (`seat-lease.ts`), never a page:
 * the page is a view, served under this name and granting nothing (#1065).
 *
 * The page writes nothing, so the id decides no ownership: it is what the page's own roster and the
 * `you` chip are read against, and it keeps a page's reads the same across a handover. The label is a
 * role's — one per page, whatever session serves it — and an id is a session's; the board's tools
 * write as the session, which is why a card records the id and a page records the name.
 */

import type { Lead } from "../board/contract.ts";
import type { Actor } from "../board/contract.ts";

/** The prefix of a page's actor id, so one is never mistaken for a session id. */
export const SEAT_ID_PREFIX = "board:";

/**
 * The actor a page reads as: the lead's name, and an id derived from it.
 *
 * The name arrives already normalized: `team.lead` passes `normalizeLabel` on its way out of
 * `config.ts`, so this only derives the id — one rule for a label, in one place.
 */
export function pageActor(lead: Lead): Actor {
	return { id: `${SEAT_ID_PREFIX}${lead.toLowerCase()}`, label: lead };
}
