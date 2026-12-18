/**
 * What a board call works on, and who it writes as.
 *
 * One store per working directory, opened on first use and kept for the session:
 * a tool call is frequent and the repository lookup shells out to git, so the
 * answer is remembered per `cwd`. A failed open is not: one bad read must not
 * outlive the call that hit it, so the next call asks again. The identity is the
 * same pair a card records — the session id Pi knows, and the name the team
 * addresses it by — so the id is what keeps a card held across a rename and across a
 * transcript reset, and the name is read from the bus record where it is. The record is
 * read as *this process's* too: a `/new` keeps it, so the id its cards are owned by is
 * the one the row carries and not the one the new transcript was handed.
 *
 * One session per *host*, not one per extension: Pi loads `board` and `team` with
 * separate module caches, so two sessions would mean the name one door writes is
 * invisible to every write the other makes, and one session would name its own cards
 * two ways.
 *
 * The store and its cache live in this closure, not in a module variable: Pi loads
 * each extension with an isolated module cache, so module state would be one copy
 * per extension and none of them the same one.
 */

import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { PLANS_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import type { HostIdentity } from "@gavin-hu/pi-bytefly/lib/record/session/hosts.ts";
import { readHostIdentity } from "@gavin-hu/pi-bytefly/lib/record/session/hosts.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { presenceOf } from "../roster/who.ts";
import type { TeamRead } from "@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts";
import type { BoardDeferred } from "../round.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Claims } from "./claims.ts";
import { type SessionName, type TeamStanding, type TeamState, whoAt } from "../roster/who.ts";
import { liveLabelOf } from "../round/round-text.ts";
import type { HolderFact } from "./answer.ts";
import { type BoardStore, type MutateResult, openBoard, openRound, primeRuleGuard, staleRuleOn } from "./door.ts";

/**
 * What a session is called, and how a line says where it stands on the team.
 *
 * The shapes and the two bodies that read them live in `extensions/team/roster/who.ts` since #1553, because the
 * round prints the same words and the two entries may not import each other; they are re-exported here
 * so every board caller keeps one import site.
 */
export {
	actorOf,
	type SessionName,
	stateOfRecord,
	type TeamStanding,
	type TeamState,
	wordOf,
} from "../roster/who.ts";

/** What a tool, a page, and a round need from the session, without any of them owning it. */
export interface BoardSession {
	/**
	 * The entry's one record of deferred modules.
	 *
	 * Carried on the session because every door already holds it: a leaf loads through the memo the
	 * factory built, so a module two files of this entry used to load is loaded once (#1276).
	 */
	defer: BoardDeferred;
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

/** Test seams and the one place a caller may redirect the store. */
export interface BoardSessionOptions {
	/**
	 * The entry's record of deferred modules, handed in by the factory that built it.
	 *
	 * Required rather than defaulted: a record built here would be a second loader for a module the
	 * entry already records, which is the second site the rule refuses.
	 */
	defer: BoardDeferred;
	now?: () => number;
	agentDir?: string;
	/**
	 * Test seam: the store open itself, so a suite can fail one and watch the next call ask
	 * again. The product supplies nothing, and `store` is the only caller.
	 */
	open?: (cwd: string) => Promise<BoardStore>;
	/** Test seam: the bus a lane crossing writes to, so a suite records it without a bus. */
	claims?: Claims;
	/**
	 * Test seam: the digest of the board's rule files as they are on disk now.
	 *
	 * The one seam the guard has. It is carried into every store this session opens, so the write's
	 * refusal and the turn's clause answer from one function rather than two, and a case that stands
	 * where a tree moved says so once. The product supplies nothing.
	 */
	fingerprint?: () => string | undefined;
	/** Test seam: the process whose bus record this session serves, so a suite drives a `/new`. */
	pid?: number;
	/** Test seam: the repository identity the board and bus open under, instead of asking git. */
	repo?: StoreRepo;
}

/**
 * Where this repository's round files its records.
 *
 * Answered by `lib/record/team/open.ts`, which is the one body that asks the identity: the bus's
 * records are a directory of the round's root, and a second derivation here would make the root's
 * layout load-bearing for the roster. The wrapper that lived here took the board store's directory
 * for the same answer, which is why a footer could not read a roster without opening a board
 * session.
 */

/**
 * The key one host's session is kept under.
 *
 * `Symbol.for` is the global registry, so the copy of this module in `board`'s cache
 * and the copy in `team`'s agree on the key — a plain `Symbol()` would be two keys on
 * one host, which is the drift this reuse exists to stop.
 */
const SESSION_KEY = Symbol.for("@gavin-hu/my-pi-agent/board-session");

/** A host with this module's key on it. */
type BoardHost = ExtensionAPI & { [SESSION_KEY]?: BoardSession };

/**
 * One load per key, remembered once it has settled — a rejection is not.
 *
 * A keyed cache is what the three stores below need: two callers on one directory share one
 * promise, so the second call neither opens a second store nor shells out to git again. What
 * must not be shared is a failure — a config read or the agent directory can fail once and
 * answer the next time — so the entry is dropped in its rejection handler, and `lib/lazy.ts`
 * is the same rule for a load with no key.
 */
function rememberLoad<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
	const cached = cache.get(key);
	if (cached !== undefined) return cached;
	const pending = Promise.resolve()
		.then(load)
		.catch((error: unknown) => {
			// The entry is this attempt's: a key is only written when absent, so dropping it
			// cannot drop a newer attempt.
			cache.delete(key);
			throw error;
		});
	cache.set(key, pending);
	return pending;
}

/**
 * The session around one host, built on the first call and shared after it.
 *
 * `board` and `team` both work on the same store and must name a write as the same
 * session, so the first caller's options are the ones built: a second extension joins
 * the session that exists rather than opening a second one beside it.
 */
export function openBoardSession(pi: ExtensionAPI, options: BoardSessionOptions): BoardSession {
	const host = pi as BoardHost;
	const shared = host[SESSION_KEY];
	if (shared !== undefined) return shared;
	const stores = new Map<string, Promise<BoardStore>>();
	// Filed by the cwd rather than the root, unlike the stores above: a bus directory and a plan
	// directory are repository identity (`dirname(store.dir)`), so one repository's two roots answer
	// one directory — only a store's `root()` moves with the worktree.
	const busDirs = new Map<string, Promise<string>>();
	const planDirs = new Map<string, Promise<string>>();
	/** This machine's identity, once one is there to read: a miss is asked again, not remembered. */
	let identity: Promise<HostIdentity | undefined> | undefined;
	let standing: TeamState | undefined;
	const agentDir = options.agentDir;
	/** The real open, unless a suite supplied one: the store a call works on. */
	const open =
		options.open ??
		((cwd: string) =>
			openBoard(pi, cwd, {
				defer: options.defer,
				...(agentDir === undefined ? {} : { agentDir }),
				...(options.fingerprint === undefined ? {} : { fingerprint: options.fingerprint }),
				...(options.repo === undefined ? {} : { repo: options.repo }),
			}));
	const session: BoardSession = {
		defer: options.defer,
		store(cwd) {
			// Keyed by the effective root, not the cwd: entering or leaving a worktree moves
			// `PI_WORKTREE_ROOT`, and `worktreeRoot()` stops answering once the path is gone, so this
			// key follows the exit by itself. Opening under the session cwd pinned the worktree's root
			// for the session's life, and the close after an exit read git in a directory that was gone.
			return rememberLoad(stores, resolveEffectiveCwd(cwd), () => open(cwd));
		},
		async who(ctx, cwd) {
			// The seams this entry already holds: the host's own answer about this session (deferred, so a
			// session that never asks pays nothing), this machine's roster, the store's directory, and the
			// two records a name and a seat come from. One body in `lib/` answers for both entries.
			return whoAt(
				{
					sessionId: async (context) => (await options.defer.self.get()).sessionIdOf(context),
					ownRoster: (dir) => session.ownRoster(dir),
					storeDir: async (dir) => (await session.store(dir)).dir,
					seatStanding: async (dir, holder) => (await options.defer.seatLease.get()).seatStanding(dir, holder),
					teammateName: async (details) =>
						(await options.defer.teammate.get()).teammateOf(details as Readonly<Record<string, unknown>> | undefined)
							?.name,
					...(options.pid === undefined ? {} : { pid: options.pid }),
				},
				ctx,
				cwd,
			);
		},
		now: options.now ?? Date.now,
		primeRules: async () => {
			await primeRuleGuard();
		},
		rules: () => staleRuleOn(options.fingerprint),
		busDir(cwd) {
			// The bus's location is the round's root, which is the store's — asked through the one module of
			// this entry that defers the open, so two `import()`s cannot read a half-initialised namespace
			// (#1193). It is not the store itself: a store that cannot open must not cost a session its
			// roster.
			return rememberLoad(busDirs, cwd, async () => {
				const repo = options.repo === undefined ? {} : { repo: options.repo };
				return (await openRound(pi, cwd, agentDir ?? getAgentDir(), repo)).dir;
			});
		},
		async roster(cwd) {
			// Loaded where it is read, like every other read here: a static import of the record
			// reader put the bus's file layer in this entry's registration graph (#1286).
			const { readRoster } = await import("@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts");
			return readRoster(await session.busDir(cwd));
		},
		async ownRoster(cwd) {
			const { readRoster } = await import("@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts");
			return readRoster(await session.busDir(cwd), { host: await session.host() });
		},
		async bus(cwd) {
			const { readTeam } = await import("@gavin-hu/pi-bytefly/lib/record/session/roster-read.ts");
			return readTeam(await session.busDir(cwd), { host: await session.host() });
		},
		async holder(cwd, card) {
			const owner = card.owner;
			if (owner === undefined) return undefined;
			// A bus that cannot be read is not a session that stopped, so the answer stays a question.
			// Read with this machine named: a card's owner is judged by its process when the row is ours.
			const roster = await session.ownRoster(cwd).catch(() => undefined);
			const state = presenceOf(roster, owner, session.now());
			return state === undefined ? undefined : { owner, state };
		},
		async holderLabel(cwd, raw) {
			const id = raw === undefined ? undefined : normalizeCardId(raw);
			if (id === undefined) return undefined;
			const card = await (await session.store(cwd)).read(id).catch(() => undefined);
			const owner = card?.owner;
			if (owner === undefined) return undefined;
			// The name a live row carries is a process question too: a dead local holder is not live.
			const roster = await session.ownRoster(cwd).catch(() => undefined);
			const label = roster === undefined ? owner.label : liveLabelOf(owner, roster);
			return label === "" ? undefined : label;
		},
		async host() {
			const found = await (identity ??= readHostIdentity(agentDir ?? getAgentDir()));
			if (found === undefined) identity = undefined;
			return found?.id;
		},
		planDir(cwd) {
			return rememberLoad(planDirs, cwd, () =>
				session.store(cwd).then((store) => join(dirname(store.dir), PLANS_DIR_NAME)),
			);
		},
		cross: (ctx, result) =>
			options.defer.claims
				.get()
				.then((module) => module.holdPaths(options.claims ?? module.busClaims(pi), ctx, result)),
		team: {
			last: () => standing,
			record: (result) => {
				standing = result;
			},
		},
	};
	host[SESSION_KEY] = session;
	return session;
}
