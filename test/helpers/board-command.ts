/**
 * The fixtures `/board`'s three suites share: the page a command opens, the two sessions it needs —
 * the lead's, which types the line, and a peer's, which holds the card — the team join it asks, a
 * real board with a plan file behind it, and the command as the host invokes it.
 *
 * Three suites read them — the words a line is parsed into (`words.test.ts`), what each word does to
 * the page (`commands.test.ts`), and the signs (`sign.test.ts`) — because a suite past its bar is
 * split, never grown, and the flags' cases need the same page and session the word cases do.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardHarness } from "./board.ts";
import { runner } from "./board-signs.ts";
import { fakeCtx } from "./context.ts";
import { createFakePi } from "./fakes.ts";
import { makeTempTracker } from "./git.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import type { JoinResult, TeamJoinInput } from "../../lib/session-tool.ts";
import type { LeaveBlocker, LeaveFacts } from "../../lib/workflow/leave.ts";
import type { RosterSession } from "../../lib/session-roster.ts";
import { BOARD_COMMAND, type LeadDoor, registerCommands } from "../../extensions/board/commands.ts";
import type { Deliver } from "../../lib/session-tool.ts";
import { personActor } from "../../lib/workflow/signs.ts";
import type { BoardStore } from "../../lib/workflow/store.ts";

/** The person at the keyboard: the one actor a sign is taken from. */
const PERSON = personActor();
import type { VerifyRun } from "../../lib/workflow/verify.ts";
import type { TeamJoin } from "../../extensions/board/join.ts";
import type { BoardPage, BoardPageStatus, PageStart } from "../../extensions/board/page.ts";

/** A page that records every call and answers with a fixed status. */
export function fakeBoardPage(): { page: BoardPage; calls: string[] } {
	const calls: string[] = [];
	const running: BoardPageStatus = {
		running: true,
		seat: "team-lead",
		port: 4812,
		url: "http://127.0.0.1:4812/?token=abc",
		repo: "my-pi-agent",
		where: "~/.pi/agent/board/k",
	};
	const served: PageStart = {
		kind: "served",
		seat: "team-lead",
		port: 4812,
		url: "http://127.0.0.1:4812/?token=abc",
		repo: "my-pi-agent",
		where: "~/.pi/agent/board/k",
	};
	let isRunning = false;
	const page: BoardPage = {
		start: async (_ctx, view) => {
			calls.push(`start ${view ?? "board"}`);
			isRunning = true;
			return served;
		},
		stop: async () => {
			calls.push("stop");
			const was = isRunning;
			isRunning = false;
			return was;
		},
		status: async () => {
			calls.push("status");
			return isRunning ? running : { running: false };
		},
		dropStale: async () => {
			calls.push("dropStale");
			return "gone";
		},
		closeAll: async () => {
			calls.push("closeAll");
		},
	};
	return { page, calls };
}

/**
 * A team join that records what it was asked, and answers with `answer`.
 *
 * It records the request rather than a label: a join asks for a watch and nothing about the
 * address, which the bus derives (card #1059). The answer's label is the address it landed on.
 */
export function fakeBoardTeam(
	answer: (wake: boolean | undefined) => JoinResult = () => ({
		ok: true,
		label: "agent-slead",
		watching: { armed: true, wake: true },
	}),
) {
	const inputs: Array<TeamJoinInput | undefined> = [];
	const team: TeamJoin = {
		join: async (_ctx, input) => {
			inputs.push(input);
			return answer(input?.wake);
		},
	};
	return { team, inputs };
}

/**
 * A session's team half: the name it writes as, the seat it serves, its standing, and the
 * bus's records as `recorded` writes them.
 *
 * The seat is held here the way the real session holds it, so a served page changes the
 * name the join asks for. The roster starts as a repository no bus has recorded, because
 * that is the state a first open is in; `recorded` puts the live record a real join would
 * have written, which is the other half of the rule the join asks.
 */
