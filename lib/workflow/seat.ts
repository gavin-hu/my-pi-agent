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

// The shape is the floor's — an actor is what a card records, so `board/contract.ts` states one
// beside `Actor` — and a page reads it there rather than through a rule module's copy of it.
export { pageActor, SEAT_ID_PREFIX } from "../board/contract.ts";
