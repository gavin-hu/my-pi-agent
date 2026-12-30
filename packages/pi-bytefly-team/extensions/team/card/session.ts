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
 * One session per *host*, not one per caller: Pi loads each entry with an isolated module
 * cache, so two sessions would mean the name one door writes is invisible to every write the
 * other makes, and one session would name its own cards two ways.
 *
 * The store and its cache live in this closure, not in a module variable: Pi loads
 * each extension with an isolated module cache, so module state would be one copy
 * per extension and none of them the same one.
 */

import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { PLANS_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/plans/paths.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import type { HostIdentity } from "../session/hosts.ts";
import type { Verification } from "../board/verification.ts";
import { readHostIdentity } from "../session/hosts.ts";
import { presenceOf } from "../roster/who.ts";
import type { BoardDeferred } from "../deferred.ts";
import { normalizeCardId } from "../board/card.ts";
import type { Claims } from "./claims.ts";
import { type TeamState, whoAt } from "../roster/who.ts";
import { liveLabelOf } from "../roster/round-text.ts";
import type { BoardStore } from "./door.ts";
import type { BoardSessionBase } from "./session-base.ts";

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
export interface BoardSession extends BoardSessionBase {
	/**
	 * The entry's one record of deferred modules.
	 *
	 * Carried on the session because every door already holds it: a leaf loads through the memo the
	 * factory built, so a module two files of this entry used to load is loaded once (#1276).
	 */
	defer: BoardDeferred;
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
 * Answered by `extensions/team/board/open.ts`, which is the one body that asks the identity: the bus's
 * records are a directory of the round's root, and a second derivation here would make the root's
 * layout load-bearing for the roster. The wrapper that lived here took the board store's directory
 * for the same answer, which is why a footer could not read a roster without opening a board
 * session.
 */

/**
 * The key one host's session is kept under.
 *
 * `Symbol.for` is the global registry, so copies of this module across the host's caches
 * agree on the key — a plain `Symbol()` would be two keys on one host, which is the
 * drift this reuse exists to stop.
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
 * The `card` tool and the team's doors both work on the same store and must name a write as the
 * same session, so the first caller's options are the ones built: a second caller joins the
 * session that exists rather than opening a second one beside it.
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
	/** Fresh `card verify` runs, keyed by card/actor/root, consumed by `present` or `review`. */
	const verifications = new Map<string, Verification>();
	/** The real open, unless a suite supplied one: the store a call works on. */
	const open =
		options.open ??
		(async (cwd: string) => {
			const { openBoard } = await options.defer.door.get();
			return openBoard(pi, cwd, {
				...(agentDir === undefined ? {} : { agentDir }),
				...(options.fingerprint === undefined ? {} : { fingerprint: options.fingerprint }),
				...(options.repo === undefined ? {} : { repo: options.repo }),
			});
		});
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
					now: () => options.now?.() ?? Date.now(),
					...(options.pid === undefined ? {} : { pid: options.pid }),
				},
				ctx,
				cwd,
			);
		},
		now: options.now ?? Date.now,
		rememberVerification(key, verification) {
			verifications.set(key, verification);
		},
		takeVerification(key) {
			const run = verifications.get(key);
			verifications.delete(key);
			return run;
		},
		primeRules: async () => {
			const { primeRuleGuard } = await options.defer.door.get();
			await primeRuleGuard();
		},
		rules: async () => (await options.defer.door.get()).staleRuleOn(options.fingerprint),
		busDir(cwd) {
			// The bus's location is the round's root, which is the store's — asked through the one module of
			// this entry that defers the open, so two `import()`s cannot read a half-initialised namespace
			// (#1193). It is not the store itself: a store that cannot open must not cost a session its
			// roster.
			return rememberLoad(busDirs, cwd, async () => {
				const repo = options.repo === undefined ? {} : { repo: options.repo };
				const { openRound } = await options.defer.door.get();
				return (await openRound(pi, cwd, agentDir ?? getAgentDir(), repo)).dir;
			});
		},
		async roster(cwd) {
			// Loaded where it is read, like every other read here: a static import of the record
			// reader put the bus's file layer in this entry's registration graph (#1286).
			const { readRoster } = await import("../session/roster-read.ts");
			return readRoster(await session.busDir(cwd));
		},
		async ownRoster(cwd) {
			const { readRoster } = await import("../session/roster-read.ts");
			return readRoster(await session.busDir(cwd), { host: await session.host() });
		},
		async bus(cwd) {
			const { readTeam } = await import("../session/roster-read.ts");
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