export function fakeBoardSession(name = "agent-slead"): BoardSession & {
	/** Put a live record on the bus for this session, as a join would have written it. */
	recorded(label?: string, watching?: { armed: boolean; wake: boolean }): void;
} {
	let standing: JoinResult | undefined;
	const roster: RosterSession[] = [];
	// One read for both words: this fixture names no machine (`host` below), so the roster it seeds is
	// all this session can vouch for either way.
	const readRoster = async (): Promise<RosterSession[] | undefined> => (roster.length === 0 ? undefined : roster);
	return {
		// The page's words open no store and read no clock of their own.
		store: () => {
			throw new Error("the page's words must not open a store");
		},
		planDir: async () => {
			throw new Error("the page's words must not read the plan store");
		},
		bus: async () => {
			throw new Error("the page's words must not read the bus");
		},
		busDir: async () => {
			throw new Error("the page's words must not read the bus directory");
		},
		roster: readRoster,
		ownRoster: readRoster,
		// `reclaim` is the tool's, and the one caller: no `board` word reads a holder's record.
		holder: async () => undefined,
		holderLabel: async () => undefined,
		now: () => 0,
		// A page's words name no machine: this board reads no identity.
		host: async () => undefined,
		who: async () => ({ id: "s-lead", name, address: name }),
		// No bus on this board: a crossing would be a request the page's words never make.
		cross: async () => undefined,
		team: { last: () => standing, record: (result) => void (standing = result) },
		recorded: (label = name, watching = { armed: true, wake: true }) => {
			roster.push({ id: "s-lead", label, mode: "tui", lastSeen: 0, mail: 0, watching });
		},
	};
}

/** A page with no recording, for the cases that only need the command to have one. */
export function pageWithNoRecording(): BoardPage {
	return {
		start: async () => ({ kind: "failed", reason: "not started" }),
		stop: async () => false,
		status: async () => ({ running: false }),
		dropStale: async () => "gone",
		closeAll: async () => {},
	};
}

/** A real board in a temp directory, and the command registered over it. */
/** The lead the signing board names: a name apart from the card's holder, so a gate can be signed. */
export const SIGNING_LEAD = "team-lead";

/**
 * A card taken through both gates to `execute`, with the command its contract names still unrun.
 *
 * Both command suites need it — the line a sign prints and the refusal the gate gives — so it is one
 * body here rather than the same three writes in two files.
 */
export async function executableWith(board: Awaited<ReturnType<typeof signingBoard>>): Promise<void> {
	const contract = {
		kind: "contract" as const,
		artifact: { record: board.plan },
		goal: "g",
		acceptance: "a",
		scopeOut: "s",
		verify: "bun run check",
	};
	await board.store.mutate(board.id, contract, board.me, 1_000);
	// The holder presents and the person signs: a session's label is a name the record keeps, not a pen.
	await board.store.mutate(
		board.id,
		{ kind: "present", sign: "approve", artifact: { record: board.plan } },
		board.me,
		1_000,
	);
	await board.store.mutate(board.id, { kind: "approve", artifact: { record: board.plan } }, PERSON, 1_000);
	await board.store.mutate(
		board.id,
		{ kind: "move", lane: "execute", artifact: { record: board.plan } },
		board.me,
		1_000,
	);
}
export async function signingBoard(
	options: {
		notify?: Deliver;
		verify?: VerifyRun;
		/** A store the case wraps — a record that cannot be written is one of these. */
		wrapStore?: (store: BoardStore) => BoardStore;
		/** The lead the project names, when the case is a project that names none. */
		lead?: string;
		/** The seat the command's session serves: the lead by default, `null` for a session with no page. */
		seat?: string | null;
		/** Whose card it is: a peer's by default, or the lead's own session's for the holder refusal. */
		holder?: "peer" | "lead";
	} = {},
) {
	const temps = makeTempTracker();
	const lead = options.lead ?? SIGNING_LEAD;
	const harness = boardHarness({ now: 1_000, lead });
	// Two sessions, because the gate and the holder rule are two questions: the card belongs to a peer,
	// and the line is typed in the session the lead's name answers to. One id for both would make every
	// sign its own holder's, which is the refusal this fixture has to be able to ask for instead.
	const seat = options.seat === undefined ? (lead === "" ? null : lead) : options.seat;
	const me = { id: "s-holder", label: "agent-slead" };
	const leadSession = { id: "s-command", label: seat ?? lead };
	const store = await harness.runtime.store(harness.ctx.cwd);
	// The command's own context, made early because the slot names *its* session: the holder a standing
	// records is the address of the id the line is typed under.
	const { ctx, notifications } = fakeCtx({ cwd: harness.ctx.cwd, sessionId: "s-command" });
	// The command's session wears the lead's name the only way a name exists now: the slot it holds
	// (#1059). A `null` seat leaves it under the draw's name, which is the peer the gate refuses.
	if (seat !== null) {
		const { takeStanding } = await import("../../lib/workflow/standing.ts");
		const { holderOf } = await import("../../lib/session-slots.ts");
		const { busActorOf } = await import("../../lib/workflow/session.ts");
		const who = await harness.runtime.who(ctx, harness.ctx.cwd);
		await takeStanding({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: 1_000,
			label: seat,
			holder: holderOf(busActorOf(who)),
			roster: await harness.runtime.roster(harness.ctx.cwd),
		});
	}
	const card = await store.create({ title: "One", paths: [] }, me, 1_000);
	await store.mutate(card.id, { kind: "claim" }, options.holder === "lead" ? leadSession : me, 1_000);
	// A plan file in this repository's store, which `contract` now requires.
	const dir = await harness.runtime.planDir(harness.ctx.cwd);
	mkdirSync(dir, { recursive: true });
	const plan = join(dir, "one.md");
	writeFileSync(plan, "# One\n");
	const fake = createFakePi();
	// The wrap is the command's alone: it is the door under test, and the fixture's own writes above
	// are the card it acts on.
	const runtime =
		options.wrapStore === undefined
			? harness.runtime
			: {
					...harness.runtime,
					store: async (cwd: string) => options.wrapStore?.(await harness.runtime.store(cwd)) ?? store,
				};
	registerCommands(fake.pi, runtime, fakeBoardPage().page, {
		...(options.notify === undefined ? {} : { notify: options.notify }),
		// A contract names a command, so the doors under test run one: this seam answers without
		// starting a process, and a case about the run passes its own.
		verify: options.verify ?? runner(),
	});
	const command = fake.commands.get(BOARD_COMMAND);
	if (!command) throw new Error("the board command was not registered");
	// A command's context has no `executeTool`, which is why the sign's message is a request.
	const { executeTool: _executeTool, ...commandContext } = ctx;
	const say = async (args: string) => {
		await command.handler(args, commandContext);
		return notifications.at(-1);
	};
	return {
		store,
		id: card.id,
		plan,
		say,
		temps,
		me,
		agentDir: harness.agentDir,
		cwd: harness.ctx.cwd,
		runtime: harness.runtime,
	};
}

