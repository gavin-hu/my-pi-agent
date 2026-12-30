/**
 * The round's lane gate: the per-turn card and membership reads and the one refusal the tool
 * table gives. The event wiring composes it; its caches live and clear beside the handlers that
 * ask them, not in the entry's registration body.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { busLoaded } from "../session/client.ts";
import type { Card } from "../board/card.ts";
import type { BoardDeferred } from "../deferred.ts";
import type { BoardSession } from "../card/session.ts";
import { CARD_TOOL, TEAM_TOOL } from "../tool/names.ts";

/** The calls that can move the set of cards this session holds; the table's entries are disjoint. */
export const MOVING_TOOLS: readonly string[] = [TEAM_TOOL, CARD_TOOL];

/** What the lane gate reads from the round around it. */
export interface RoundGateDeps {
	pi: ExtensionAPI;
	session: BoardSession;
	deferred: BoardDeferred;
	outsideGit(ctx: ExtensionContext): Promise<string | undefined>;
}

/** The gate's per-turn caches and its one refusal, over the dependencies already wired. */
export interface RoundGate {
	/** Clear the per-part-of-turn reads: called at a turn start, branch jump or moving call. */
	resetCaches(): void;
	/** The held cards, read at most once per part of a turn. */
	ownedForGate(ctx: ExtensionContext): Promise<Card[] | undefined>;
	/** The same read without finished cards. */
	heldForGate(ctx: ExtensionContext): Promise<Card[] | undefined>;
	/** Membership, read at most once per part of a turn. */
	memberForGate(ctx: ExtensionContext): Promise<boolean>;
	/** Why the lane refuses this call, or `undefined` when it has no card of this session's to judge. */
	laneRefusal(ctx: ExtensionContext, toolName: string, input: unknown, seated: boolean): Promise<string | undefined>;
}

export function createRoundGate(input: RoundGateDeps): RoundGate {
	const { pi, session, deferred, outsideGit } = input;
	/** The cards this session holds, as the write gate reads them: one scan for the part of a turn
	 * that judges writes. */
	let heldNow: Card[] | undefined;
	/** Whether this session is on the team, read once per part of a turn for the gate's licence. */
	let memberNow: boolean | undefined;
	/** The worktree premise the gate read for this part of a turn, keyed by the effective root. */
	let treeNow: { root: string; premise: string | undefined } | undefined;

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
		const root = effectiveCwdOf(ctx);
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
		if (!busLoaded(pi)) {
			memberNow = false;
			return memberNow;
		}
		const { onTeam } = await deferred.join.get();
		memberNow = await onTeam(session, ctx).catch(() => false);
		return memberNow;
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

	/** Clear the per-part-of-turn reads, as the start, a jump or a turn boundary does. */
	const resetCaches = (): void => {
		heldNow = undefined;
		memberNow = undefined;
		treeNow = undefined;
	};

	return { resetCaches, ownedForGate, heldForGate, memberForGate, laneRefusal };
}
