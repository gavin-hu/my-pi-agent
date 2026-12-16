/**
 * A board in a temp repository: a fake host, an agent directory, a working
 * directory, and the session a call or a page works as.
 *
 * The tool's suites and the page's suites need the same fixture — the same store, the
 * same session id and label — because a card claimed in one has to be the card the
 * other sees. Two copies of it are how the two suites drift onto different sessions
 * and quietly test different boards.
 *
 * Temp directories are the caller's to clean up: `boardHarness` takes a `track`
 * function, so each suite flushes them with the tracker it already owns.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { type BoardDeferred, registerRound as board } from "@gavin-hu/pi-bytefly-team/extensions/team/round.ts";
import { registerTools } from "@gavin-hu/pi-bytefly-team/extensions/team/tools.ts";
import type { BoardDetails } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import { SHARED_CONFIG_FILE } from "@gavin-hu/pi-bytefly/lib/host/config.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { Claims } from "@gavin-hu/pi-bytefly-team/extensions/team/card/claims.ts";
import { DEFAULT_BOARD_CONFIG } from "@gavin-hu/pi-bytefly-team/extensions/team/card/config.ts";
import { MAX_WIP } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import {
	NO_ID_REFUSAL,
	refusalLine,
	seatHolderOf,
	takeSeat,
} from "@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts";
import {
	actorOf,
	type BoardSession,
	openBoardSession,
	wordOf,
} from "@gavin-hu/pi-bytefly-team/extensions/team/card/session.ts";
import { personActor } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import type { VerifyRun } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import { fakeCtx } from "./context.ts";
import { tempDir, withEnv } from "./env.ts";
import { writeJoinedRecord } from "./bus.ts";
import { createFakePi, type FakePiOptions } from "./fakes.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";

/** What a suite may vary about the board it is given. */
export interface BoardHarnessOptions {
	/** A working directory to reuse, so two harnesses share one board. */
	cwd?: string;
	/** An agent directory to reuse, for the same reason. */
	agentDir?: string;
	/** The session this board is worked as. */
	sessionId?: string;
	/** Pi's title for it; omitted, the session id, so two sessions on one board are still two words. */
	sessionName?: string;
	/**
	 * Who answers this board's pen, written to the project document.
	 *
	 * `lead` by default, because a fixture seats a session in order to make it act — sign, land, decide —
	 * and the real default (`person`) would refuse every one of those. A case about the person's pen
	 * states `person` and reads the refusal.
	 */
	authority?: "person" | "lead";
	/**
	 * The names the fixture states as its team, written to `<cwd>/.pi/bytefly.json`.
	 *
	 * A suite that takes a name goes through the whole read path — the file, `readTeamConfig`, the
	 * store's cache — rather than handing `createStore` a list. The default is the session's own
	 * address, so a suite whose session holds no slot is drawn by its address. A case about the
	 * draw states the free name it wants the session to take.
	 */
	teammates?: readonly string[];
	/**
	 * Whether the fixture states a project document at all.
	 *
	 * `false` leaves the directory bare, which is what a case about a command writing the file
	 * for the first time needs; the default states the team, so a sign can land.
	 */
	project?: boolean;
	/** The clock every call sees. */
	now?: number;
	/**
	 * The branch the session's `ctx` reports, so a case can dress the session's mode.
	 *
	 * `lead` mode rides a custom entry on the branch (`lib/mode-state.ts`), and `who()` reads it to
	 * answer `Actor.seat` — so a case about the seat has to hand in the branch a real session would.
	 * Defaults to today's empty branch, so no existing case changes answer.
	 */
	branch?: unknown[];
	/**
	 * A clock that moves, for a case about the moment a record carries: `now` is one reading for the
	 * whole case, and a spot-check's run is exactly the work that makes the two differ.
	 */
	clock?: () => number;
	/** The suite's temp tracker, so a directory this creates is cleaned up. */
	track?: <T extends string | undefined>(dir: T) => T;
	/**
	 * The process this session is worked from, for a case about a transcript reset.
	 *
	 * A `/new` keeps the bus record the process serves, so a session with a new id is only named by
	 * the row it left if the row's pid is the one it runs as (#915). Defaults to the real process.
	 */
	pid?: number;
	/**
	 * The `serve` section the project document states, beside the team.
	 *
	 * The page's tab is `serve.autoOpen`, so a case about a page that opens none states it here
	 * rather than writing a second document over the fixture's team.
	 */
	serve?: Record<string, unknown>;
	/** Override `exec`, for a case whose directory is a real repository. */
	exec?: FakePiOptions["exec"];
	/**
	 * The tools this session has active, for a case about a mode that narrows them.
	 *
	 * A mode is judged by what it leaves: the runtime's filter reads the active list, so a case about
	 * a seat that works needs the tools a worker would have. Absent, the host has none.
	 */
	active?: FakePiOptions["active"];
	/** Test seam: the bus a lane crossing writes to, so a suite records it without a bus. */
	claims?: Claims;
	/**
	 * Test seam: the digest of the board's rule files as they are on disk now.
	 *
	 * The guard's one seam, and it is the session's: a case that stands where a tree moved passes one
	 * here and *both* halves answer it — the write's refusal and the turn's clause (#1173).
	 */
	fingerprint?: () => string | undefined;
	/**
	 * Test seam: the run a spot-check makes.
	 *
	 * A contract names a command, so the tool's `review` runs one: this answers without starting a
	 * process, and a case about the run passes its own.
	 */
	verify?: VerifyRun;
}

