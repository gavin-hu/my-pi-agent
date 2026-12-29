/**
 * What a board call works on, as far as its methods go.
 *
 * A leaf that reaches no deferred record: the board's rules and read modules name this face without
 * importing `session.ts`, so typing the deferred registry cannot close a cycle through them. The
 * concrete session adds the deferred record in `session.ts`.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Card } from "../board/card.ts";
import type { Verification } from "../board/verification.ts";
import type { SessionName, TeamStanding } from "../roster/who.ts";
import type { RosterSession } from "../session/roster.ts";
import type { TeamRead } from "../session/roster-read.ts";
import type { HolderFact } from "./answer.ts";
import type { BoardStore, MutateResult } from "./door.ts";

/** What a tool, a page, and a round need from the session, without any of them owning it. */
export interface BoardSessionBase {
	/**
	 * The board for `cwd`'s repository.
	 *
	 * Opened once and kept, unless the open failed: a rejection is dropped so the next call
	 * asks again, the rule `lib/lazy.ts` states for a load it owns.
	 */
	store(cwd: string): Promise<BoardStore>;
	/**
	 * The name this session wears, and the id a card keeps, from its own bus record.
	 *
	 * `name` comes off `details.team` on the row and is absent when nobody took one — a session's
	 * name is a fact of its record since #1099, so this reads no store and no config: the take that
	 * decided it happened at a door, and every surface learns the same word from here.
	 *
	 * The record looked at is two rows, the id's first: the one this session id names, and the one
	 * this *process* serves — a `/new` keeps it, so the id its cards are owned by is the row's and not
	 * the one the new transcript was handed (#915). A row from another machine is neither: its pid
	 * is a number that may coincide, so the read asks which machine wrote it.
	 *
	 * Read rather than remembered, because a join is not this session's event alone: a name can
	 * arrive through `/team join`, through the bus's own `register` or a `/resume`, and a name cached
	 * at `session_start` would miss all of them.
	 */
	who(ctx: ExtensionContext, cwd: string): Promise<SessionName>;
	/** The clock, so a test drives a deadline instead of waiting on one. */
	now(): number;
	/** Remember a fresh `card verify` run for this card/actor/root until `present`/`review` consumes it. */
	rememberVerification(key: string, verification: Verification): void;
	/** Consume the remembered run for this key, or nothing when it was never run or already used. */
	takeVerification(key: string): Verification | undefined;
	/**
	 * Take the board's rules' baseline: the one call `session_start` makes, and the reason it makes it.
	 *
	 * `stale-rule.ts` measures the digest of its own sources as it evaluates, so *when* it is first
	 * imported is the whole fact: a session that loads it at its start holds the rule it started with,
	 * where one that waited for the first write would hold whatever the tree had become by then — a
	 * tree that moved before the write reading as unchanged (#1172). A failure is not remembered, so a
	 * start that could not take it is the next turn's to ask again.
	 */
	primeRules(): Promise<void>;
	/**
	 * The board's rules against the ones this process holds, as a write would meet them.
	 *
	 * The sentence a board write would refuse with, or `undefined` when the rules this process holds
	 * are the ones on disk. One call for the two surfaces that must not disagree — the turn's clause
	 * and the write's refusal — and the seam is the same one: `BoardSessionOptions.fingerprint`.
	 */
	rules(): Promise<string | undefined>;
	/**
	 * Where this repository's session bus files its records.
	 *
	 * A path, not a dependency: the board reads those files when they are there and
	 * behaves exactly as before when they are not, which is what keeps the page working
	 * with `session-bus` unloaded. Resolved once per working directory, and asked again
	 * when the store it needs failed, because a failure is no more this cache's to keep.
	 */
	busDir(cwd: string): Promise<string>;
	/**
	 * Every session the bus has recorded for this repository, or `undefined` when it has
	 * never recorded one here — read as data, so the board works with `session-bus`
	 * unloaded.
	 *
	 * One method rather than a `busDir` call at each reader: `who` asks it for a label, the
	 * join asks it whether the bus still holds this session, the rollup folds the owners a
	 * bus has no record of, and `/team` prints who is here — so the directory is built in
	 * one place and every caller renders the same answer. Never cached: a heartbeat is ten
	 * seconds old at most, and a caller polls on its own clock.
	 *
	 * A `busDir` that fails is not swallowed here; the caller that cannot report a failure
	 * is the caller that catches it.
	 */
	roster(cwd: string): Promise<RosterSession[] | undefined>;
	/**
	 * The roster with this machine named, so `foreign` means another machine and a pid is this one's.
	 *
	 * {@link roster} names no machine on purpose, because most callers ask about *names* — and a caller
	 * that cannot name itself must treat every hosted row as a stranger's (`recordFacts`), which is the
	 * safe answer for a name and the wrong one for a process: no pid would ever match. Every reader that
	 * asks about a process — `who`, the join's membership, `holder` and `holderLabel` — reads through
	 * here, so none of them can answer "is this row mine?" over rows no machine vouches for.
	 */
	ownRoster(cwd: string): Promise<RosterSession[] | undefined>;
	/**
	 * The roster and the waiting queue from one pass over the bus.
	 *
	 * A page draws both, and both come from the same inboxes: the queue used to be a second walk of
	 * every inbox after the roster's own count, once a second, for as long as a tab was open. The
	 * board reads this instead of the two readers, and `roster` stays for the callers that want only
	 * the names — a note's audience, `/team`'s listing.
	 *
	 * It names this machine, because a page draws what the fact decides: the "elsewhere" chip on a
	 * foreign row, and a state whose pid half is skipped for one. A read that named no machine would
	 * draw every local row as a stranger's and hold a crashed session `live` for its whole TTL.
	 */
	bus(cwd: string): Promise<TeamRead>;
	/**
	 * What the bus says about the session holding `card`, bound to the owner it is about.
	 *
	 * The one question a board rule asks outside the card, built here because the roster is this
	 * session's: `undefined` is "cannot tell" — no bus here, or a read that failed — and a caller
	 * that cannot report that failure is the caller that catches it.
	 */
	holder(cwd: string, card: Card): Promise<HolderFact | undefined>;
	/**
	 * The name the bus shows for the holder of the card a call names, or undefined when it cannot say.
	 *
	 * The sibling of {@link holder} for the half a sentence reads: a card records the label its claim
	 * captured, and a session renamed since leaves that record holding a name nobody answers to. The
	 * roster is the one a listing maps its rows through (`liveLabelOf`), so there is no second chain,
	 * and `raw` is the caller's own spelling because the id is its argument rather than this read's.
	 *
	 * An empty name is no answer either: `heldBy` prints the id when even the record has none, and a
	 * caller handed `""` would print an empty name instead. A bus that cannot answer leaves the
	 * sentence as it is, which is why every read here is caught rather than raised.
	 */
	holderLabel(cwd: string, raw: string | undefined): Promise<string | undefined>;
	/**
	 * This repository's plan store, where a card's plan file has to live.
	 *
	 * The board records the artifact a card is executed against, so it has to answer the
	 * question `plan` answers: which directory that store is. The answer is the sibling of the
	 * board store this session resolved — one repository's state is one directory (#771) — which
	 * is the rule {@link busDirFor} states for the bus and the one that keeps a plan the tool
	 * just wrote contractible. Resolved once per working directory, with a failed resolution as
	 * unremembered as a failed store.
	 */
	planDir(cwd: string): Promise<string>;
	/**
	 * This machine's host id, from the agent directory's `presence/host.json`.
	 *
	 * The board draws which sessions are elsewhere and which machines are awake, and both questions
	 * start here: the identity names this machine, so the other machine's records are the ones that
	 * do not carry it. `undefined` is a machine no session here has joined from yet — a miss is not
	 * remembered, because the bus makes the file on its first join and a page that cached the
	 * absence would read its own records as another machine's until it restarted.
	 */
	host(): Promise<string | undefined>;
	/** Where this session stands on the team, so a claim joins and the page's line can say. */
	team: TeamStanding;
	/**
	 * What one write's lane crossing claimed or released, as a clause for the result.
	 *
	 * Here rather than in a tool because two doors cross a lane — the board's `move`, `release`,
	 * `reclaim` and `drop`, and the round's `reclaim` — and a crossing is the one write whose
	 * side effect is the bus's. `undefined` is the ordinary answer: the write stayed in its
	 * lane, the card names no paths, or nobody is listening. The rule itself is
	 * `claims.ts`'s, loaded on the first crossing so a session that never moves a card pays
	 * nothing for it.
	 */
	cross(ctx: ExtensionContext, result: MutateResult): Promise<string | undefined>;
}
