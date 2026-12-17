/**
 * The two board tools, driven the way Pi drives them: one harness for every suite that calls them.
 *
 * The surface is two tools with one wiring, so the harness registers both and hands back a call for
 * each — `call` for `board`, whose verbs name the collection, and `callCard` for `card`, whose verbs
 * name an id. A suite picks by what it is asserting about rather than by what happens to be
 * registered, and a case cannot drift into driving the wrong surface: the field a call names (`id`
 * here, no `card` there) is the one the tool requires.
 *
 * `teammates` is the team's list: a seeded fixture lets the session draw the reviewer's name, so a
 * card's owner reads as a session; a case about a name states the list it means. `bus` declares the
 * `session` tool, which is the one way a loaded bus is known (`busLoaded`), so the default harness
 * is a solo board — a take there has no team to be on and writes as it always has.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { actorOf } from "@gavin-hu/pi-bytefly-team/extensions/team/card/session.ts";
import type { BoardDetails } from "@gavin-hu/pi-bytefly-team/extensions/team/card/answer.ts";
import type { MutateResult } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { advance } from "./board-flow.ts";
import { boardHarness, signAsPerson } from "./board.ts";
import { writeJoinedRecord } from "../../../test/helpers/bus.ts";
import { type FakeCtxOptions } from "../../../test/helpers/context.ts";
import type { FakePiOptions } from "../../../test/helpers/fakes.ts";
import { makeTempTracker } from "../../../test/helpers/git.ts";
import { registerTools } from "@gavin-hu/pi-bytefly-team/extensions/team/tools.ts";
import { stubDeferred } from "./board.ts";

/** The clock every case in these suites reads, so a stamp is comparable across them. */
export const NOW = 100_000;

/** The two sessions these suites work as, and the names their ids derive. */
export const LEAD_ID = "s-lead";
const PEER_ID = "s-peer";
export const LEAD = LEAD_ID.slice(0, 6);
export const PEER = PEER_ID.slice(0, 6);

/** The signer a seeded fixture uses, and the name every harness offers unless a case says so. */
const REVIEWER = { id: "s-reviewer", label: "reviewer" };

/** The four lines a contract case writes, and no more: the card and the plan are what varies. */
export const LINES = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };

/** What one call answered: the text a model reads, the details the renderer reads. */
interface CallResult {
	content: Array<{ text: string }>;
	details: BoardDetails;
	isError?: boolean;
}

/** A registered tool, as the host calls it: the shape a suite needs, named once. */
interface ToolLike {
	execute: (id: string, args: unknown, signal: undefined, onUpdate: undefined, ctx: unknown) => Promise<unknown>;
}

/** One call to either tool, and the shape its result is read in. */
type Caller = (args: Record<string, unknown>) => Promise<CallResult>;

/** The pen a case reaches without a keyboard: the store's answer, which a case reads as `ok`/`card`. */
type SignResult = (id: string, kind?: "approve" | "review", at?: number) => Promise<MutateResult>;

/** One registered `board` harness, with a call for each tool's verbs. */
interface ToolsHarness {
	runtime: ReturnType<typeof boardHarness>["runtime"];
	ctx: ReturnType<typeof boardHarness>["ctx"];
	/** The host, for a case about what a mode does to the tool set rather than to the board. */
	fake: ReturnType<typeof boardHarness>["fake"];
	/** `board`'s five verbs: read, state, add, seat, archive. */
	call: Caller;
	/** `card`'s fifteen, every one of which names an `id`. */
	callCard: Caller;
	/** The pen a case reaches without a keyboard: the person's two signs, at a case's own moment. */
	sign: SignResult;
	/** The registered definitions, for a case that reads a render hook or the schema they publish. */
	tool: ToolSurface;
	cardTool: ToolSurface;
}

/** A registered tool's published surface, as a registration case reads it. */
interface ToolSurface {
	name: string;
	description: string;
	promptSnippet: string;
	promptGuidelines: string[];
	annotations: Record<string, unknown>;
	executionMode: string;
	parameters: {
		required?: string[];
		properties: Record<string, { description?: string; enum?: string[] }>;
	};
	renderCall?: unknown;
	renderResult?: unknown;
}

/** What a suite says about its own board: where it lives, who signs, and whether a bus is loaded. */
interface ToolsOptions extends FakeCtxOptions {
	agentDir?: string;
	exec?: FakePiOptions["exec"];
	/** The tools this session has active, for a case about the seat's narrowing. */
	active?: FakePiOptions["active"];
	/** The names a bare join may draw; the default is the reviewer's, so a seed reads as a session. */
	teammates?: readonly string[];
	/** Whether the `session` tool is loaded, which is how the board knows it is a team's. */
	bus?: boolean;
	/** The suite's temp tracker, so the directories this creates are cleaned up with the rest. */
	track?: <T extends string | undefined>(dir: T) => T;
}