/** Pi's title for a harnessed session, which names nothing since #1099: a name is taken, not derived. */
function sessionNameOf(options: BoardHarnessOptions): string {
	return options.sessionName ?? options.sessionId ?? "s-lead";
}

/** One board: the host, its session runtime, and the context a call is made with. */
export function boardHarness(options: BoardHarnessOptions = {}) {
	const track = options.track ?? ((dir) => dir);
	const agentDir = options.agentDir ?? track(tempDir("pi-agent-"));
	const cwd = options.cwd ?? track(tempDir("pi-repo-"));
	const now = options.now ?? 50_000;
	// Written before the session opens its store, because the settings are read once, when it
	// does. The fixture states the team it wants rather than leaving it to the loader's default
	// roster, so an actor is the name the case chose and not a name the default happened to give.
	if (options.project !== false) {
		const mine = shortId(options.sessionId ?? "s-lead");
		mkdirSync(join(cwd, CONFIG_DIR_NAME), { recursive: true });
		writeFileSync(
			join(cwd, CONFIG_DIR_NAME, SHARED_CONFIG_FILE),
			JSON.stringify({
				team: {
					names: options.teammates ?? [mine],
					// An unattended board by default, because a fixture seats a session to make it *act*: the
					// person's pen is the real default and a case about it says so (#1133).
					wip: { perOwner: MAX_WIP },
					pen: { authority: options.authority ?? "lead" },
				},
				...(options.serve === undefined ? {} : { serve: options.serve }),
			}),
		);
	}
	// No git answers by default, so the directory keys on itself: the fallback every
	// non-repository session takes, and one less subprocess per case. A case that needs a
	// repository (a move to done records its commit) passes `exec`.
	const fake = createFakePi({
		exec: options.exec ?? (async () => ({ stdout: "", stderr: "", code: 1 })),
		...(options.active === undefined ? {} : { active: options.active }),
	});
	const runtime = openBoardSession(fake.pi, {
		now: options.clock ?? (() => now),
		agentDir,
		defer: stubDeferred(),
		...(options.claims === undefined ? {} : { claims: options.claims }),
		...(options.fingerprint === undefined ? {} : { fingerprint: options.fingerprint }),
		...(options.pid === undefined ? {} : { pid: options.pid }),
	});
	const { ctx, notifications } = fakeCtx({
		cwd,
		sessionId: options.sessionId ?? "s-lead",
		sessionName: sessionNameOf(options),
		...(options.branch === undefined ? {} : { branch: options.branch }),
	});
	return { fake, runtime, ctx, notifications, cwd, agentDir, now, defer: stubDeferred() };
}