/**
 * The command as the host invokes it, on a fake page and session.
 *
 * The words suite and the page suite both type a line and read what the user was told; the page a
 * case does not hand in is the recording fake, so `calls` is what the word asked it to do.
 */
export async function runBoard(
	args: string,
	options: { page?: BoardPage; session?: BoardSession; bus?: boolean } = {},
) {
	const { page: recording, calls } = fakeBoardPage();
	const target = options.page ?? recording;
	const session = options.session ?? fakeBoardSession();
	// A board whose bus is loaded declares the `session` tool — the one way `busLoaded` knows — because
	// the page's own line asks that before it reads a team at all. The default is a solo board, which is
	// what most of these cases are: no team to be on, so no clause.
	const fake = createFakePi({ allTools: options.bus === true ? [{ name: "session" }] : [] });
	registerCommands(fake.pi, session, target);
	const command = fake.commands.get(BOARD_COMMAND);
	if (!command) throw new Error("the board command was not registered");
	// The id the fixture's session reports, so the roster it seeds is the record a join left.
	const { ctx, notifications } = fakeCtx({ sessionId: "s-lead" });
	await command.handler(args, ctx);
	return { calls, notifications, command, ctx, session };
}

/**
 * The seat's door as `/lead` needs it: a toggle whose state moves with the direction it was sent.
 *
 * The state has to move, because `runLead` asks twice around the move — once to choose the direction
 * and once to say what happened — and a stub that answered the same way twice would make every entry
 * read as a refusal.
 *
 * `blocked` is the refusal the checklist makes before anything moves; `facts` is what the leave did
 * once the seat is down. Both are the door's own answers, so a case reads the line the toggle prints
 * rather than a sentence the stub invented.
 */
export function fakeLeadDoor(
	options: { held?: boolean; was?: boolean; refused?: string; blocked?: LeaveBlocker[]; facts?: LeaveFacts } = {},
): LeadDoor & { calls: string[] } {
	const calls: string[] = [];
	let held = options.held ?? false;
	return {
		calls,
		held: async () => held,
		enter: async (_ctx, given) => {
			calls.push(given.steal ? "enter steal" : "enter");
			if (options.refused !== undefined) return options.refused;
			held = true;
			return "seat: gavin · lease 30m · `/lead` to write.";
		},
		leave: async () => {
			calls.push("leave");
			if (options.blocked !== undefined) return { was: options.was ?? true, blocked: options.blocked };
			held = false;
			return { was: options.was ?? true, ...(options.facts === undefined ? {} : { facts: options.facts }) };
		},
	};
}
