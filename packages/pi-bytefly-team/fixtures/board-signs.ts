/**
 * The two sign suites' fixture: one board, the two sessions that act on it, and the bus a sign sends on.
 *
 * `signs.test.ts` proves what a sign records and what it tells the other side; `verify.test.ts`
 * proves the run a spot-check makes. Both need the same card in `execute` and the same recorded
 * bus, so the fixture is one file rather than two that drift — the rule
 * `test/shared-helpers.test.ts` holds for test files as well.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { registerTools } from "@gavin-hu/pi-bytefly-team/extensions/team/tools.ts";
import type { BoardDetails } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { Deliver, SendInput } from "@gavin-hu/pi-bytefly-team/extensions/team/session/client.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import type { Claims } from "@gavin-hu/pi-bytefly-team/extensions/team/card/claims.ts";
import type { VerifyOutcome, VerifyRun } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import { boardHarness } from "./board.ts";
import { writeBusRecord } from "../../../test/helpers/bus.ts";
import { tempDir } from "../../../test/helpers/env.ts";
import type { FakePiOptions } from "../../../test/helpers/fakes.ts";
import { boardResultText } from "../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import { stubDeferred } from "./board.ts";

const temps = makeTempTracker();
export const NOW = 50_000;
export const LEAD_ID = "s-lead";
/** The name a signSession with that id joins under, which is the label the board signs with. */
export const LEAD = shortId(LEAD_ID);

/** The board tool's dependency seam, as `registerTools` takes it. */
type BoardDeps = Omit<NonNullable<Parameters<typeof registerTools>[2]>, "defer">;

/** The peer that claims the bench's card, and the name its card records. */
export const PEER_ID = "s-peer";
export const PEER = shortId(PEER_ID);

/** One message the tool sent, which is what a case asks about. */
export type Sent = SendInput;

/** The signBus, recorded: what a sign sent, or the sentence a signBus that cannot answer gives. */
export function signBus(options: { sent?: Sent[]; fail?: string; delivered?: string } = {}): Deliver {
	return {
		async send(_ctx, input) {
			if (options.fail !== undefined) return { ok: false, error: options.fail };
			options.sent?.push(input);
			// A signBus answers with the labels it wrote for, not with what it was addressed by — the ids —
			// which is the fact a sign reports back to its caller.
			return { ok: true, delivered: [options.delivered ?? shortId(input.to)], failed: [] };
		},
		peers: async () => undefined,
	};
}

/** One live record on this repository's signBus, as a join writes it. */
export async function onBus(
	who: Session,
	record: { id: string; label: string; watching?: { armed: boolean; wake: boolean } },
	lastSeen = NOW,
): Promise<void> {
	writeBusRecord(await who.board.runtime.busDir(who.board.ctx.cwd), { lastSeen, ...record });
}

/** What a bench may shape besides the tool's seams: the git answers of the directory it sits in. */
interface BenchOptions {
	/** The git answers, for a case whose directory stands for a checkout with a worktree. */
	exec?: FakePiOptions["exec"];
	/** The directory the two sessions' cwd names, when a case is about where the work is. */
	cwd?: string;
	/** A clock that moves, for a case about the moment a sign records — a run that outlives its start. */
	clock?: () => number;
	/** A store the case wraps, so a write that cannot land can be a fixture rather than a mock. */
	wrapStore?: (store: BoardStore) => BoardStore;
	/** The names the project states as its team. */
	teammates?: readonly string[];
	/** The bus a lane crossing writes to, so a sign's approval is recorded without a bus. */
	claims?: Claims;
}

/** One repository, its agent directory, and the two sessions that act on one board. */
export function bench(deps: BoardDeps = {}, options: BenchOptions = {}): { lead: Session; peer: Session } {
	const cwd = options.cwd ?? temps.track(tempDir("pi-repo-"));
	const agentDir = temps.track(tempDir("pi-agent-"));
	return {
		lead: signSession({
			cwd,
			agentDir,
			sessionId: LEAD_ID,
			deps,
			...(options.exec === undefined ? {} : { exec: options.exec }),
			...(options.clock === undefined ? {} : { clock: options.clock }),
			...(options.wrapStore === undefined ? {} : { wrapStore: options.wrapStore }),
			...(options.teammates === undefined ? {} : { teammates: options.teammates }),
			...(options.claims === undefined ? {} : { claims: options.claims }),
		}),
		peer: signSession({
			cwd,
			agentDir,
			sessionId: "s-peer",
			deps,
			...(options.exec === undefined ? {} : { exec: options.exec }),
			...(options.clock === undefined ? {} : { clock: options.clock }),
			...(options.wrapStore === undefined ? {} : { wrapStore: options.wrapStore }),
			...(options.teammates === undefined ? {} : { teammates: options.teammates }),
			...(options.claims === undefined ? {} : { claims: options.claims }),
		}),
	};
}

