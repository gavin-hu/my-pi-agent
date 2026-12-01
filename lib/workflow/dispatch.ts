/**
 * What one `board` call does: the action it names, resolved into the store's write, the notice it
 * owes, and the result the transcript prints.
 *
 * One responsibility, and this sentence is what keeps it one: `tools.ts` keeps what a call *is* —
 * its registration and the text a model reads — while everything between a call's arguments and its
 * result lives here.
 */

import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Card } from "../board/card.ts";
import { cardArg, normalizeCardId } from "../board/card.ts";
import type { Verification } from "../board/contract.ts";
import type { Lane } from "../board/lane.ts";
import { movableLanes } from "./transitions.ts";
import { resolveEffectiveCwd } from "../env.ts";
import { attempt, messageOf } from "../errors.ts";
import { listOf } from "../format.ts";
import { busLoaded, createDeliver, type Deliver } from "../session/client.ts";
import { BOARD_TOOL } from "../tool-names.ts";
import { textResult } from "../tool-result.ts";
import { ACTION_FIELDS, BOARD_ACTIONS, normalizeBoardAction } from "./actions.ts";
import { type BoardDetails, refusal } from "./answer.ts";
import { planForContract } from "./artifact.ts";
import type { BoardStore, MutateResult } from "./door.ts";
import type { LandingVerdict } from "./answer.ts";
import type { BoardArgs } from "./params.ts";
import { ranClause } from "./round-text.ts";
import { CLAIM_NEXT, formatCard } from "./row.ts";
import type { CardOp } from "./answer.ts";
import { actorOf, type BoardSession } from "./session.ts";
import type { VerifyRun } from "./answer.ts";

/**
 * The run a spot-check records, loaded at the first one: a board that never signs a card pays nothing
 * for the process seam it would need, and the registration graph stays where it is.
 */

/** What one call hands its dispatch: the tool's seams, the session it answers, and the arguments. */
export interface ActionInput {
	pi: ExtensionAPI;
	runtime: BoardSession;
	ctx: ExtensionContext;
	/** The dispatch's own seams: the notice it owes a person, and the check it runs for a sign. */
	deps: { notify?: Deliver; verify?: VerifyRun };
	/** The read that prints the seat's line unfitted: the surface's module, handed in rather than reached. */
	readState: (input: {
		runtime: BoardSession;
		ctx: ExtensionContext;
		me: BoardDetails["me"];
	}) => Promise<ReturnType<typeof textResult<BoardDetails>>>;
	args: BoardArgs;
}