/**
 * A `board` result, as the details a suite reads rather than the rendered rows.
 *
 * The tool's `execute` answers `unknown`, and this names the guarantee a suite relies on:
 * the result is the one `tools.ts` builds, so a case may read `details` off it.
 */
export interface BoardToolResult {
	content: Array<{ text: string }>;
	details: BoardDetails;
}

/**
 * The `card` tool, registered on a board of its own, and the call a suite makes. Since #1607 its
 * verbs are the collection's and a card's together.
 *
 * One owner for the wiring, because two suites that each registered the tool would be two
 * fixtures that drift — the rule `test/shared-helpers.test.ts` enforces over test files.
 */
export function boardTool(options: BoardHarnessOptions = {}) {
	const board = boardHarness(options);
	registerTools(board.fake.pi, board.runtime, { verify: options.verify ?? passingRun, defer: stubDeferred() });
	const tool = board.fake.pi.tools.get("card");
	if (!tool) throw new Error("the card tool was not registered");
	/** One call, against whichever tool's verbs the case names. */
	const call =
		(definition: unknown): BoardCaller =>
		async (args) =>
			(await (definition as RegisteredTool).execute(
				"call-1",
				args,
				undefined,
				undefined,
				board.ctx,
			)) as BoardToolResult;
	return {
		board,
		/** The collection's verbs: `list`, `add`, `sweep`, which name no id. */
		call: call(tool),
		/** A card's verbs, every one of which names an `id`. */
		callCard: call(tool),
	};
}

/** A registered tool, as the host calls it: the shape a suite needs, named once. */
interface RegisteredTool {
	execute: (id: string, args: unknown, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<unknown>;
}

/** One call to either tool, read as the details a suite asserts on. */
type BoardCaller = (args: Record<string, unknown>) => Promise<BoardToolResult>;

/**
 * A run that passed, for the suites whose subject is a gate rather than the command behind it.
 *
 * A spot-check of a card whose contract names a command runs that command: a fixture that did not
 * answer here would spawn `bun run check` from a unit test.
 */
const passingRun: VerifyRun = async () => ({ exit: 0, output: "", killed: false });

/**
 * One board with the factory registered over it, and the `tool_call` guard the host would call.
 *
 * The write gate and the plan-entry gate are questions about the *factory*, not the tool, so a
 * suite needs a board the factory is already guarding rather than one it calls the tool on. `claim`
 * decides whether the card is this session's — the default — or still in the pool, which is the
 * state a plan entry is refused in; `bus` registers a `session` tool so the board reads as a team's
 * board rather than a solo one.
 */
export async function guardedBoard(
	options: {
		/** The suite's temp tracker, so the directories this creates are cleaned up. */
		track?: <T extends string | undefined>(dir: T) => T;
		/** The branch the session reports, for a case about plan mode. */
		branch?: unknown[];
		/**
		 * Whether this session holds the seat, which is the lease and nothing on the branch (#1133).
		 *
		 * A seated case wants a member too: the office is a role over one, so the lease alone stands
		 * down at the first reconcile.
		 */
		seat?: boolean;
		/** Whether the card is claimed before the guard is taken; a pool card is unclaimed. */
		claim?: boolean;
		/** Whether a bus is loaded, which is one of the two facts that decide who the board speaks for. */
		bus?: boolean;
	} = {},
) {
	return await withEnv({ [ENV_DISABLED_EXTENSIONS]: "" }, async () => {
		const harness = boardHarness({ track: options.track, branch: options.branch });
		// Seated is a record, and a record needs a member: the office is a role over one, so a lease whose
		// holder is on no team stands down at the first reconcile (#1133).
		if (options.seat === true) await seatedHarness(harness);
		const me = actorOf(await harness.runtime.who(harness.ctx, harness.cwd));
		const store = await harness.runtime.store(harness.cwd);
		const card = await store.create(
			{ title: "A card in flight", paths: ["extensions/team/write-gate.ts"] },
			me,
			harness.now,
		);
		if (options.claim !== false) await store.mutate(card.id, { kind: "claim" }, me, harness.now);
		board(harness.fake.pi, { session: harness.runtime });
		if (options.bus === true) harness.fake.pi.tools.set("team", { name: "team" });
		const [guard] = harness.fake.pi.handlers.get("tool_call") ?? [];
		if (guard === undefined) throw new Error("the factory registered no tool_call handler");
		return {
			harness,
			card,
			call: async (toolName: string, input: unknown): Promise<{ block?: true; reason?: string } | undefined> =>
				(await guard({ toolName, input }, harness.ctx)) as { block?: true; reason?: string } | undefined,
		};
	});
}

/**
 * Take the seat in a harness's board, the way `/board` does, so a case about the mode starts seated.
 *
 * The lease is the store's, not the branch's: an entry alone narrows nothing now, so a case that
 * wants the seat writes the record it would have taken.
 */
/**
 * Make a harness a seated, joined session: the record the office is, and the membership it is a role
 * over.
 *
 * Both, because the lease is stood down for a session the bus does not hold (#1133): a case that took
 * only the record would be a lead whose first reconcile is its last.
 */
export async function seatedHarness(harness: {
	fake: ReturnType<typeof boardHarness>["fake"];
	runtime: BoardSession;
	ctx: Parameters<BoardSession["who"]>[0];
	cwd: string;
	now: number;
}): Promise<void> {
	await takeSeatFor(harness);
	harness.fake.pi.tools.set("session", { name: "session" });
	writeJoinedRecord(await harness.runtime.busDir(harness.cwd), {
		id: harness.ctx.sessionManager.getSessionId(),
		label: "team-lead",
		lastSeen: harness.now,
	});
}

export async function takeSeatFor(harness: {
	runtime: BoardSession;
	ctx: Parameters<BoardSession["who"]>[0];
	cwd: string;
	now: number;
}): Promise<void> {
	const me = await harness.runtime.who(harness.ctx, harness.cwd);
	const holder = seatHolderOf(me);
	if (holder === undefined) throw new Error(NO_ID_REFUSAL);
	const store = await harness.runtime.store(harness.cwd);
	const taken = await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: harness.now, holder });
	if (!taken.ok) throw new Error(refusalLine(taken.refusal, (id) => wordOf({ id }), harness.now));
}

