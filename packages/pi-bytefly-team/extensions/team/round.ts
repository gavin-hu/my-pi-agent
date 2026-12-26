/**
 * The round — one shared feature board per repository, and the seat above it.
 *
 * Every Pi session on a repository reads and writes the same cards, and `/board`
 * serves them as a page in the browser that follows the store live. A card is one
 * *feature*, not one step: the steps of the work live in the owner's plan and in
 * `todo`, and the board answers who is holding what and what needs a decision.
 *
 * The half of the entry that is the work: the two tools, `/board`, `/lead`, the page and the lane
 * gate. It is a function rather than the entry itself because the merged extension has two more
 * halves — the mail and the membership — and only the entry may wire them (`./index.ts`).
 *
 * Registration only: the store is opened on first use by the session, the page starts when
 * `/board` asks for it, and `session_shutdown` closes it — so a session that never touches the
 * board writes nothing and binds nothing.
 *
 * The tools arrive with membership (#1869): `member/register.ts` reconciles the model's list from
 * the live active set at every run boundary, while this half gates the turn line and the calls.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { busLoaded, createDeliver } from "./session/client.ts";
import { CARD_TOOL, PLAN_TOOL, TEAM_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import type { Claims } from "../team/card/claims.ts";
import { type BoardSession, actorOf, openBoardSession } from "../team/card/session.ts";
/** The round's one open: the entry hosts the loader so no area needs a second `import()` of it. */
export { openRound } from "./card/door.ts";
import { lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import { LEAD_COMMAND, leadCompletions, registerCommands } from "../team/commands.ts";
import type { LeadDoor } from "./lead-command.ts";
import { createLazyBoardPage } from "../team/lazy-page.ts";
import type { BoardPage } from "../team/page.ts";
import type { LeadDeps, LeadRuntime } from "../team/runtime.ts";
import { registerTools } from "../team/tools.ts";
import { closedDoors, roundDoors } from "../team/doors.ts";
import { registerLanded } from "./landed.ts";
import type { TeamDoors } from "../team/mail/tools.ts";

export interface BoardDeps {
	/** Test seam: a session with a temp agent directory and a fixed clock. */
	session?: BoardSession;
	/** Test seam: the repository identity the session opens under, instead of asking git. */
	repo?: StoreRepo;
	/** Test seam: the page lifecycle, so a test drives it without a socket. */
	page?: BoardPage;
	/**
	 * Test seam: the bus a lane crossing writes to. It reaches the crossing through the session, so
	 * a suite that hands in `session` of its own carries the seam there instead.
	 */
	claims?: Claims;
	/** Activate the member's tools immediately after `/lead take` lands a seat (#1869). */
	activate?: (ctx: ExtensionContext) => Promise<void>;
}

/** The calls that can move the set of cards this session holds; the table's entries are disjoint. */
export const MOVING_TOOLS: readonly string[] = [TEAM_TOOL, CARD_TOOL];

/**
 * Every module this entry defers, behind one `lazy` each: one place, one idiom, and the record is
 * *carried* to the session, the two dispatches and the dep objects this factory builds, so a leaf loads
 * through the same memo (#1208) — and a module two files used to load is now loaded once (#1276).
 *
 * `lazy` drops a rejection, so a failed load is asked again next turn rather than answered for the
 * process's life; required rather than defaulted, because a fallback in a leaf would be a second site.
 * The return type is inferred on purpose: an annotation here is circular.
 */
export function createDeferred() {
	return {
		archive: lazy(() => import("../team/card/archive.ts")),
		boardContext: lazy(() => import("../team/board-context.ts")),
		claims: lazy(() => import("../team/card/claims.ts")),
		dispatch: lazy(() => import("../team/card/dispatch.ts")),
		ended: lazy(() => import("../team/ended.ts")),
		enterGate: lazy(() => import("../team/enter-gate.ts")),
		join: lazy(() => import("./roster/join.ts")),
		landing: lazy(() => import("../team/card/landing.ts")),
		leadContext: lazy(() => import("../team/lead-context.ts")),
		listing: lazy(() => import("../team/card/listing.ts")),
		modeState: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/mode-state.ts")),
		notice: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/notice.ts")),
		notices: lazy(() => import("../team/card/notices.ts")),
		policy: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/policy.ts")),
		proof: lazy(() => import("../team/card/proof.ts")),
		repoState: lazy(() => import("@gavin-hu/pi-bytefly/lib/host/git/read.ts")),
		runtime: lazy(() => import("../team/runtime.ts")),
		seatLease: lazy(() => import("../team/card/seat-text.ts")),
		self: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/session/self.ts")),
		staleNote: lazy(() => import("../team/stale-note.ts")),
		stateRead: lazy(() => import("../team/state-read.ts")),
		storePaths: lazy(() => import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts")),
		teammate: lazy(() => import("./roster/name.ts")),
		worktreeGate: lazy(() => import("../team/card/worktree.ts")),
		writeGate: lazy(() => import("../team/write-gate.ts")),
		writes: lazy(() => import("../team/card/writes.ts")),
	};
}

/** The record {@link createDeferred} returns: derived from the factory so the two cannot drift. */
export type BoardDeferred = ReturnType<typeof createDeferred>;

/**
 * What this half hands the entry's wiring: the reads only the cards can answer, passed to the mail half
 * rather than either area reaching the other; the door is always returned.
 */
export function registerRound(pi: ExtensionAPI, deps: BoardDeps = {}): { doors: TeamDoors } {
	/** The entry's one deferred record: closures per factory, never module scope, no catches. */
	const deferred = createDeferred();
	// The cards are closed in this build and the round's tool is not: `state` still names its reason.
	if (!isExtensionEnabled("board")) return { doors: closedDoors() };
	// Register the landed transcript renderer at load so a resumed transcript draws its record before any
	// landing is typed; it reads no store and binds no session.
	registerLanded(pi);
	const session =
		deps.session ??
		openBoardSession(pi, {
			defer: deferred,
			...(deps.claims === undefined ? {} : { claims: deps.claims }),
			...(deps.repo === undefined ? {} : { repo: deps.repo }),
		});
	// The bus seam a seat owes the team: the notice a displacement sends. One construction, so every
	// door reaches the bus the same way.
	const deliver = createDeliver(pi);
	/** The session the page serves as; the mount lands on this session's one server. */
	let sessionId = "";
	/** Whether this session has heard the rules' clause about a moved tree. */
	let staleTold = false;
	const page =
		deps.page ??
		createLazyBoardPage(session, {
			// The record the page's leaves load through: `SnapshotContext` takes two modules from it rather
			// than importing them a second time (#1208).
			defer: deferred,
			// The mount travels with the page it serves: a session that never opens one pays nothing for the
			// contract, and every module kept out of the registration graph is one a start does not pay for.
			mount: (spec) =>
				import("@gavin-hu/pi-bytefly/lib/surface/http/mount.ts").then((module) => module.requestMount(pi, spec)),
			session: () => sessionId,
		});
	/**
	 * The seat, loaded on first use: `/board` taking it, or a branch that already says
	 * `lead` on the session's first turn. The runtime is `import()`ed rather than
	 * registered with, so a session that never serves a page pays nothing for the mode
	 * and `board`'s registration graph keeps its size.
	 */
	let leadRuntime: LeadRuntime | undefined;
	/**
	 * The runtime, reconciled with what the branch and the page say together.
	 *
	 * Every door that reaches the runtime comes through here, so no turn or branch change can leave
	 * the mode, the tool set and the chip telling three stories: `reconcile` is the one place that
	 * decides, and it is idempotent — which is why there is no "restored once per session" note left
	 * to go stale when the branch moves under it.
	 */
	const lead = async (ctx: ExtensionContext): Promise<LeadRuntime> => {
		leadRuntime ??= (await deferred.runtime.get()).createLeadRuntime(leadDeps);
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
			const { seatHolderOf } = await deferred.seatLease.get();
			return seatHolderOf(await session.who(ctx, ctx.cwd));
		},
		// The word for a holder's id, from the roster the bus already keeps: one read per call that names
		// somebody, and the id's tail when the bus is off or cannot be read — a seat still reads without one.
		rows: async (ctx) => {
			const { namedRows } = await deferred.teammate.get();
			return namedRows((await session.roster(ctx.cwd)) ?? []);
		},
		notify: async (ctx, to, text) => {
			const sent = await deliver.send(ctx, { kind: "event", to, text });
			return sent.ok ? undefined : sent.error;
		},
		// Membership, the same fact the tool list and the gate read: the seat is a role over a member,
		// and a board with no bus is somebody's own work list. The answer, not a boolean: the refusal a
		// teamless door prints is worded from its cause (`runtime.ts`'s `noTeamRefusal`).
		membership: async (ctx) => (await deferred.join.get()).membershipAt(session, ctx),
		now: () => session.now(),
	};
	/**
	 * What a card this session works says about taking the seat.
	 *
	 * The seat is not a work grant: `lead.ts`'s `seatTakes` refuses a card to whoever holds it, because
	 * the session that approves a contract must not be the one that builds it. One door takes the seat —
	 * `/lead` — so the question and its sentence are the seat's own module's; this door supplies the store
	 * and the session and asks once.
	 */
	const seatBusy = async (ctx: ExtensionContext): Promise<string | undefined> => {
		const store = await session.store(ctx.cwd);
		const me = actorOf(await session.who(ctx, ctx.cwd));
		const { seatTakeRefusal } = await deferred.seatLease.get();
		return seatTakeRefusal({ store, me });
	};
	const leadDoor: LeadDoor = {
		async withoutTeam(ctx) {
			// The two causes, in the order a reader can act on: no bus is no team to join, so the switch is the answer
			// rather than a membership nobody has. Read fresh at the keystroke, never the gate's per-turn memo (#1252).
			const { NO_BUS_REFUSAL, noTeamRefusal } = await deferred.runtime.get();
			if (!busLoaded(pi)) return { text: `lead: ${NO_BUS_REFUSAL}`, tone: "warning" };
			const answer = await leadDeps.membership(ctx).catch(() => ({ kind: "unknown", why: "unreadable" }) as const);
			if (answer.kind === "member") return undefined;
			return { text: `lead: not on the team — ${noTeamRefusal(answer)}`, tone: "warning" };
		},
		async seat(ctx) {
			// The same reconcile every door comes through, then one read of the record and one of the roster: the
			// chip is the standing truth, so a lease this session is not in force over is reported, not claimed.
			const runtime = await lead(ctx);
			const store = await session.store(ctx.cwd);
			const [{ readSeat }, { wordFor }, { seatReport }] = await Promise.all([
				deferred.seatLease.get(),
				deferred.teammate.get(),
				import("../team/lead-read.ts"),
			]);
			const rows = await leadDeps.rows(ctx).catch(() => []);
			return seatReport({
				seated: runtime.isEnabled(),
				read: await readSeat(store.dir),
				holder: await leadDeps.holder(ctx),
				aside: runtime.situation(),
				namer: (id) => wordFor(id, rows),
				now: session.now(),
			});
		},
		async take(ctx, options) {
			// Refused before anything is written, so a take that cannot work a card never leaves a seat whose
			// stand-down would be a partial.
			const busy = await seatBusy(ctx);
			if (busy !== undefined) return { kind: "refused", text: `lead: not taken — ${busy}` };
			// Planning strips the contract and the signature the seat exists for, so entering
			// the seat leaves plan mode first: the one cross-mode sequence the table allows.
			const { isPlanModeEnabled } = await deferred.modeState.get();
			if (isPlanModeEnabled(ctx.sessionManager.getBranch())) {
				const { requestPlanLeave } = await import("@gavin-hu/pi-bytefly/lib/host/mode-entry.ts");
				await requestPlanLeave(pi, ctx);
			}
			const answer = await (await lead(ctx)).acquire(ctx, { steal: options?.steal === true });
			// A taken or renewed seat confirms membership, so the member's tools follow the lease.
			if (answer.kind !== "refused") await deps.activate?.(ctx).catch(() => undefined);
			return answer;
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
			const { handAnswer } = await import("../team/card/seat-answer.ts");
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
	registerTools(pi, session, { defer: deferred });
	registerCommands(pi, session, page, { defer: deferred });
	/** Whether this directory is outside a git repository, and the round's one refusal sentence. */
	const outsideGit = async (ctx: ExtensionContext): Promise<string | undefined> => {
		const { teamGitRefusal } = await import("@gavin-hu/pi-bytefly/lib/record/team/open.ts");
		return teamGitRefusal(pi, ctx.cwd);
	};
	// `/lead` is the mode's one door, registered here because this is where the seat's door lives. Its body
	// is `import()`ed, so a session that never types the word pays nothing for it and this entry's
	// registration graph keeps its room.
	pi.registerCommand(LEAD_COMMAND, {
		description:
			"Report the board's seat, and move it: `/lead` says who holds it and for how long, `take` takes or renews it, `drop` gives it back, `steal` displaces a live holder who is told, and `hand <peer>` passes it on. The seat is a licence, not a filter — it removes no tool and refuses no call; on a `team.pen.authority: lead` board it also holds the pen.",
		getArgumentCompletions: leadCompletions,
		handler: async (args, ctx) => {
			const refused = await outsideGit(ctx);
			if (refused !== undefined) {
				ctx.ui.notify(plainDoor(refused), "warning");
				return;
			}
			const { runLead } = await import("./lead-command.ts");
			const answer = await runLead({ door: leadDoor, ctx }, args);
			ctx.ui.notify(plainDoor(answer.text), answer.tone);
		},
	});

	/** Whether the first turn has read this session's cards, so later turns do not read them again. */
	let read = false;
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
	/**
	 * Whether this session is on the team, read once per part of a turn for the gate's licence.
	 *
	 * The gate asks it only when the session holds no card, and a member in that state is the common
	 * one — so it is cached beside the cards rather than read per call. A read that fails is `false`:
	 * the gate's direction is that a board which cannot be read gates nothing (#1151).
	 */
	let memberNow: boolean | undefined;
	/** The worktree premise the gate read for this part of a turn, keyed by the effective root. */
	let treeNow: { root: string; premise: string | undefined } | undefined;
	/** The held cards and the membership, as the gate reads them: values, not loads. */

	/** The held cards, read at most once per part of a turn; a board that cannot be read gates nothing. */
	const ownedForGate = async (ctx: ExtensionContext): Promise<Card[] | undefined> => {
		if (heldNow !== undefined) return heldNow;
		const context = await deferred.boardContext.get();
		const cards = await context.ownedCards(session, ctx);
		if (cards !== undefined) heldNow = cards;
		return cards;
	};
	/** The same read without the finished cards: the gate's and the line's view of what is held. */
	const heldForGate = async (ctx: ExtensionContext): Promise<Card[] | undefined> =>
		(await ownedForGate(ctx))?.filter((card) => card.lane !== "done");

	/**
	 * The premise the write gate refuses an execute card with when `team.worktree.required` is on, or
	 * undefined when the setting is off, nothing is in execute, or the tree is a linked worktree.
	 *
	 * One read per effective root per turn: `worktree enter`/`exit` change the effective root, so the
	 * key follows them, and a fresh turn re-reads after a commit or a manual git operation.
	 */
	const worktreeForGate = async (
		ctx: ExtensionContext,
		required: boolean,
		held: readonly Card[],
	): Promise<string | undefined> => {
		if (!required || !held.some((card) => card.lane === "execute")) return undefined;
		const root = resolveEffectiveCwd(ctx.cwd);
		if (treeNow?.root === root) return treeNow.premise;
		const [{ repoStateFor }, { worktreePremise }] = await Promise.all([
			deferred.repoState.get(),
			deferred.worktreeGate.get(),
		]);
		const premise = worktreePremise(await repoStateFor(pi, root));
		treeNow = { root, premise };
		return premise;
	};

	/**
	 * Membership, read at most once per part of a turn: the gate's licence and the turn line's gate,
	 * not a set writer — `member/register.ts` owns the active list.
	 */
	const memberForGate = async (ctx: ExtensionContext): Promise<boolean> => {
		if (memberNow !== undefined) return memberNow;
		const { onTeam } = await deferred.join.get();
		memberNow = await onTeam(session, ctx).catch(() => false);
		return memberNow;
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
			const { onTeam } = await deferred.join.get();
			if (!(await onTeam(session, ctx))) return undefined;
		}
		const { planEntryRefusal } = await deferred.enterGate.get();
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
	const laneRefusal = async (
		ctx: ExtensionContext,
		toolName: string,
		input: unknown,
		seated: boolean,
	): Promise<string | undefined> => {
		if ((await outsideGit(ctx)) !== undefined) return undefined;
		if (MOVING_TOOLS.includes(toolName)) {
			// A call that moves the set or membership has nothing here to judge: the table judges writes, a
			// shell, a child and a pin, never a board, team or session verb. So it must not read either cache
			// — a read would cache the state *before* the call lands, and the next call in this turn would
			// answer from what the moving call has already changed (#962, #1820). The next call reads the
			// written state and membership.
			heldNow = undefined;
			memberNow = undefined;
			return undefined;
		}
		const { isPlanModeEnabled } = await deferred.modeState.get();
		if (isPlanModeEnabled(ctx.sessionManager.getBranch())) return undefined;
		// One read and one unreadable guard for both questions below: a board that cannot be read
		// gates nothing, which is the answer the table has always given.
		const held = await heldForGate(ctx);
		if (held === undefined) return undefined;
		// Entering has two doors since #1641 — `enter`, and `write` before the mode, which answers the
		// same question — so the gate watches *entering*, not a verb's name; the mode is off here.
		const entering = (input as { action?: unknown } | undefined)?.action;
		if (toolName === PLAN_TOOL && (entering === "enter" || entering === "write")) {
			const refused = await enterRefusal(ctx, held);
			if (refused !== undefined) return refused;
		}
		const store = await session.store(ctx.cwd);
		const gate = await deferred.writeGate.get();
		// The pin is `lib/policy.ts`'s body, the one plan mode also runs; the gate only decides when.
		const { pinReadOnlySubagent } = await deferred.policy.get();
		const verdict = gate.TOOL_LANES[toolName];
		const judgedWork = verdict !== undefined && !("exempt" in verdict);
		const worktree = judgedWork ? await worktreeForGate(ctx, store.config().worktreeRequired, held) : undefined;
		return gate.gateRefusal(
			held,
			{ tool: toolName, input },
			{
				root: store.root(),
				pinSubagent: (value) => pinReadOnlySubagent(pi, value),
				// A seat holds no card, so it is the one state the no-card arm must not speak for: the
				// licence is the seat's, and a member holding nothing is the case the arm exists for.
				leashed: !seated && (await memberForGate(ctx)),
				...(worktree === undefined ? {} : { worktreePremise: worktree }),
			},
		);
	};

	pi.on("session_start", async (_event, ctx) => {
		const next = ctx.sessionManager.getSessionId();
		sessionId = next;
		read = false;
		staleTold = false;
		heldNow = undefined;
		memberNow = undefined;
		treeNow = undefined;
		if ((await outsideGit(ctx)) !== undefined) return;
		// The rules' baseline is taken here rather than at the first write, which is where the guard used to
		// load: a tree that moves after that write is refused, and one that moved before it is accepted
		// whole, so the sentence the guard prints would be a promise the process never kept (#1172).
		// Deferred, so the entry's static graph and its budget do not move.
		await deferred.staleNote.get().then((note) => note.prime(session));
		// A session starts on whatever the record says, which for most sessions is no seat at all: the
		// runtime reads it and stands down, and a session that does hold one gets its chip and tool set
		// without waiting for a turn (#1133 — nothing on the branch can be a stale copy of this).
		await seatHeld(ctx);
	});

	// A tree jump rebuilds the history from the branch it landed on, so the line a jump went back
	// behind is gone from the transcript: reading again is what puts it back, once.
	pi.on("session_tree", async (_event, ctx) => {
		read = false;
		staleTold = false;
		heldNow = undefined;
		memberNow = undefined;
		treeNow = undefined;
		if ((await outsideGit(ctx)) !== undefined) return;
		// The tree landed on another branch, which may or may not hold the seat: the same gate, so a jump
		// onto a seat branch from a process that never seated still narrows and draws the chip.
		await seatHeld(ctx);
	});

	// A compaction replaces the history behind the line with a summary, so the line a branch carried
	// is gone with it: reading again is what puts it back, exactly as a jump does. No reconcile comes
	// with it — a compaction appends a record and leaves the seat the branch named in force.
	pi.on("session_compact", () => {
		read = false;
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
		memberNow = undefined;
		treeNow = undefined;
		if ((await outsideGit(ctx)) !== undefined) return undefined;
		// On a loaded bus a session outside the team gets nothing from this surface: its tools are
		// hidden by `member/register.ts`, and no turn-start side effect — stale-rule read, claim
		// reconcile, ended sweep or dispatch — runs before membership. A solo board and a member
		// keep the turn line below unchanged.
		if (busLoaded(pi) && !(await memberForGate(ctx))) return undefined;
		// The seat's line is paid every turn, because the round moves and the hatch has to be
		// in front of the model before it meets a refusal. It replaces the once-per-session
		// line rather than stacking with it: one `board-context` message is kept.
		// Membership is every team session's, not the seat's (#1133, #1173): the reconcile runs every
		// turn so the chip cannot outlive a lease, and a session off the team keeps its own tools — a
		// board open beside somebody's own editing is no leash.
		const holding = await seatHeld(ctx);
		// The store's one word about a seat this session does not hold: who has it, or why the record
		// cannot be read. It rides the line the turn already pays, so a lapsed seat is a fact the next
		// `/lead` acts on rather than a silence.
		const away = holding === undefined ? leadRuntime?.situation() : undefined;
		// The turn start's always-run side effects, before any branch returns: the seat pays its line
		// every turn and a member pays it once, but the board's state — the stale-rule check, the
		// claims and the dead-owner sweep — is the same work every turn for both.
		//
		// The guard's own answer, asked before any return: a tree that moved under this process is the
		// one thing a turn with no other news still has to say, and the turn it moved is the turn worth
		// spending it on (#1172). Once, because the refusal is what a session that keeps working meets next.
		const stale = staleTold ? undefined : await deferred.staleNote.get().then((note) => note.staleNote(session));
		// The claims, every turn and before any return: a resumed pane takes back what it is executing,
		// and a card that finished stops claiming its paths. Both halves want the finished cards too.
		const owned = await ownedForGate(ctx);
		const reconciled =
			owned === undefined
				? undefined
				: await deferred.claims
						.get()
						.then((claims) => claims.reconcileClaims(deps.claims ?? claims.busClaims(pi), ctx, owned, session));
		const context = await deferred.boardContext.get();
		// The sweep runs before any line is composed, so the seat's facts and a member's held read both
		// see the board it left. It catches its own failures and releases only other owners' cards, so
		// this session's held list is unchanged by it.
		const swept = await deferred.ended.get().then((ended) => ended.releaseEnded(session, ctx));
		if (holding !== undefined) {
			const lead = await deferred.leadContext.get();
			const read = await lead.leadFacts(session, ctx);
			// The line is dropped rather than carried when the read raised: it is paid every turn, and the
			// door behind it (`team state`) is where a reader asked, so that is the refusal the error goes in.
			const line = "error" in read ? undefined : lead.buildLeadContext(read.facts);
			return line === undefined
				? undefined
				: { message: { customType: context.BOARD_CONTEXT_TYPE, content: line, display: false } };
		}
		if (read && stale === undefined) return undefined;
		const held = await heldForGate(ctx);
		// A board that could not be read is asked again on the next turn: that is a failure, not
		// an empty session, and only an answer is worth remembering.
		if (held === undefined) return undefined;
		read = true;
		// The clause first, then the writes in the order they happened: the sweep, the claims, the re-claim.
		const notes = [stale, swept, reconciled].filter((note): note is string => note !== undefined);
		const line = context.buildBoardContext(held, notes);
		const content = [away === undefined ? undefined : `seat: ${away}`, line]
			.filter((part): part is string => part !== undefined)
			.join("\n");
		if (content === "") return undefined;
		// Only now: a turn that could not read the board has said nothing, and the next one still owes this.
		if (stale !== undefined) staleTold = true;
		return { message: { customType: context.BOARD_CONTEXT_TYPE, content, display: false } };
	});

	// The card's lane, and nothing else: admission is the only thing the board can refuse (#1173).
	// A card-less member is owed the two verbs that give it a card, a seat is owed nothing, and a
	// solo board is not leashed — the gate decides which of those it is from the same facts the tool
	// list is synced from, so an unavailable tool and a refused call are never two different stories.
	// Nothing needs re-deriving after a card write: no set moves, and the next call reads the lane.
	pi.on("tool_call", async (event, ctx) => {
		const seated = (await seatHeld(ctx)) !== undefined;
		const reason = await laneRefusal(ctx, event.toolName, event.input, seated);
		return reason === undefined ? undefined : { block: true, reason };
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep the newest.
	pi.on("context", async (event) => {
		const { isBoardContext } = await deferred.boardContext.get();
		const { retainNewest } = await deferred.notice.get();
		const kept = retainNewest(event.messages, isBoardContext);
		return kept ? { messages: kept } : undefined;
	});

	pi.on("session_shutdown", () => {
		// The chip's tick stops first, and synchronously: nothing the seat armed outlives this call (#1407).
		leadRuntime?.disarm();
		// The close is bounded and backgrounded; the host gets nothing to await (#1201).
		void page.closeAll().catch(() => {});
	});

	/**
	 * The round's tool's one read only this half can answer (#1607): the seat's four sections.
	 *
	 * Built in `doors.ts` from the session and the record that are already here, and handed to the mail
	 * half by the entry's wiring — so `team state` and the turn line it is owed by read one `leadFacts`.
	 */
	return { doors: roundDoors({ session, defer: deferred, pi }) };
}