/** One action, dispatched: the result the transcript prints, or the refusal that wrote nothing. */
export async function runAction(input: ActionInput): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	const { pi, runtime, ctx, deps, args } = input;
	const action = normalizeBoardAction(args.action);
	if (!action) {
		return refusal(
			"list",
			{ label: "board" },
			`unknown action "${String(args.action)}"; use ${BOARD_ACTIONS.join(", ")}.`,
		);
	}
	// The actor names every refusal below, and reading it fails like anything else can: a
	// failure is a refusal carrying the tool's own name, not a call the transcript cannot draw.
	const known = await attempt(runtime.who(ctx, ctx.cwd));
	if ("error" in known) return refusal(action, { label: BOARD_TOOL }, known.error);
	const me = actorOf(known.value);
	/** What `store.mutate` should be told about the card's plan, proved the way the tool proves it. */
	const proofOf = (store: BoardStore, rawCard: string | undefined, lane?: Lane, declared?: string) =>
		import("./proof.ts").then((m) => m.moveProofs(runtime, ctx.cwd, store, rawCard, lane, pi, declared));
	/** The crossing this call can make, bound to its context once. */
	const cross = (result: MutateResult) => runtime.cross(ctx, result).catch(() => undefined);
	/**
	 * The run a spot-check records, when the card's contract names a command.
	 *
	 * The board executes nothing of its own: this call is the run, and the record it hands the
	 * store is evidence rather than an instruction. A card whose contract names nothing costs
	 * no process at all — the read is the same one `mutate` is about to make.
	 */
	const verifiedFor = async (
		store: BoardStore,
		rawCard: string | undefined,
		root: string | undefined,
	): Promise<{ verified: Verification } | { error: string } | undefined> => {
		const id = rawCard === undefined ? undefined : normalizeCardId(rawCard);
		if (id === undefined) return undefined;
		const card = await store.read(id).catch(() => undefined);
		if (card === undefined) return undefined;
		// The gate and the run are `lib/workflow/verify.ts`'s, so this door and the person's ask one
		// body where the command may start — the tree it runs in and the seams it uses are the only
		// things each knows. A close by instruction is the person's word, so no `override` is asked for
		// here: a presentation is a run, and the word that waives the gate is typed at the keyboard.
		const module = await import("./verify.ts");
		return module.spotCheck({
			card,
			actor: me,
			config: store.config(),
			// The note the sign will carry: the gate refuses one the card cannot keep before the
			// command starts, so a too-long note costs no run.
			note: args.note,
			// The tree the review names, or the session's own: `root` is the card's worktree (or a checkout
			// at its commit) when the signer is not in it. It is read now rather than taken from the store: a
			// store opened before `worktree enter` keeps the checkout it was opened on, so its root is the
			// wrong answer exactly when the reviewer has moved — `ctx.cwd` never moves at all.
			cwd: root === undefined ? resolveEffectiveCwd(ctx.cwd) : resolve(resolveEffectiveCwd(ctx.cwd), root),
			run: deps.verify ?? module.defaultVerifyRun(),
			now: () => runtime.now(),
			tree: module.treeOf(pi),
		});
	};
	try {
		// Before the join and before a card is read: a refused call has written nothing, so it
		// cannot have enlisted this session as a teammate on its way to the refusal. The guard is the
		// call's own — no registration path reads it — so it loads on the first call that asks.
		const { strayField } = await import("../stray-fields.ts");
		const stray = strayField(action, args, ACTION_FIELDS);
		if (stray !== undefined) return refusal(action, me, stray);
		const store = await runtime.store(ctx.cwd);
		const now = runtime.now();
		// The bus's name for the card's holder, read once for the whole call: every refusal that names a
		// holder prints it, and so does the row a write returns. `list` and `add` have no holder to name
		// — one shows the roster it already read, the other makes a card nobody holds yet — so they pay
		// nothing for it, and a bus that cannot answer leaves it absent for the rules to fall back.
		const ownerLabel =
			action === "list" || action === "add" || action === "state"
				? undefined
				: await runtime.holderLabel(ctx.cwd, args.card);
		const labelled = ownerLabel === undefined ? {} : { ownerLabel };
		// One writer for every operation that names a card: the label rides both the op, which the rules
		// read, and the report, which prints the row — so a case cannot write one half and forget the
		// other, and the six arguments every one of them repeats are written once. `at` is the moment the
		// write is stamped: the call's own, except a spot-check's, which stamps after the command it ran.
		const write = async <Op extends CardOp>(
			op: Op,
			report: Parameters<typeof import("./writes.ts").mutate>[6] = {},
			at = now,
		) => {
			const { mutate } = await import("./writes.ts");
			return await mutate(store, action, me, at, args, { ...op, ...labelled }, { ...report, ...labelled });
		};
		switch (action) {
			case "list": {
				// The four answers live with the reads behind them, loaded on the call that asks for one.
				// The roster is passed rather than read there: a rename is a fact about the bus, so the
				// listing asks it once, and the rows carry the live name while the rollup folds the rest.
				// The plan store goes the same way: only a listing that names one card stats a plan, and
				// a card holds a name, so the store is what turns it back into a file.
				const { read } = await import("./listing.ts");
				return await read(
					store,
					action,
					me,
					args,
					now,
					() => runtime.roster(ctx.cwd),
					() => runtime.planDir(ctx.cwd),
				);
			}
			case "add":
				return await add(store, me, args, now);
			case "state":
				return await input.readState({ runtime, ctx, me });
			case "claim": {
				// A card's owner is a name peers resolve, so a claim belongs to a session the bus holds. The
				// question is the same one the tool list asks, asked again here because membership can go
				// inside a turn — a peer's `/team leave`, a record the heartbeat pruned — and with no bus
				// loaded there is no team to be on, so the solo board claims as it always has.
				// Loaded here, not at registration: a session that never claims pays nothing for it.
				if (busLoaded(pi)) {
					const { NOT_ON_TEAM, onTeam } = await import("./join.ts");
					if (!(await onTeam(runtime, ctx))) return refusal("claim", me, NOT_ON_TEAM);
				}
				return await write({ kind: "claim" }, { next: CLAIM_NEXT });
			}
			case "release":
				return await write({ kind: "release" }, { cross });
			case "reclaim":
				// The op carries what the bus says about the holder: the rule lets a peer take a card back
				// only from a session that has stopped, and the lead from anybody. A reclaim that takes the
				// card from somebody owes them a sentence, and it describes the card as it was.
				const { reclaimOp } = await import("./writes.ts");
				return await write(await reclaimOp(runtime, store, args.card, ctx.cwd), {
					cross,
					notice: async (card: Card, result) => {
						const { deliverNotice } = await import("./notices.ts");
						const previous = result.ok && result.previous !== undefined ? result.previous : card;
						return await deliverNotice({
							kind: "reclaim",
							card: previous,
							lead: store.config().lead,
							by: me.label,
							ctx,
							deliver: deps.notify ?? createDeliver(pi),
							audience: { roster: () => runtime.roster(ctx.cwd), now: () => runtime.now() },
						});
					},
				});
			case "move": {
				const arg = cardArg(args.card);
				if ("error" in arg) return refusal(action, me, arg.error);
				// The proof and the holder fact take the caller's own spelling by name and normalize
				// inside, so this guard words the refusal and nothing is re-spelled here.
				const lane = args.lane;
				if (lane === undefined) {
					return refusal(action, me, `move needs a target lane: ${listOf(movableLanes())}.`);
				}
				// A landing the card names is validated before the chain is read: a bad argument costs no git
				// call, and the check that needs the branch stays in the rule.
				const declaration =
					args.landed === undefined ? undefined : await closingDeclaration(store, args.card, args.landed, me, lane);
				if (declaration !== undefined && "error" in declaration) return refusal(action, me, declaration.error);
				const { artifact: proved, landed } =
					lane === "execute" || lane === "done"
						? await proofOf(store, args.card, lane, declaration === undefined ? undefined : declaration.sha)
						: {};
				// Decided here, not in `applyOp`: the write must not import the landing module, so the
				// instruction arrives as an answer beside the verdict it answers for.
				const instruction =
					args.override === undefined
						? undefined
						: await closingInstruction(store, args.card, args.override, me, lane, landed);
				const op: CardOp = {
					kind: "move",
					lane,
					...(args.blockedBy === undefined ? {} : { blockedBy: args.blockedBy }),
					...(args.blocker === undefined ? {} : { blocker: args.blocker }),
					...(proved === undefined ? {} : { artifact: proved }),
					...(landed === undefined ? {} : { landed }),
					...(instruction === undefined ? {} : { instruction }),
					// A close is where a signed card went, and the lead may make it for a holder the bus
					// has lost: the one fact that door needs, read only for a `done`.
					...(lane === "done"
						? await (await import("./writes.ts")).holderFact(runtime, store, args.card, ctx.cwd)
						: {}),
				};
				return await write(op, { cross });
			}
			case "note":
				return await write({ kind: "note", text: args.note });
			case "contract": {
				// The store is resolved here, and the path proved where the rule asks: only a caller holding the
				// working directory can say where the plan store is, and only the locked pass can say whether
				// the file is still there when the write lands.
				const file = args.path;
				const planDir = file === undefined ? undefined : await runtime.planDir(ctx.cwd);
				const plan = planDir === undefined || file === undefined ? undefined : () => planForContract(planDir, file);
				// The peer is the one session that knows its wording is ready, so the same write tells the lead — by
				// its record, else by the seat's holder, whose label is the address a team name is not. A lease this
				// read cannot answer is no seat rather than no notice: the record is the board's, not the card's.
				const notice = async (card: Card): Promise<{ line?: string }> => {
					const { deliverNotice } = await import("./notices.ts");
					const { readSeat } = await import("./seat-lease.ts");
					const read = await readSeat(store.dir).catch(() => undefined);
					return await deliverNotice({
						kind: "ready",
						card,
						lead: store.config().lead,
						ctx,
						deliver: deps.notify ?? createDeliver(pi),
						audience: { roster: () => runtime.roster(ctx.cwd), now: () => runtime.now() },
						...(read?.kind === "lease" ? { seat: read.lease.holder } : {}),
					});
				};
				return await write(
					{
						kind: "contract",
						...(plan === undefined ? {} : { artifact: plan }),
						goal: args.goal,
						acceptance: args.acceptance,
						scopeOut: args.scopeOut,
						verify: args.verify,
					},
					{ notice },
				);
			}
			case "approve":
			case "review": {
				// A signature is a person's judgement, so this call presents what it ran and signs nothing:
				// the request is the card's, and `/board sign` is the hand that answers it.
				// The plan proof and the run are the same two facts the sign used to carry — the report a
				// person reads — and a red check still writes nothing, which is what keeps it from asking.
				const artifact = action === "approve" ? (await proofOf(store, args.card)).artifact : undefined;
				const evidence = action === "review" ? await verifiedFor(store, args.card, args.root) : undefined;
				if (evidence !== undefined && "error" in evidence) return refusal(action, me, evidence.error);
				// The moment the ask is stamped: read after the run, because the presentation is evidence
				// for a card at this moment — a reading taken before the command would stamp the ask before
				// the run it carries, and `signStale` would let a person sign a card that moved during it.
				const at = runtime.now();
				const ran = ranClause(evidence?.verified);
				return await write(
					{
						kind: "present",
						sign: action,
						text: args.note,
						...(artifact === undefined ? {} : { artifact }),
						...(evidence === undefined ? {} : { verified: evidence.verified }),
					},
					// The word that turns the report into a signature, said where the reader is: a person's
					// keystroke is the only pen, and this call cannot pretend to be one. What ran is printed
					// beside it, because the run is the evidence the person is being asked to weigh.
					{ next: `presented${ran} · a person signs it: \`/board sign ${String(args.card)}\`` },
					at,
				);
			}
			case "edit": {
				if (
					args.title === undefined &&
					args.paths === undefined &&
					args.type === undefined &&
					args.breaking === undefined &&
					args.priority === undefined &&
					args.dependsOn === undefined
				) {
					return refusal(action, me, "edit needs a title, paths, type, breaking, priority, or dependsOn.");
				}
				return await write(
					{
						kind: "edit",
						title: args.title,
						paths: args.paths,
						type: args.type,
						breaking: args.breaking,
						priority: args.priority,
						dependsOn: args.dependsOn,
					},
					// An edit that changes an `execute` card's paths changes what it holds: the diff
					// claims what it added and releases what it removed.
					{ cross },
				);
			}
			case "shelve": {
				// The bound is a spelling a person writes: `bound.ts` parses it and words the refusal, because
				// "nothing was shelved" is this door's promise rather than the sweep's.
				const { shelfWidth } = await import("./bound.ts");
				const width = args.until === undefined ? undefined : shelfWidth(args.until);
				if (width !== undefined && "error" in width) return refusal(action, me, width.error);
				return await write({ kind: "shelve", note: args.note, ...(width === undefined ? {} : { until: width.ms }) });
			}
			case "unshelve":
				return await write({ kind: "unshelve" });
			case "drop":
				const { dropCard } = await import("./writes.ts");
				return await dropCard(store, me, args, now, cross, ownerLabel);
			case "land": {
				// The seat's one verb: its own module (the fixed argv and the undo are more than a dispatch
				// carries), loaded so a session that never lands pays nothing.
				const { landCardDoor } = await import("./land-door.ts");
				// The lease, and how this door spells a holder's id: the record is the identity, and the word a
				// refusal prints is resolved from the roster this call already pays for. A bus that cannot be read
				// answers the id's tail rather than a refusal that cannot be worded.
				const seat = async () => {
					const { readSeat } = await import("./seat-lease.ts");
					const { namedRows, wordFor } = await import("../team/teammate.ts");
					const lease = await runtime.store(ctx.cwd);
					const rows = namedRows((await runtime.roster(ctx.cwd).catch(() => undefined)) ?? []);
					return {
						read: await readSeat(lease.dir),
						namer: (id: string) => wordFor(id, rows),
						now: runtime.now(),
					};
				};
				const landed = await landCardDoor({ pi, runtime, ctx, me, seat, card: args.card });
				return landed.kind === "landed"
					? textResult(landed.text, { action, me, card: landed.card })
					: refusal(action, me, landed.error, landed.card);
			}
			case "archive":
				// The archive action lives with the sweep it runs, loaded when it is called.
				const { archiveCards } = await import("./archive.ts");
				return await archiveCards(store, me, args, now);
		}
	} catch (error) {
		return refusal(action, me, messageOf(error));
	}
}

