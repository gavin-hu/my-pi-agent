/**
 * The window the round works on: the cards this repository holds, who is here, and who this session is.
 *
 * A read window, not the board's store: `/team` reads cards and the roster and writes one name, so it
 * never opens the board's write door and never touches its lock. Two entries may not import each other,
 * so everything it needs from the repository it derives from `lib/` — the directory, the card pile, the
 * plan digest a card's gate is read from, the roster and the seat — exactly as the board's store does.
 *
 * The reads it pays for are deferred behind the entry's own record: a session that never types `/team`
 * loads none of them, and the shapes here are structural so the board's session fits the same
 * interfaces wherever a function takes one.
 *
 * One window per entry, built on first call: the per-directory caches live in this closure, never at
 * module scope, because Pi evaluates a module once per entry (the rule `test/boundaries.test.ts` names).
 */

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { Card } from "../../lib/record/board/card.ts";
import type { TeamConfig } from "../../lib/record/board/settings.ts";
import { resolveEffectiveCwd } from "../../lib/host/env.ts";
import type { Lazy } from "../../lib/host/lazy.ts";
import type { HostIdentity } from "../../lib/record/session/hosts.ts";
import type { RosterSession } from "../../lib/record/session/roster.ts";
import { repoKeyFor } from "../../lib/record/store/repo-key.ts";
import type { SeatStanding } from "../../lib/record/board/contract.ts";
import { type SessionName, type TeamStanding, type TeamState, whoAt } from "../../lib/record/team/who.ts";

/**
 * The modules this entry defers, behind one `lazy` each.
 *
 * The record is built by the factory and carried into the window and the doors, so a leaf loads through
 * the same memo — a module two files used to load is loaded once.
 */
export interface TeamDeferred {
	/** The host's own answer about this session. */
	self: Lazy<{ sessionIdOf(ctx: ExtensionContext): string | undefined }>;
	/** The seat's record: the one fact a leave refusal reads. */
	seat: Lazy<{ seatStanding(dir: string, holder: { id: string } | undefined): Promise<SeatStanding | undefined> }>;
	/** The team's key on a session record. */
	teammate: Lazy<typeof import("../../lib/record/team/teammate.ts")>;
	/** The five-way directory rule, shared with every other owner of a store. */
	storePaths: Lazy<typeof import("../../lib/record/store/store-paths.ts")>;
	/** Membership: the join and the team's own answers. */
	join: Lazy<typeof import("../../lib/record/team/join.ts")>;
	/** The take: the names a join may choose from. */
	name: Lazy<typeof import("../../lib/record/team/name.ts")>;
}

/** The board's store as far as a name read is concerned: where it is, its lock, and the team's list. */
export interface TeamStore {
	/** The board's own directory. */
	readonly dir: string;
	/** The lock's directory, outside the store a sync client may replicate. */
	lockDir(): string;
	/** The team's stated names, read at the call. */
	config(): TeamConfig;
	/** Every card this repository holds, in lane order. */
	list(): Promise<Card[]>;
}

/** What the round, the join and the leave ask of this session. */
export interface TeamWindow {
	/** The entry's record of deferred modules, carried so a leaf loads through one memo. */
	defer: TeamDeferred;
	/** The board for one working directory. */
	store(cwd: string): Promise<TeamStore>;
	/** The name this session wears, the id a card keeps, and the seat it holds. */
	who(ctx: ExtensionContext, cwd: string): Promise<SessionName>;
	/** Every session the bus has recorded for this repository, or `undefined` when it recorded none. */
	roster(cwd: string): Promise<RosterSession[] | undefined>;
	/** The same, with this machine named, so a pid in a row can be judged against this process. */
	ownRoster(cwd: string): Promise<RosterSession[] | undefined>;
	/** The clock, so a test drives a deadline instead of waiting on one. */
	now(): number;
	/** Where this session stands on the team, recorded by the door that asked. */
	team: TeamStanding;
}

/** Test seams: the shape a suite drives, and the agent directory it files under. */
export interface TeamWindowOptions {
	defer: TeamDeferred;
	now?: () => number;
	agentDir?: string;
}

/**
 * Build the window over one host.
 *
 * The agent directory is read once per call that needs it and never at module scope: a suite points it
 * at a temp directory, and the product lets the host answer.
 */
