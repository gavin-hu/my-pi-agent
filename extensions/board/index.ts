/**
 * board — one shared feature board per repository.
 *
 * Every Pi session on a repository reads and writes the same cards, and `/board`
 * serves them as a page in the browser that follows the store live. A card is one
 * *feature*, not one step: the steps of the work live in the owner's plan and in
 * `todo`, and the board answers who is holding what and what needs a decision.
 *
 * The factory only registers. The store is opened on first use by the session, the
 * page starts when `/board` asks for it, and `session_shutdown` closes it — so a
 * session that never touches the board writes nothing and binds nothing.
 *
 * Load with:  pi --extension ./extensions/board
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "../../lib/host/env.ts";
import { requestMount } from "../../lib/http/mount.ts";
import { busLoaded, createDeliver } from "../../lib/session/client.ts";
import { BOARD_TOOL, CARD_TOOL, PLAN_TOOL, SESSION_TOOL } from "../../lib/host/tool-names.ts";
import { type Card, holds } from "../../lib/board/card.ts";
import type { Claims } from "../../lib/workflow/claims.ts";
import type { MemberTools } from "../../lib/workflow/join.ts";
import { type BoardSession, actorOf, openBoardSession } from "../../lib/workflow/session.ts";
import { LEAD_COMMAND, registerCommands } from "./commands.ts";
import type { LeadDoor } from "./lead-command.ts";
import { createLazyBoardPage } from "./lazy-page.ts";
import type { BoardPage } from "./page.ts";
import type { LeadDeps, LeadRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";

export interface BoardDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the page lifecycle, so a test drives it without a socket. */
	page?: BoardPage;
	/**
	 * Test seam: the bus a lane crossing writes to. It reaches the crossing through the session, so
	 * a suite that hands in `session` of its own carries the seam there instead.
	 */
	claims?: Claims;
	/**
	 * Test seam: the digest of the board's rule files as they are on disk now, which is `createStore`'s
	 * `fingerprint` option read where a turn asks it. A case that stands where a tree moved passes one;
	 * the product never does.
	 */
	fingerprint?: () => string | undefined;
}

/**
 * The calls that can move the set of cards this session holds: the board, an offer taken, a claim.
 *
 * Exported for one case: the gate skips the read for these names, which is sound only while the lane
 * table refuses none of them — a name that was both would be silently skipped rather than gated, so
 * `enter-gate.test.ts` pins the disjointness rather than leaving it to a comment.
 */
export const MOVING_TOOLS: readonly string[] = [BOARD_TOOL, CARD_TOOL, SESSION_TOOL];