/**
 * The instruction a close may carry, or the reason it is refused.
 *
 * Here rather than in `steps.ts` because the write must import no landing module: the decision is
 * made where the chain was read (the lazily loaded `proof.ts`) and this is its other half — the one
 * fact `proof.ts` cannot know, which is who is asking.
 */
async function closingInstruction(
	store: BoardStore,
	rawCard: string | undefined,
	raw: string,
	actor: BoardDetails["me"],
	lane: Lane,
	verdict: LandingVerdict | undefined,
): Promise<{ text: string } | { error: string } | undefined> {
	const { instructionFor } = await import("./landing.ts");
	const arg = cardArg(rawCard);
	const card = "error" in arg ? undefined : await store.read(arg.id);
	if (card === undefined) return undefined;
	return instructionFor({
		card,
		raw,
		actor,
		lead: store.config().lead,
		target: lane,
		...(verdict === undefined ? {} : { verdict }),
	});
}

/**
 * The landing a close may name, or the reason it is refused.
 *
 * Its other half is `proof.ts`'s: the shape and the permission are decided here because only this
 * side knows who is asking, and the chain's three checks are the rule's, where the branch was read.
 */
async function closingDeclaration(
	store: BoardStore,
	rawCard: string | undefined,
	raw: string,
	actor: BoardDetails["me"],
	lane: Lane,
): Promise<{ sha: string } | { error: string } | undefined> {
	const { declarationFor } = await import("./landing.ts");
	const arg = cardArg(rawCard);
	const card = "error" in arg ? undefined : await store.read(arg.id);
	if (card === undefined) return undefined;
	return declarationFor({ card, raw, actor, lead: store.config().lead, target: lane });
}

/** `add`: the only action that creates a card. */
async function add(
	store: BoardStore,
	me: BoardDetails["me"],
	args: BoardArgs,
	now: number,
): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	// Loaded here rather than at registration: `add` is the only caller, and a session that
	// never adds a card pays nothing for the argument boundary.
	const { createInput } = await import("./input.ts");
	const parsed = createInput({
		title: args.title,
		paths: args.paths,
		type: args.type,
		breaking: args.breaking,
		priority: args.priority,
		note: args.note,
	});
	if ("error" in parsed) return refusal("add", me, parsed.error);
	const card = await store.create(parsed.input, me, now);
	return textResult(formatCard(card), { action: "add", me, card });
}