export function openTeamWindow(pi: ExtensionAPI, options: TeamWindowOptions): TeamWindow {
	const stores = new Map<string, Promise<TeamStore>>();
	const busDirs = new Map<string, Promise<string>>();
	/** This machine's identity, once one is there to read: a miss is asked again, not remembered. */
	let identity: Promise<HostIdentity | undefined> | undefined;
	let standing: TeamState | undefined;
	const agentDir = (): string => options.agentDir ?? getAgentDir();
	const remember = <T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> => {
		const cached = cache.get(key);
		if (cached !== undefined) return cached;
		const pending = load().catch((error: unknown) => {
			cache.delete(key);
			throw error;
		});
		cache.set(key, pending);
		return pending;
	};

	const store = async (cwd: string): Promise<TeamStore> => {
		const base = resolveEffectiveCwd(cwd);
		const repo = await repoKeyFor(pi, base);
		const { repoStoreDirFor } = await options.defer.storePaths.get();
		const { BOARD_DIR_NAME, boardPaths, boardDirFor, presenceDirFor } = await import(
			"../../lib/record/board/path.ts"
		);
		const { dir, id } = await repoStoreDirFor(
			pi,
			base,
			agentDir(),
			BOARD_DIR_NAME,
			(found) => boardDirFor(agentDir(), found.key),
			{ repo },
		);
		/** The digest a card records for the plan it names, as the gate reads it. */
		const digestOf = async (planPath: string | undefined): Promise<string | undefined> => {
			if (planPath === undefined) return undefined;
			const [{ resolvePlanArg }, { planTextDigest }] = await Promise.all([
				import("../../lib/record/plans/paths.ts"),
				import("../../lib/record/plans/text.ts"),
			]);
			const file = resolvePlanArg(join(dirname(dir), "plans"), planPath);
			return readFile(file, "utf8").then(planTextDigest, () => undefined);
		};
		const { readTeamConfig } = await import("../../lib/record/board/settings.ts");
		return {
			dir,
			lockDir: () => presenceDirFor(agentDir(), id),
			config: () => readTeamConfig(repo.settingsRoot, { agentDir: agentDir() }),
			list: async () => {
				const { scanPile } = await import("../../lib/record/board/pile.ts");
				const read = await scanPile(boardPaths(dir).cards);
				// Stamped as the board's own read stamps it: a card's gate is read from the digest it
				// records of its plan, so a round computed here cannot answer a different gate.
				return Promise.all(
					read.cards.map(async (card) => {
						const digest = await digestOf(card.planPath);
						return digest === undefined ? card : { ...card, planDigest: digest };
					}),
				);
			},
		};
	};

	const busDir = (cwd: string): Promise<string> =>
		remember(busDirs, cwd, async () => {
			const { busDirForCwd } = await options.defer.storePaths.get();
			return busDirForCwd(pi, cwd, agentDir());
		});

	/** This machine's id, from the agent directory's `presence/host.json`. */
	const host = async (): Promise<string | undefined> => {
		const found = await (identity ??= import("../../lib/record/session/hosts.ts").then((module) =>
			module.readHostIdentity(agentDir()),
		));
		if (found === undefined) identity = undefined;
		return found?.id;
	};

	const window: TeamWindow = {
		defer: options.defer,
		store: (cwd) => remember(stores, resolveEffectiveCwd(cwd), () => store(cwd)),
		who: (ctx, cwd) =>
			whoAt(
				{
					sessionId: async (context) => (await options.defer.self.get()).sessionIdOf(context),
					ownRoster: (dir) => window.ownRoster(dir),
					storeDir: async (dir) => (await window.store(dir)).dir,
					seatStanding: async (dir, holder) => (await options.defer.seat.get()).seatStanding(dir, holder),
					teammateName: async (details) =>
						(await options.defer.teammate.get()).teammateOf(details as Readonly<Record<string, unknown>> | undefined)
							?.name,
				},
				ctx,
				cwd,
			),
		async roster(cwd) {
			const { readRoster } = await import("../../lib/record/session/roster-read.ts");
			return readRoster(await busDir(cwd));
		},
		async ownRoster(cwd) {
			const { readRoster } = await import("../../lib/record/session/roster-read.ts");
			return readRoster(await busDir(cwd), { host: await host() });
		},
		now: options.now ?? Date.now,
		team: {
			last: () => standing,
			record: (result) => {
				standing = result;
			},
		},
	};
	return window;
}

/** One window per host, so two doors of this entry name a session the same way. */
const WINDOW_KEY = Symbol.for("@gavin-hu/my-pi-agent/team-window");

/** A host with this module's key on it. */
type TeamHost = ExtensionAPI & { [WINDOW_KEY]?: TeamWindow };

/** The window this host already holds, or a new one. */
export function teamWindowFor(pi: ExtensionAPI, options: TeamWindowOptions): TeamWindow {
	const host = pi as TeamHost;
	const shared = host[WINDOW_KEY];
	if (shared !== undefined) return shared;
	const window = openTeamWindow(pi, options);
	host[WINDOW_KEY] = window;
	return window;
}