/**
 * The card file the store wrote for `id`, found by reading the pile rather than by
 * rebuilding its file name: the padding is the store's, and a suite that guessed it would
 * keep passing on the day the naming changed under it.
 *
 * A suite that needs a record the gates never write — a card closed outside them — is
 * pointed at its file by this. The pile is found rather than spelled: a board is filed under
 * `repos/<id>/board/` now and was `<agent-dir>/board/<key>/` before, and a suite that pinned
 * either spelling would fail on the day the store moved — which is exactly this card.
 */
export function cardFile(agentDir: string, id: string): string {
	const pile = join(agentDir, "repos");
	const found = readdirSync(pile, { recursive: true, encoding: "utf8" })
		.filter((name) => name.endsWith(".json"))
		.find((name) => (JSON.parse(readFileSync(join(pile, name), "utf8")) as { id?: string }).id === id);
	if (found === undefined) throw new Error(`no card file for #${id} under ${pile}`);
	return join(pile, found);
}

/**
 * A store that answers only what a seat asks, for a session that keeps no cards.
 *
 * The mode's own store is the subject of no case here — the lease is a temp directory — so this
 * answers the four questions `reconcile` asks and refuses every write, which is what a session on
 * a stub board would get anyway.
 */
function seatStore(dir: string, lockDir: string): BoardStore {
	const refuse = (): never => {
		throw new Error("a seat-only stub writes no card");
	};
	return {
		dir,
		key: "stub",
		lockDir: () => lockDir,
		config: () => DEFAULT_BOARD_CONFIG,
		ensure: async () => {},
		list: async () => [],
		scan: async () => ({ cards: [], skipped: [], bytes: 0 }),
		archived: async () => ({ cards: [], skipped: [] }),
		archivedCount: async () => 0,
		read: async () => undefined,
		create: refuse,
		mutate: refuse,
		skipped: async () => [],
		where: () => dir,
		root: () => dir,
		name: () => "stub",
	};
}

