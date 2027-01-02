/**
 * The round's session and turn events: the once-per-session read, the turn line, the card's lane
 * gate, the context trim and the shutdown close. Registration only; the state they read is the
 * lead wiring and lane gate they are handed.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Claims } from "../card/claims.ts";
import type { BoardSession } from "../card/session.ts";
import type { BoardDeferred } from "../deferred.ts";
import type { BoardPage } from "../page/lifecycle.ts";
import { boardWorkspacePages } from "../page/workspace.ts";
import type { RoundGate } from "./gate.ts";
import type { RoundLeadWiring } from "./lead.ts";

/** What the round's event handlers need from the composition around them. */
export interface RoundEventsDeps {
	pi: ExtensionAPI;
	session: BoardSession;
	page: BoardPage;
	deferred: BoardDeferred;
	claims: Claims | undefined;
	outsideGit(ctx: ExtensionContext): Promise<string | undefined>;
	lead: RoundLeadWiring;
	gate: RoundGate;
	setSessionId(id: string): void;
	setCtx(ctx: ExtensionContext): void;
}

export function registerRoundEvents(input: RoundEventsDeps): void {
	const { pi, session, page, deferred, claims, outsideGit, lead, gate, setSessionId, setCtx } = input;
	/** Whether the first turn has read this session's cards, so later turns do not read them again. */
	let read = false;
	/** Whether this session has heard the rules' clause about a moved tree. */
	let staleTold = false;

	pi.on("session_start", async (_event, ctx) => {
		const next = ctx.sessionManager.getSessionId();
		setSessionId(next);
		setCtx(ctx);
		read = false;
		staleTold = false;
		gate.resetCaches();
		// A page left alive by a replaced session takes this module's implementation and the
		// current session's viewer/notifier; no shared entry means no page module load here.
		if (boardWorkspacePages().list().length > 0) await page.refresh(ctx).catch(() => undefined);
		if ((await outsideGit(ctx)) !== undefined) return;
		if (!(await gate.memberForGate(ctx))) return;
		// The rules' baseline is taken here rather than at the first write, which is where the guard used to
		// load: a tree that moves after that write is refused, and one that moved before it is accepted
		// whole, so the sentence the guard prints would be a promise the process never kept (#1172).
		// Deferred, so the entry's static closure count does not grow (scripts/entry-graph.test.ts).
		await deferred.staleNote.get().then((note) => note.prime(session));
		// A session starts on whatever the record says, which for most sessions is no seat at all: the
		// runtime reads it and stands down, and a session that does hold one gets its chip and tool set
		// without waiting for a turn (#1133 — nothing on the branch can be a stale copy of this).
		await lead.seatHeld(ctx);
	});

	// A tree jump rebuilds the history from the branch it landed on, so the line a jump went back
	// behind is gone from the transcript: reading again is what puts it back, once.
	pi.on("session_tree", async (_event, ctx) => {
		setCtx(ctx);
		read = false;
		staleTold = false;
		gate.resetCaches();
		if ((await outsideGit(ctx)) !== undefined) return;
		if (!(await gate.memberForGate(ctx))) return;
		// The tree landed on another branch, which may or may not hold the seat: the same gate, so a jump
		// onto a seat branch from a process that never seated still narrows and draws the chip.
		await lead.seatHeld(ctx);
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
		gate.resetCaches();
		if ((await outsideGit(ctx)) !== undefined) return undefined;
		// Both round tools are team-mode tools: a solo session gets no turn line and no board side
		// effect — stale-rule read, claim reconcile, ended sweep or dispatch — before membership.
		if (!(await gate.memberForGate(ctx))) return undefined;
		// The seat's line is paid every turn, because the round moves and the hatch has to be
		// in front of the model before it meets a refusal. It replaces the once-per-session
		// line rather than stacking with it: one `board-context` message is kept.
		// Membership is every team session's, not the seat's (#1133, #1173): the reconcile runs every
		// turn so the chip cannot outlive a lease, and a session off the team keeps its own tools — a
		// board open beside somebody's own editing is no leash.
		const holding = await lead.seatHeld(ctx);
		// The store's one word about a seat this session does not hold: who has it, or why the record
		// cannot be read. It rides the line the turn already pays, so a lapsed seat is a fact the next
		// `/lead` acts on rather than a silence.
		const away = holding === undefined ? lead.situation() : undefined;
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
		const owned = await gate.ownedForGate(ctx);
		const reconciled =
			owned === undefined
				? undefined
				: await deferred.claims
						.get()
						.then((claimRules) => claimRules.reconcileClaims(claims ?? claimRules.busClaims(pi), ctx, owned, session));
		const context = await deferred.boardContext.get();
		// The sweep runs before any line is composed, so the seat's facts and a member's held read both
		// see the board it left. It catches its own failures and releases only other owners' cards, so
		// this session's held list is unchanged by it.
		const swept = await deferred.ended.get().then((ended) => ended.releaseEnded(session, ctx));
		if (holding !== undefined) {
			const leadContext = await deferred.leadContext.get();
			const factsRead = await leadContext.leadFacts(session, ctx);
			// The line is dropped rather than carried when the read raised: it is paid every turn, and the
			// door behind it (`team state`) is where a reader asked, so that is the refusal the error goes in.
			const line = "error" in factsRead ? undefined : leadContext.buildLeadContext(factsRead.facts);
			return line === undefined
				? undefined
				: { message: { customType: context.BOARD_CONTEXT_TYPE, content: line, display: false } };
		}
		if (read && stale === undefined) return undefined;
		const held = await gate.heldForGate(ctx);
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
	// A card-less member is owed the two verbs that give it a card, and a seat is owed nothing; solo
	// mode returns before the gate, so an unavailable tool and a refused call are never two stories.
	// Nothing needs re-deriving after a card write: no set moves, and the next call reads the lane.
	pi.on("tool_call", async (event, ctx) => {
		if (!(await gate.memberForGate(ctx))) return undefined;
		const seated = (await lead.seatHeld(ctx)) !== undefined;
		const reason = await gate.laneRefusal(ctx, event.toolName, event.input, seated);
		return reason === undefined ? undefined : { block: true, reason };
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep the newest.
	pi.on("context", async (event) => {
		const { isBoardContext } = await deferred.boardContext.get();
		const { retainNewest } = await deferred.notice.get();
		const kept = retainNewest(event.messages, isBoardContext);
		return kept ? { messages: kept } : undefined;
	});

	pi.on("session_shutdown", (event, ctx) => {
		// The chip's tick stops first, and synchronously: nothing the seat armed outlives this call (#1407).
		lead.disarm();
		// The close is bounded and backgrounded; the host gets nothing to await (#1201). A workspace
		// page survives a replacement session; only quit (or an explicit close) ends it here.
		void page.closeAll(ctx, event.reason).catch(() => {});
	});
}
