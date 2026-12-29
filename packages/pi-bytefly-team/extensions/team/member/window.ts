/**
 * The window the round works on: the cards this repository holds, who is here, and who this session is.
 *
 * A read window, not the board's store: `/team` reads cards and the roster and writes one name, so it
 * never opens the board's write door and never touches its lock. The records it reads are the board's
 * own — the pile, the root open, the roster read and this machine's host identity — reached through
 * `lazy()` loads inside this window rather than static imports, so a session that never types `/team`
 * evaluates none of them; the seat and the team's name arrive through the entry's deferred record.
 * The shapes here are structural, so the board's session fits the same interfaces wherever a
 * function takes one.
 *
 * One window per entry, built on first call: the per-directory caches live in this closure, never at
 * module scope, because Pi evaluates a module once per entry.
 */

import { dirname, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import type { TeamDeferred, TeamStore, TeamWindow } from "./window-types.ts";

export type { TeamDeferred, TeamStore, TeamWindow } from "./window-types.ts";
import { resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { HostIdentity } from "../session/hosts.ts";
import { repoKeyFor } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { type TeamState, whoAt } from "../roster/who.ts";

/** Test seams: the shape a suite drives, and the agent directory it files under. */
export interface TeamWindowOptions {
	defer: TeamDeferred;
	now?: () => number;
	agentDir?: string;
	/** Test seam: the repository identity the window opens under, instead of asking git. */
	repo?: StoreRepo;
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
	const pile = lazy(() => import("../board/pile.ts"));
	const rosterRead = lazy(() => import("../session/roster-read.ts"));
	const hosts = lazy(() => import("../session/hosts.ts"));
	const round = lazy(() => import("../card/door.ts"));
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
		const repo = options.repo ?? (await repoKeyFor(pi, base));
		const located = await (await round.get()).openRound(pi, base, agentDir(), { repo });
		const dir = located.dir;
		/** The digest a card records for the plan it names, as the gate reads it. */
		const digestOf = async (planPath: string | undefined): Promise<string | undefined> => {
			if (planPath === undefined) return undefined;
			const { planDigestAt } = await import("../card/artifact.ts");
			return planDigestAt(join(dirname(dir), "plans"), planPath);
		};
		const { readTeamConfig } = await import("../board/settings.ts");
		return {
			dir,
			lockDir: () => located.lockDir,
			config: () => readTeamConfig(repo.settingsRoot ?? repo.root, { agentDir: agentDir() }),
			list: async () => {
				const read = await (await pile.get()).scanPile(located.paths.cards);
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
			const repo = options.repo === undefined ? {} : { repo: options.repo };
			return (await (await round.get()).openRound(pi, cwd, agentDir(), repo)).dir;
		});

	/** This machine's id, from the agent directory's `presence/host.json`. */
	const host = async (): Promise<string | undefined> => {
		const found = await (identity ??= (await hosts.get()).readHostIdentity(agentDir()));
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
					now: options.now ?? Date.now,
				},
				ctx,
				cwd,
			),
		async roster(cwd) {
			return (await rosterRead.get()).readRoster(await busDir(cwd));
		},
		async ownRoster(cwd) {
			return (await rosterRead.get()).readRoster(await busDir(cwd), { host: await host() });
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