/**
 * A session that never touches the disk: every read throws, so a factory that opens
 * one at registration fails the test that boots it rather than passing quietly.
 *
 * `board` is the one exception a case about the seat needs: the lease is a file, so a session
 * that is to hold one is handed a directory to hold it in. Everything else still throws.
 */
export function stubSession(options: { board?: { dir: string; lockDir: string }; now?: number } = {}): BoardSession {
	const store = options.board === undefined ? undefined : seatStore(options.board.dir, options.board.lockDir);
	return {
		defer: stubDeferred(),
		store: () => {
			if (store === undefined) throw new Error("the factory must not open a store");
			return Promise.resolve(store);
		},
		who: async () => ({ name: "billing-lead", address: "billing-lead" }),
		now: () => options.now ?? 0,
		// The two a stub answers rather than refuses, because they are asked at a start and at a turn rather
		// than at registration: a board of stubs holds no rules, so a start has no baseline to take and a
		// turn has nothing to say. Everything else still throws.
		primeRules: async () => {},
		rules: async () => undefined,
		// No identity: a stub answers for a machine that never joined a bus.
		host: async () => undefined,
		busDir: async () => {
			throw new Error("the factory must not read the bus");
		},
		roster: async () => {
			throw new Error("the factory must not read the bus");
		},
		ownRoster: async () => {
			throw new Error("a stub names no machine: override `ownRoster`, not `roster`, for a membership case");
		},
		bus: async () => {
			throw new Error("the factory must not read the bus");
		},
		holder: async () => {
			throw new Error("the factory must not read the bus");
		},
		holderLabel: async () => {
			throw new Error("the factory must not read the bus");
		},
		planDir: async () => {
			throw new Error("the factory must not read the plan store");
		},
		team: { last: () => undefined, record: () => {} },
		cross: async () => {
			throw new Error("the factory must not cross a lane");
		},
	};
}

/**
 * The entry's record of deferred modules, for a suite that drives one leaf alone.
 *
 * The record is the factory's, so a case that calls `registerTools`, `registerCommands`,
 * `createBoardPage` or `registerRound` itself has to hand in the same shape (#1208). The literals
 * live here rather than in a production leaf: a fallback in a leaf would be a second deferred site
 * for a module the record already loads, which is the property the card holds.
 */
export function stubDeferred(): BoardDeferred {
	return {
		archive: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/archive.ts")),
		boardContext: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/board-context.ts")),
		claims: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/claims.ts")),
		dispatch: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/dispatch.ts")),
		ended: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/ended.ts")),
		enterGate: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/enter-gate.ts")),
		join: lazy(() => import("../../packages/pi-bytefly-team/extensions/team/roster/join.ts")),
		landing: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/landing.ts")),
		leadContext: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/lead-context.ts")),
		listing: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/listing.ts")),
		modeState: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts")),
		name: lazy(() => import("../../packages/pi-bytefly-team/extensions/team/roster/name.ts")),
		notice: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/notice.ts")),
		notices: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/notices.ts")),
		policy: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/policy.ts")),
		proof: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/proof.ts")),
		runtime: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/runtime.ts")),
		seatLease: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/seat-text.ts")),
		self: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")),
		staleNote: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/stale-note.ts")),
		stateRead: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/state-read.ts")),
		storePaths: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts")),
		teammate: lazy(() => import("../../packages/pi-bytefly-team/extensions/team/roster/name.ts")),
		writeGate: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/write-gate.ts")),
		writes: lazy(() => import("@gavin-hu/pi-bytefly-team/extensions/team/card/writes.ts")),
	};
}

/**
 * The person's signature, written through the store: the pen a suite with no keyboard can reach.
 *
 * `/board sign` is this one op with `personActor()` as the actor, so a fixture that needs a
 * signed card says so here rather than growing a second copy of the artifact it carries.
 */
export async function signAsPerson(
	store: BoardStore,
	id: string,
	kind: "approve" | "review" = "approve",
	at = 0,
): Promise<Awaited<ReturnType<BoardStore["mutate"]>>> {
	const record = (await store.read(id))?.planPath;
	const artifact = record === undefined ? {} : { artifact: { record } };
	return store.mutate(id, { kind, ...(kind === "approve" ? artifact : {}) }, personActor(), at);
}