/** One signSession on the bench's board, and the one action call a case needs. */
export function signSession(options: {
	cwd: string;
	agentDir: string;
	sessionId: string;
	deps?: BoardDeps;
	exec?: FakePiOptions["exec"];
	clock?: () => number;
	/** A store the case wraps — a record that cannot be written is one of these. */
	wrapStore?: (store: BoardStore) => BoardStore;
	/** The names the project states as its team. */
	teammates?: readonly string[];
	/** The bus a lane crossing writes to, so a sign's approval is recorded without a bus. */
	claims?: Claims;
}) {
	const { deps, clock, wrapStore, ...rest } = options;
	const board = boardHarness({ ...rest, now: NOW, ...(clock === undefined ? {} : { clock }) });
	const runtime =
		wrapStore === undefined
			? board.runtime
			: { ...board.runtime, store: async (cwd: string) => wrapStore(await board.runtime.store(cwd)) };
	// A contract names a command, so the tool runs one: this seam answers without starting a
	// process, and a case about the run passes its own `verify` over it.
	registerTools(board.fake.pi, runtime, { verify: runner(), ...deps, defer: stubDeferred() });
	const tool = board.fake.pi.tools.get("card");
	const cardTool = board.fake.pi.tools.get("card");
	if (!tool) throw new Error("the card tool was not registered");
	if (!cardTool) throw new Error("the card tool was not registered");
	/** One call against whichever tool's verbs the case names. */
	const call = (definition: typeof tool) => async (args: Record<string, unknown>) =>
		(await definition.execute("call-1", args, undefined, undefined, board.ctx)) as {
			content: Array<{ text: string }>;
			details: BoardDetails;
			isError?: boolean;
		};
	return {
		board,
		/** `board`'s five verbs: read, state, add, seat, archive. */
		call: call(tool),
		/** `card`'s fifteen, every one of which names an `id`. */
		callCard: call(cardTool),
	};
}

export type Session = ReturnType<typeof signSession>;

/** A plan file in this repository's store, which is the only path `contract` takes. */
export async function boardPlan(who: Session): Promise<string> {
	const dir = await who.board.runtime.planDir(who.board.ctx.cwd);
	mkdirSync(dir, { recursive: true });
	const path = join(dir, "one.md");
	writeFileSync(path, "# One\n");
	return path;
}

/**
 * The person's sign, through the store: the pen a bench with no command door still has to reach.
 *
 * The tool presents and the keyboard signs, so a fixture that needs a *signed* card writes this one
 * write as the person — the same op `/board sign` makes.
 */
export async function seal(who: Session, id = "1", sign: "approve" | "review" = "approve", at = NOW): Promise<Card> {
	const store = await who.board.runtime.store(who.board.ctx.cwd);
	const { personActor } = await import("@gavin-hu/pi-bytefly/lib/record/board/sign.ts");
	const card = await store.read(id);
	const artifact = card?.planPath === undefined ? {} : { artifact: { record: card.planPath } };
	const signed = await store.mutate(id, { kind: sign, ...(sign === "approve" ? artifact : {}) }, personActor(), at);
	if (!signed.ok) throw new Error(signed.error);
	return signed.card;
}

/** A card claimed by the peer, its contract written — the state a sign acts on. */
export async function claimedWithContract(who: { lead: Session; peer: Session }): Promise<void> {
	await who.peer.call({ action: "add", title: "One" });
	await who.peer.callCard({ action: "take", id: "1" });
	await who.peer.callCard({
		action: "contract",
		id: "1",
		path: await boardPlan(who.peer),
		goal: "g",
		acceptance: "a",
		scopeOut: "s",
		verify: "bun run check",
	});
}

/**
 * Fail the case on a refused setup call, so no case passes on a card another case left behind.
 */
export async function agreed(call: ReturnType<Session["call"]>): Promise<void> {
	const result = await call;
	if (result.isError) throw new Error(boardResultText(result));
}

/**
 * A run seam that answers `outcome` and records every command it was asked to run, and where.
 *
 * `cwds` is the tree half: a spot-check runs one command per sign, so a case that proves which tree
 * it proved reads the directory the seam was handed.
 */
export function runner(outcome: Partial<VerifyOutcome> = {}): VerifyRun & { ran: string[]; cwds: string[] } {
	const ran: string[] = [];
	const cwds: string[] = [];
	const call = async (command: string, cwd: string): Promise<VerifyOutcome> => {
		ran.push(command);
		cwds.push(cwd);
		return { exit: 0, output: "", killed: false, ...outcome };
	};
	return Object.assign(call, { ran, cwds });
}

/** The temp tracker the suites that use this fixture flush: one per file, as `bun:test` wants. */
export function flushFixture(): void {
	temps.flush();
}