/** Both tools over one board, registered once. */
function boardTools(options: ToolsOptions = {}): ToolsHarness {
	const { agentDir, exec, active, teammates = [REVIEWER.label], bus, track, ...ctxOptions } = options;
	const board = boardHarness({ agentDir, exec, active, teammates, now: NOW, track, ...ctxOptions });
	if (bus === true) board.fake.pi.allTools = [{ name: "team" }];
	// A contract names a command, so `present` at the review gate runs one: this answers without
	// starting a process, and a case about the run passes its own.
	registerTools(board.fake.pi, board.runtime, {
		defer: stubDeferred(),
		verify: async () => ({ exit: 0, output: "", killed: false }),
	});
	// One tool since #1607: the collection's verbs and a card's are the same noun, so `call` and
	// `callCard` are two names for it and a case says which half of the surface it means.
	const cardTool = board.fake.pi.tools.get("card");
	if (!cardTool) throw new Error("the card tool was not registered");
	// The host hands a tool `(id, args, signal, onUpdate, ctx)`; a suite needs the first two and the
	// context, so the shape is named once here and every case reads one typing.
	const call =
		(tool: unknown): Caller =>
		async (args) =>
			(await (tool as ToolLike).execute("call-1", args, undefined, undefined, board.ctx)) as CallResult;
	return {
		runtime: board.runtime,
		ctx: board.ctx,
		fake: board.fake,
		call: call(cardTool),
		callCard: call(cardTool),
		sign: signWith(board.runtime, board.ctx),
		tool: cardTool as ToolSurface,
		cardTool: cardTool as ToolSurface,
	};
}

/**
 * A suite's own harness: one line, so three suites driving two tools cannot each spell the wiring.
 *
 * The tracker is the suite's, because a suite flushes its own directories; everything else is
 * {@link boardTools} with a case's own options on top.
 */
export function toolsFactory(track: ToolsOptions["track"]): (options?: ToolsOptions) => ToolsHarness {
	return (options = {}) => boardTools({ track, ...options });
}

/** A tracker, and the `afterAll` that flushes it, for a suite's own temp directories. */
export function tempTracker(): ReturnType<typeof makeTempTracker> {
	return makeTempTracker();
}

/** The pen a case reaches without a keyboard: `signAsPerson`, as the person. */
function signWith(runtime: ToolsHarness["runtime"], ctx: ToolsHarness["ctx"]): SignResult {
	return async (id, kind = "approve", at = NOW) => await signAsPerson(await runtime.store(ctx.cwd), id, kind, at);
}

/**
 * Take a card to a lane through the gates, for a case that is not about the gates.
 *
 * The tools' own calls cannot do it: approving a contract and spot-checking work are refused to the
 * session holding the card, so a fixture that reaches `done` needs a second one.
 */
export async function seed(
	harness: Pick<ToolsHarness, "runtime" | "ctx">,
	id: string,
	lane: "plan" | "execute" | "blocked" | "done",
): Promise<void> {
	const store = await harness.runtime.store(harness.ctx.cwd);
	const me = actorOf(await harness.runtime.who(harness.ctx, harness.ctx.cwd));
	// The plan is a real file in this board's plan store: a move re-checks it, so a seed naming a path
	// to nothing would be refused. One per card, because a plan is one card's — two on `one.md` collide.
	await advance(store, id, lane, { owner: me, planPath: await writePlan(harness, `${id}.md`) }, NOW);
}

/** A plan file in this board's plan store, which is what `contract` requires. */
export async function writePlan(harness: Pick<ToolsHarness, "runtime" | "ctx">, name = "one.md"): Promise<string> {
	const dir = await harness.runtime.planDir(harness.ctx.cwd);
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, "# One\n");
	return path;
}

/**
 * A session on this repository's bus, written where `readRoster` reads it — the record the round folds
 * by, and the one a take's join still holds. An empty directory is "no record" for every name.
 */
export async function joinBus(
	harness: Pick<ToolsHarness, "runtime" | "ctx">,
	id: string,
	name: string,
): Promise<string> {
	const details = { team: { name } }; // #1099: the name a join takes is the word a card is owned by
	return writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), { id, label: name, lastSeen: NOW, details });
}

/** The two tables, re-exported so a suite that walks a verb list imports one place. */
export {
	CARD_ACTIONS as CARD_VERB_NAMES,
	TEAM_ACTIONS as TEAM_VERB_NAMES,
} from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