export default function board(pi: ExtensionAPI, deps: BoardDeps = {}): void {
	if (!isExtensionEnabled("board")) return;
	const session = deps.session ?? openBoardSession(pi, deps.claims === undefined ? {} : { claims: deps.claims });
	// The bus seam a seat owes the team: the notice a displacement sends. One construction, so every
	// door reaches the bus the same way.
	const deliver = createDeliver(pi);
	/** The session the page serves as; the mount lands on this session's one server. */
	let sessionId = "";
	/**
	 * The two surfaces this extension opens after a turn starts, not at registration: the first
	 * turn's line, and the sweep that releases a card whose owner's session ended. Both are loaded
	 * on first use, so a session that never touches a card pays nothing for them and the
	 * registration graph stays small. (The claims a crossing makes are the session's now, and loaded
	 * there on the first one.)
	 */
	let contextModule: Promise<typeof import("./context.ts")> | undefined;
	let endedModule: Promise<typeof import("./ended.ts")> | undefined;
	/** The rules' own clause about a moved tree, loaded on first use, and whether this session has heard it. */
	let staleModule: Promise<typeof import("./stale-note.ts")> | undefined;
	let staleTold = false;
	// The shared retention rule, on the same terms: the `context` handler is where it is used.
	let retention: Promise<typeof import("../../lib/host/notice.ts")> | undefined;
	const page =
		deps.page ??
		createLazyBoardPage(session, {
			mount: (spec) => requestMount(pi, spec),
			session: () => sessionId,
		});
	/**
	 * The seat, loaded on first use: `/board` taking it, or a branch that already says
	 * `lead` on the session's first turn. The runtime is `import()`ed rather than
	 * registered with, so a session that never serves a page pays nothing for the mode
	 * and `board`'s registration graph keeps its size.
	 */
	let leadModule: Promise<typeof import("./runtime.ts")> | undefined;
	let leadRuntime: LeadRuntime | undefined;
	let branchState: Promise<typeof import("../../lib/host/mode-state.ts")> | undefined;
	/**
	 * The runtime, reconciled with what the branch and the page say together.
	 *
	 * Every door that reaches the runtime comes through here, so no turn or branch change can leave
	 * the mode, the tool set and the chip telling three stories: `reconcile` is the one place that
	 * decides, and it is idempotent — which is why there is no "restored once per session" note left
	 * to go stale when the branch moves under it.
	 */
	const lead = async (ctx: ExtensionContext): Promise<LeadRuntime> => {
		leadRuntime ??= (await (leadModule ??= import("./runtime.ts"))).createLeadRuntime(pi, leadDeps);
		// The store decides and the branch follows: a turn, a `/resume` and a `/tree` all come through
		// here, so a seat the store has taken away cannot outlive it in a branch entry.
		await leadRuntime.reconcile(ctx);
		return leadRuntime;
	};
	/**
	 * The seat, or undefined when the lease does not name this session.
	 *
	 * There is no branch to ask first any more (#1133): the office is `<board>/seat.json`, and the only
	 * way to know whether this session holds it is to read the record — which the runtime's reconcile
	 * does, and which is one file read per door. The runtime is still `import()`ed rather than
	 * registered with, so its modules stay outside this entry's static graph; what it costs a session
	 * that never seats is a read of a file that is not there.
	 */
	const seatHeld = async (ctx: ExtensionContext): Promise<LeadRuntime | undefined> => {
		const runtime = await lead(ctx);
		return runtime.isEnabled() ? runtime : undefined;
	};
	/**
	 * What the seat needs from this session: where the lease lies, who this session is, and the bus a
	 * displacement owns a notice to. Handed in rather than reached for, so the runtime keeps no store
	 * of its own and a suite drives it without a repository.
	 */
	const leadDeps: LeadDeps = {
		board: async (cwd) => {
			const store = await session.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir() };
		},
		holder: async (ctx) => {
			// The id, and nothing else: a lease records the identity a rename cannot move, and every line that
			// prints the word resolves it from the roster at the moment it prints. The rule is `import()`ed,
			// like the runtime it belongs to, so a session that never seats pays nothing for it.
			const { seatHolderOf } = await import("../../lib/workflow/seat-lease.ts");
			return seatHolderOf(await session.who(ctx, ctx.cwd));
		},
		// The word for a holder's id, from the roster the bus already keeps: one read per call that names
		// somebody, and the id's tail when the bus is off or cannot be read — a seat still reads without one.
		rows: async (ctx) => {
			const { namedRows } = await import("../../lib/team/teammate.ts");
			return namedRows((await session.roster(ctx.cwd)) ?? []);
		},
		notify: async (ctx, to, text) => {
			const sent = await deliver.send(ctx, { kind: "event", to, text });
			return sent.ok ? undefined : sent.error;
		},
		// Whether this session holds an `execute` card: the one fact that widens the envelope (#1133), and
		// the write the turn line names when nothing does (#1157). The same read the write gate makes, so
		// a turn cannot be widened by a card the gate cannot see.
		work: async (ctx) => {
			const store = await session.store(ctx.cwd);
			const me = actorOf(await session.who(ctx, ctx.cwd));
			const cards = await store.list();
			const mine = cards.filter((card) => holds(card, me));
			if (mine.some((card) => card.lane === "execute")) return { holding: true };
			// A card of this session's to move is the write that widens it, and it comes first: releasing a
			// peer's card would leave this session exactly as narrow as it was, so naming that one here
			// would be advice that does not work.
			const movable = mine
				.filter((card) => card.lane === "plan" || card.lane === "blocked")
				.sort((left, right) => Number(left.id) - Number(right.id));
			const [next] = movable;
			if (next !== undefined) return { holding: false, widen: { kind: "move", id: next.id } };
			// Nobody execute card this session may use: the card somebody else is executing is the trap the
			// line exists for — it is in `execute` and still widens nothing here — and freeing it is the
			// write that names its owner.
			const executing = cards
				.filter((card) => card.lane === "execute" && card.owner !== undefined)
				.sort((left, right) => Number(left.id) - Number(right.id));
			const [theirs] = executing;
			const owner = theirs?.owner?.id;
			if (theirs !== undefined && owner !== undefined) {
				return { holding: false, widen: { kind: "release", id: theirs.id, owner } };
			}
			return { holding: false, widen: { kind: "take" } };
		},
		// Whose envelope this is: a session the bus holds a record of. A board with no bus, or a
		// session that never joined, is somebody's own work list and is not narrowed.
		onTeam: async (ctx) => {
			if (!busLoaded(pi)) return false;
			const { onTeam } = await import("../../lib/workflow/join.ts");
			return onTeam(session, ctx);
		},
		now: () => session.now(),
	};
	/**
	 * What a card this session works says about taking the seat.
	 *
	 * The seat narrows the tool set to coordination and refuses `edit`, so a card in `execute` is work it
	 * cannot do — and the roster a stand-down restores is the leave that card would refuse. Two doors
	 * take the seat (`/lead` and the board tool's `take`), so the question and its sentence are the
	 * seat's own module's; this door supplies the store and the session and asks once.
	 */
	const seatBusy = async (ctx: ExtensionContext): Promise<string | undefined> => {
		const store = await session.store(ctx.cwd);
		const me = actorOf(await session.who(ctx, ctx.cwd));
		const { seatTakeRefusal } = await import("../../lib/workflow/seat-lease.ts");
		return seatTakeRefusal({ store, me });
	};
	const leadDoor: LeadDoor = {
		async take(ctx, options) {
			// A seat with no bus can coordinate but cannot sign, and the signature is the half of the job this
			// mode exists for. The board is still a solo work list; it is just not a team.
			if (!busLoaded(pi)) {
				return {
					kind: "refused",
					text: "lead: the session bus is off — there is no team to lead. `/board` still serves a solo board.",
				};
			}
			// Refused before anything is written, so a take that cannot work a card never leaves a seat whose
			// stand-down would be a partial.
			const busy = await seatBusy(ctx);
			if (busy !== undefined) return { kind: "refused", text: `lead: not taken — ${busy}` };
			// Planning strips the contract and the signature the seat exists for, so entering
			// the seat leaves plan mode first: the one cross-mode sequence the table allows.
			const { isPlanModeEnabled } = await (branchState ??= import("../../lib/host/mode-state.ts"));
			if (isPlanModeEnabled(ctx.sessionManager.getBranch())) {
				const { requestPlanLeave } = await import("../../lib/host/mode-entry.ts");
				await requestPlanLeave(pi, ctx);
			}
			return (await lead(ctx)).acquire(ctx, { steal: options?.steal === true });
		},
		async drop(ctx) {
			// The reconcile may have already stood the seat down — a lease another session took, a record
			// that cannot be read — so the answer says what happened, and the bus's facts ride with it.
			return (await lead(ctx)).drop(ctx);
		},
		async hand(ctx, to) {
			// One write and one notice: the lease, the roster it resolves the name from, and the bus the
			// taker is told on. The runtime reads the new holder at its next reconcile.
			const store = await session.store(ctx.cwd);
			const { handAnswer } = await import("../../lib/workflow/seat-answer.ts");
			const { createDeliver } = await import("../../lib/session/client.ts");
			return handAnswer({
				session,
				store,
				ctx,
				me: actorOf(await session.who(ctx, ctx.cwd)),
				deliver: createDeliver(pi),
				now: session.now(),
				to,
			});
		},
	};
	registerTools(pi, session);
	registerCommands(pi, session, page);
	// `/lead` is the mode's one door, registered here because this is where the seat's door lives. Its body
	// is `import()`ed, so a session that never types the word pays nothing for it and this entry's
	// registration graph keeps its room.
	pi.registerCommand(LEAD_COMMAND, {
		description:
			"Take the board's seat: it narrows the tools to the round, and a second call renews it. `/lead drop` gives the seat back; `/lead steal` displaces a live holder, who is told.",
		handler: async (args, ctx) => {
			const { runLead } = await import("./lead-command.ts");
			const answer = await runLead({ door: leadDoor, ctx }, args);
			ctx.ui.notify(answer.text, answer.tone);
		},
	});

	/**
	 * The model's tool list, as the team's own question: `board` is offered while this session is on
	 * the team, and with no bus loaded it is offered anyway — a solo board is still a work list, which
	 * is what `solo` says. `lib/workflow/join.ts` is outside this entry's static graph and is loaded on
	 * the first turn that asks, because a registration that always offered the tool would put it in
	 * every session's list, and `test/dependencies.test.ts` holds what this entry pays at load.
	 */
	let memberModule: Promise<typeof import("../../lib/workflow/join.ts")> | undefined;
	let memberTools: MemberTools | undefined;
	const offerTools = async (ctx: ExtensionContext): Promise<boolean> => {
		const module = await (memberModule ??= import("../../lib/workflow/join.ts"));
		memberTools ??= module.createMemberTools(pi, session, [BOARD_TOOL, CARD_TOOL], { solo: true });
		// The answer is whether the tool is offered now, which the turn start below needs: it is the
		// fact that decides whether this turn draws the card line or the door.
		return await memberTools.sync(ctx);
	};

	/** Whether the first turn has read this session's cards, so later turns do not read them again. */
	let read = false;
	/**
	 * The envelope notice this session was last told, as its own key.
	 *
	 * The card line is once a session; the set is not — it narrows and widens under a session as cards
	 * move — so the notice is told when it appears or changes and costs nothing while it stands (#1157).
	 * A branch jump or a compaction drops the line with the history it lived in, so both reset it.
	 */
	let toldNotice: string | undefined;
	/**
	 * The cards this session holds, as the write gate reads them: one scan for the part of a turn
	 * that judges writes.
	 *
	 * The turn line reads them once per session, and every later turn's line is already in the
	 * transcript — but the gate needs them per turn, because a `board`, `team`, or `session` call
	 * moves the set and a turn boundary is where a move behind it (the page) is picked up. The
	 * cards are read together with the line's first read, and the cache is reset rather than
	 * invalidated: a second scan is cheap next to a stale allow.
	 *
	 * The one stale answer it can give is the other way round: a card that becomes this session's
	 * mid-turn — a peer's `assign`, a command — is not in the set read at the turn's start, so the
	 * gate reads "holds nothing" until the next turn. The direction is bounded by the turn, and the
	 * alternative is a scan per judged call for every session that holds nothing.
	 */
	let heldNow: Card[] | undefined;
	let gateModule: Promise<typeof import("./write-gate.ts")> | undefined;
	let enterModule: Promise<typeof import("./enter-gate.ts")> | undefined;
	let policyModule: Promise<typeof import("../../lib/host/policy.ts")> | undefined;

	/** The held cards, read at most once per part of a turn; a board that cannot be read gates nothing. */
	const heldForGate = async (ctx: ExtensionContext): Promise<Card[] | undefined> => {
		if (heldNow !== undefined) return heldNow;
		const context = await (contextModule ??= import("./context.ts"));
		const cards = await context.heldCards(session, ctx);
		if (cards !== undefined) heldNow = cards;
		return cards;
	};

	/**
	 * Why this session may not start planning, or `undefined` when the board is not its gate.
	 *
	 * Membership first, and it is the same fact that decides whether the tool is offered: the board
	 * does not speak for a session it has no record of, and a board that does not speak must not
	 * brick work that is not its own. With no bus loaded the board is solo and does speak; what is
	 * left is `enter-gate.ts`'s one question.
	 */
	const enterRefusal = async (ctx: ExtensionContext, held: readonly Card[]): Promise<string | undefined> => {
		const bus = busLoaded(pi);
		if (bus) {
			const { onTeam } = await (memberModule ??= import("../../lib/workflow/join.ts"));
			if (!(await onTeam(session, ctx))) return undefined;
		}
		const { planEntryRefusal } = await (enterModule ??= import("./enter-gate.ts"));
		return planEntryRefusal(held, bus ? "team" : "solo");
	};

	/**
	 * Why the lane refuses this call, or `undefined` when it has no card of this session's to judge.
	 *
	 * The seat answers first in the handler, so a refused lead never sees a card's sentence. Plan
	 * mode is second: its own block is stricter on every tool this gate judges and it words its own
	 * refusal, so standing down keeps exactly one sentence answering a call whatever the extension
	 * load order is. Then the one question the lane table cannot ask — whether there is a lane at
	 * all — is asked before it, because a session with no card has nothing for the table to key on.
	 */
	const laneRefusal = async (ctx: ExtensionContext, toolName: string, input: unknown): Promise<string | undefined> => {
		if (MOVING_TOOLS.includes(toolName)) {
			// A call that moves the set has nothing here to judge: the table judges writes, a shell, a child
			// and a pin, never a board, team or session verb. So it must not read the set either — the read
			// would cache it as it is *before* the write lands, and the next call in this turn would answer
			// from a set the moving call has already changed (#962). The next call reads the written state.
			heldNow = undefined;
			return undefined;
		}
		const { isPlanModeEnabled } = await (branchState ??= import("../../lib/host/mode-state.ts"));
		if (isPlanModeEnabled(ctx.sessionManager.getBranch())) return undefined;
		// One read and one unreadable guard for both questions below: a board that cannot be read
		// gates nothing, which is the answer the table has always given.
		const held = await heldForGate(ctx);
		if (held === undefined) return undefined;
		if (toolName === PLAN_TOOL && (input as { action?: unknown } | undefined)?.action === "enter") {
			const refused = await enterRefusal(ctx, held);
			if (refused !== undefined) return refused;
		}
		if (held.length === 0) return undefined;
		const store = await session.store(ctx.cwd);
		const { gateRefusal } = await (gateModule ??= import("./write-gate.ts"));
		// The pin is `lib/policy.ts`'s body, the one plan mode also runs; the gate only decides when.
		const { pinReadOnlySubagent } = await (policyModule ??= import("../../lib/host/policy.ts"));
		return gateRefusal(
			held,
			{ tool: toolName, input },
			{
				root: store.root(),
				pinSubagent: (value) => pinReadOnlySubagent(pi, value),
			},
		);
	};

	pi.on("session_start", async (_event, ctx) => {
		const next = ctx.sessionManager.getSessionId();
		sessionId = next;
		read = false;
		toldNotice = undefined;
		staleTold = false;
		heldNow = undefined;
		// The rules' baseline is taken here rather than at the first write, which is where the guard used to
		// load: a tree that moves after that write is refused, and one that moved before it is accepted
		// whole, so the sentence the guard prints would be a promise the process never kept (#1172).
		// Deferred, so the entry's static graph and its budget do not move.
		await (staleModule ??= import("./stale-note.ts")).then((note) => note.prime());
		// A session starts on whatever the record says, which for most sessions is no seat at all: the
		// runtime reads it and stands down, and a session that does hold one gets its chip and tool set
		// without waiting for a turn (#1133 — nothing on the branch can be a stale copy of this).
		await seatHeld(ctx);
		// Then the tool list, from the same record the round reads, so a resumed process offers what
		// the bus says rather than what the last process wrote.
		await offerTools(ctx);
	});

	// A tree jump rebuilds the history from the branch it landed on, so the line a jump went back
	// behind is gone from the transcript: reading again is what puts it back, once.
	pi.on("session_tree", async (_event, ctx) => {
		read = false;
		toldNotice = undefined;
		staleTold = false;
		heldNow = undefined;
		// The tree landed on another branch, which may or may not hold the seat: the same gate, so a jump
		// onto a seat branch from a process that never seated still narrows and draws the chip.
		await seatHeld(ctx);
	});

	// A compaction replaces the history behind the line with a summary, so the line a branch carried
	// is gone with it: reading again is what puts it back, exactly as a jump does. No reconcile comes
	// with it — a compaction appends a record and leaves the seat the branch named in force.
	pi.on("session_compact", () => {
		read = false;
		toldNotice = undefined;
		staleTold = false;
	});

	// What a session is told about its own cards, once, before its first turn: which they are, and
	// what each owes next. One read, because every later write reports itself — the claim, the
	// move, and the sign each say their own next step — and a board already parsed every turn on
	// every session's behalf is a cost nobody chose.
	pi.on("before_agent_start", async (_event, ctx) => {
		// A new turn: the gate's read is refreshed before it judges anything, so a page-driven move
		// and a peer's offer both land by the time the first write asks.
		heldNow = undefined;
		// The seat's line is paid every turn, because the round moves and the hatch has to be
		// in front of the model before it meets a refusal. It replaces the once-per-session
		// line rather than stacking with it: one `board-context` message is kept.
		// The envelope is every team session's, not the seat's (#1133): a member holding nothing is a
		// reader, one holding an `execute` card is a peer — so every turn runs the reconcile, and a
		// session off the team keeps its own tools, a board open beside somebody's own editing being no
		// leash.
		const holding = await seatHeld(ctx);
		// The store's one word about a seat this session does not hold: who has it, or why the record
		// cannot be read. It rides the line the turn already pays, so a lapsed seat is a fact the next
		// `/lead` acts on rather than a silence.
		const away = holding === undefined ? leadRuntime?.situation() : undefined;
		// After the seat's reconcile and before its early return: the reconcile writes the active set,
		// so a sync that ran first would be overwritten, and one after the return would never run for
		// a lead — those are the two ways this ordering goes wrong.
		const offered = await offerTools(ctx);
		if (holding !== undefined) {
			const context = await (contextModule ??= import("./context.ts"));
			const read = await context.leadFacts(session, ctx);
			// The line is dropped rather than carried when the read raised: it is paid every turn, and the
			// door behind it (`board state`) is where a reader asked, so that is the refusal the error goes in.
			const lead = "error" in read ? undefined : context.buildLeadContext(read.facts);
			// The seat and the door in one message: this is the session whose work the withheld tool
			// strands — it signs, reviews and lands — so it is the last one that may be told it holds
			// a seat and not how to get the board back. A seat whose facts cannot be read still owes
			// the door, and one whose tool is offered owes the door nothing.
			const content = offered ? lead : lead === undefined ? context.doorContext() : `${lead}\n${context.doorContext()}`;
			return content === undefined
				? undefined
				: { message: { customType: context.BOARD_CONTEXT_TYPE, content, display: false } };
		}
		// No tool, so this turn says where the door is: the line that keeps "no board here" from
		// reading as "no board anywhere". It does not spend `read` — the door is paid every turn
		// while the session is on no team, and the turn it joins still gets the card line.
		if (!offered) {
			const door = await (contextModule ??= import("./context.ts"));
			const content = away === undefined ? door.doorContext() : `seat: ${away}\n${door.doorContext()}`;
			return { message: { customType: door.BOARD_CONTEXT_TYPE, content, display: false } };
		}
		// The envelope's own sentence (#1157): why the set is short, and the write that widens it. The
		// reconcile above has just derived it, so this is the same answer the set was built from.
		const notice = leadRuntime?.narrowed();
		const told = notice === undefined ? undefined : JSON.stringify(notice);
		// The guard's own answer, asked before the line is skipped: a tree that moved under this process is
		// the one thing a turn with no other news still has to say, and the turn it moved is the turn worth
		// spending it on (#1172). Once, because the refusal is what a session that keeps working meets next.
		const stale = staleTold
			? undefined
			: await (staleModule ??= import("./stale-note.ts")).then((note) => note.staleNote(deps.fingerprint));
		if (read && told === toldNotice && stale === undefined) return undefined;
		const context = await (contextModule ??= import("./context.ts"));
		// The sweep writes first, because a card it hands back this turn is one this session holds:
		// reading the held list before it names the write in a note and leaves the card itself out of
		// the line, which is the one turn a resumed session gets. It is also safe to run first — it
		// catches its own failures — because the held read is the one a failure has to come from.
		const swept = await (endedModule ??= import("./ended.ts")).then((ended) => ended.releaseEnded(session, ctx));
		const held = await heldForGate(ctx);
		// A board that could not be read is asked again on the next turn: that is a failure, not
		// an empty session, and only an answer is worth remembering.
		if (held === undefined) return undefined;
		read = true;
		// The second write a turn start makes. The bus forgets a session's claims when its process
		// ends, so a session resumed in a new process takes back the paths of the cards it is already
		// executing, and says the one thing that did not work — a failure nothing reports is how that
		// was a no-op. A `/new` keeps them, so this is the resume's write, not the reset's. It takes
		// the held list, which is why it comes after the read and not beside the sweep.
		const reclaimed =
			held.length === 0
				? undefined
				: await import("../../lib/workflow/claims.ts").then((claims) =>
						claims.reclaimHeld(deps.claims ?? claims.busClaims(pi), ctx, held),
					);
		// The clause first, then the writes in the order they happened: the sweep, then the re-claim.
		const notes = [stale, swept, reclaimed].filter((note): note is string => note !== undefined);
		const line = context.buildBoardContext(held, notes, notice);
		const content = [away === undefined ? undefined : `seat: ${away}`, line]
			.filter((part): part is string => part !== undefined)
			.join("\n");
		if (content === "") return undefined;
		toldNotice = told;
		// Only now: a turn that could not read the board has said nothing, and the next one still owes this.
		if (stale !== undefined) staleTold = true;
		return { message: { customType: context.BOARD_CONTEXT_TYPE, content, display: false } };
	});

	// The seat's gate, then the card's lane. The active set hides what the seat's policy does not
	// allow; this is the second layer for a call already in flight and the guard for a tool
	// registered after the load, and it denies by default: `runtime.ts` allows a list, so a tool
	// nobody anticipated is refused. The lane's gate comes after it because a seat holds no card:
	// whatever the seat refused already has the sharper sentence.
	pi.on("tool_call", async (event, ctx) => {
		const holding = await seatHeld(ctx);
		const seated = holding === undefined ? undefined : await holding.refusal(event.toolName, event.input);
		if (seated !== undefined) return { block: true, reason: seated };
		const reason = await laneRefusal(ctx, event.toolName, event.input);
		return reason === undefined ? undefined : { block: true, reason };
	});

	/**
	 * A card write can move the lane the envelope is keyed on, and the widening cannot wait for the
	 * next call: `setActiveTools` from a pre-hook reaches only the request after it, and a tool that
	 * request never declared is answered "not found" with `tool_call` skipped — so the call that
	 * would ask for the widen is the one the missing tool cannot make (#1151). Deriving here, once
	 * the write has landed and before the next request is built, is what puts `bash` back in the set
	 * the model is offered. The `board` tool is not asked: `add` and `archive` never move a lane.
	 */
	pi.on("tool_execution_end", async (event, ctx) => {
		if (event.toolName !== CARD_TOOL || event.isError) return;
		const action = (event.result as { details?: { action?: unknown } } | undefined)?.details?.action;
		// The table decides what a write is, loaded here rather than at the top: this entry pays for its
		// static graph, and only a finished card call needs the answer.
		const { CARD_VERBS, isReadAction } = await import("../../lib/workflow/actions.ts");
		if (isReadAction(CARD_VERBS, action)) return;
		// The gate's cached read is the set from before the write — the rule `MOVING_TOOLS` states for a
		// call that moves it — and the envelope is re-derived through the door every other hook uses.
		heldNow = undefined;
		await lead(ctx);
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep only
	// the newest and the transcript cannot stack them.
	pi.on("context", async (event) => {
		const { isBoardContext } = await (contextModule ??= import("./context.ts"));
		const { retainNewest } = await (retention ??= import("../../lib/host/notice.ts"));
		const kept = retainNewest(event.messages, isBoardContext);
		return kept ? { messages: kept } : undefined;
	});

	pi.on("session_shutdown", async () => {
		await page.closeAll();
	});
}
