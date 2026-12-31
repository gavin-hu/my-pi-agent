/**
 * What one `card` call does: the verb it names, resolved into the store's write, the notice it owes,
 * and the result the transcript prints.
 *
 * Fifteen verbs, and every one of them names one card: `show` reads it, `take` and `release` change
 * who holds it, `resume` opens the lane its facts allow or lifts the park that closed the last one,
 * `close` ends a card in `execute` recording the merge, `contract` and `present` write the promises a
 * gate reads, `resign` drops a spot-check the trunk outgrew, `hand` gives it away, and `park`/`drop`
 * take it out of the round. The
 * collection is `dispatch.ts`'s, and the preamble both share — the actor, the store, the writer, the
 * proofs — is `call.ts`'s, so this module is one switch and the bodies only a card verb has.
 *
 * The one rule the two halves share: every card verb names an id, the collection verbs never do. So the id is
 * required by the schema and read once here, and every verb below is a decision about that one card
 * rather than a question about whether one was meant.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { cardArg, cardRef, type Card, holds } from "../board/card.ts";
import { signNext } from "../board/contract.ts";
import { penHand, signMark } from "../board/sign.ts";
import { parkEscalation } from "../escalation/ledger.ts";
import { effectiveAuthority } from "../board/settings.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { repoStateFor } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { createDeliver } from "../session/client.ts";
import { textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { CARD_VERBS, type CardAction } from "../tool/verbs.ts";
import type { Verification } from "../board/verification.ts";
import { refusal } from "./answer.ts";

import { type CallResult, type CallSeams, deliverFor, type Opened, openCall } from "./call.ts";
import { handCard } from "./hand.ts";
import type { CardArgs } from "./params.ts";
import { reviewGate } from "./lead.ts";
import { claimNext } from "./row.ts";
import { claimTreeNote, worktreePremise, worktreeRequiredRefusal } from "./worktree.ts";
import type { BoardSession } from "./session.ts";
import type { WriteReport } from "./writes.ts";

/** What one call hands the card's dispatch: the tool's seams, the session, and the arguments. */
export interface CardInput {
	pi: ExtensionAPI;
	runtime: BoardSession;
	ctx: ExtensionContext;
	/** `dispatch` is the collection's half of this tool, loaded through the entry's one record. */
	deps: CallSeams & { dispatch: () => Promise<typeof import("./dispatch.ts")> };
	args: CardArgs;
}

/** One opened `card` call: what the verb helpers below are handed. */
type CardCall = Opened<CardAction, CardArgs, BoardSession["defer"]>;

/** One action, dispatched: the result the transcript prints, or the refusal that wrote nothing. */
export async function runCard(input: CardInput): Promise<CallResult> {
	// The collection's three verbs name no card, so they are the other dispatch's; a call that names one
	// of them here is routed before `openCall` reads an id it does not have.
	const verb = (input.args as { action?: unknown }).action;
	if (verb === "list" || verb === "add" || verb === "sweep") {
		// The entry's record is the one site that loads it: a second `import()` here would be the pair
		// #1193 refuses, and the two halves of one noun are one call's worth of code either way.
		const { runAction } = await input.deps.dispatch();
		return runAction(input);
	}
	const opening = await openCall(CARD_VERBS, input, (args: CardArgs) => args.id);
	if (!opening.ok) return opening.result;
	const call = opening.call;
	const { args } = input;
	const raw = call.card;
	if (raw === undefined) {
		return refusal(call.action, call.me, 'card needs an id: pass `id`, e.g. "4" or "#4".');
	}
	try {
		switch (call.action) {
			case "show": {
				// The one read: the card, its lane, its owner, its contract and its notes. The roster and the
				// plan store are handed in rather than reached for, so the read says what it needs.
				const { showCard } = await call.runtime.defer.listing.get();
				return await showCard(
					call.store,
					call.action,
					call.me,
					raw,
					call.now,
					() => call.runtime.roster(call.ctx.cwd),
					() => call.runtime.planDir(call.ctx.cwd),
					call.runtime.defer,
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
					return refusal(call.action, call.me, "edit needs a title, paths, type, breaking, priority, or dependsOn.");
				}
				return await call.write(
					{
						kind: "edit",
						title: args.title,
						paths: args.paths,
						type: args.type,
						breaking: args.breaking,
						priority: args.priority,
						dependsOn: args.dependsOn,
					},
					// An edit that changes an `execute` card's paths changes what it holds: the write path's
					// crossing diffs them. Its retirement sentence is `mutate`'s, read from the write's own
					// locked cards rather than a pre-read a concurrent sign could make stale.
				);
			}
			case "take": {
				// A team member takes a card: the actor names the holder, and membership is what lets
				// the card reach peers and mail.
				const state = await repoStateFor(call.pi, effectiveCwdOf(call.ctx));
				const required = call.store.config().worktreeRequired;
				if (required) {
					const premise = worktreePremise(state);
					if (premise !== undefined) return refusal(call.action, call.me, worktreeRequiredRefusal(premise));
				}
				const note = required ? undefined : claimTreeNote(state);
				const proof = await call.proofOf(raw);
				return await call.write(
					{ kind: "claim", ...(proof?.artifact === undefined ? {} : { artifact: proof.artifact }) },
					{ next: (card) => (note === undefined ? claimNext(card) : `${claimNext(card)}\n${note}`) },
				);
			}
			case "release": {
				const from = typeof args.from === "string" ? args.from.trim() : "";
				// Without `from` this is the holder letting go of its own card; with it, the caller is taking
				// a card back and names the holder it means, which the rule then has to allow.
				if (from === "") return await call.write({ kind: "release" });
				return await releaseFrom(call, raw, from);
			}
			case "resume":
				return await resumeCard(call, raw, args);
			case "close":
				return await closeCard(call, raw, args);
			case "park":
				return await park(call, raw, args);
			case "note":
				return await call.write({ kind: "note", text: args.note });
			case "contract":
				return await contract(call, args);
			case "verify":
				return await verifyCard(call, raw, args);
			case "present":
				return await presentCard(call, raw, args);
			case "approve":
				return await approveCard(call, raw, args);
			case "review":
				return await reviewCard(call, raw, args);
			case "resign":
				return await resignCard(call, raw);
			case "hand": {
				const proof = await call.proofOf(raw);
				return await handCard({
					pi: call.pi,
					runtime: call.runtime,
					ctx: call.ctx,
					deps: call.deps,
					me: call.me,
					now: call.now,
					store: call.store,
					labelled: call.labelled,
					id: raw,
					to: typeof args.to === "string" ? args.to.trim() : "",
					note: typeof args.note === "string" ? args.note : undefined,
					...(proof?.artifact === undefined ? {} : { artifact: proof.artifact }),
				});
			}
			case "drop": {
				const { dropCard } = await call.runtime.defer.writes.get();
				const dropped = await dropCard(call.store, call.me, raw, call.now, call.cross, call.ownerLabel);
				if ((dropped as { isError?: boolean }).isError !== true) {
					await call.deps.afterWrite?.(call.ctx).catch(() => undefined);
				}
				return dropped;
			}
			case "land": {
				// The seat's one verb: its own module (the fixed argv and the undo are more than a dispatch
				// carries), loaded so a session that never lands pays nothing.
				const { landCardDoor, landSeatFrom } = await import("./land-door.ts");
				const { landNotice } = await import("./land-notice.ts");
				// The lease, the roster the word is resolved from and the clock: one body, because `/board land`
				// asks the same three of the same session and a second copy would be the one to drift.
				const seat = () => landSeatFrom(call.runtime, call.store, call.ctx.cwd);
				// The same chat status line `/board land` draws: this door and that one share the phases, the
				// clock and the final word, and differ only in the hand asking.
				const notice = landNotice(call.ctx, raw);
				try {
					const landed = await landCardDoor({
						pi: call.pi,
						runtime: call.runtime,
						ctx: call.ctx,
						me: call.me,
						seat,
						card: raw,
						phase: notice.show,
					});
					if (landed.kind === "landed") {
						notice.finish("done");
						return textResult(landed.text, { action: call.action, me: call.me, card: landed.card });
					}
					notice.finish("stopped");
					return refusal(call.action, call.me, landed.error, landed.card);
				} catch (error) {
					notice.finish("stopped");
					throw error;
				}
			}
			default:
				// The collection's three verbs are routed to their own dispatch above; anything else reaching
				// here is a routing bug, and a sentence is a better answer than a crash.
				return refusal(call.action, call.me, `\`${call.action}\` names a card: pass \`id\`.`);
		}
	} catch (error) {
		return refusal(call.action, call.me, messageOf(error));
	}
}

/**
 * `release ... from <holder>`: take a card back from the session that holds it.
 *
 * Authority is a field and a rule, not a verb: the store's `reclaim` decides who may take a card this
 * way — the holder itself, the person, the lead from anyone, and anybody else only from a session the
 * bus says has stopped. What this end adds is the one thing the rule cannot know: that the caller named
 * the holder it meant, so a release aimed at the card's old owner is refused before it writes.
 */
async function releaseFrom(call: CardCall, raw: string, from: string): Promise<CallResult> {
	const card = await call.store.read(raw).catch(() => undefined);
	const holder = card?.owner;
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	if (holder === undefined) return refusal(call.action, call.me, `${raw} has no owner to release it from.`, card);
	const named = (holder.id !== undefined && holder.id === from) || holder.label === from;
	if (!named) {
		return refusal(call.action, call.me, `${raw} is ${holder.label}'s, not ${from}'s.`, card);
	}
	// The bus fact the rule reads: a peer may take a card back only from a session that has stopped, and
	// the lead from anybody. A reclaim that takes it from somebody owes them a sentence describing the
	// card as it was.
	const { reclaimOp } = await call.runtime.defer.writes.get();
	return await call.write(await reclaimOp(call.runtime, call.store, raw, call.ctx.cwd), {
		notice: async (current, result) => {
			const { deliverNotice } = await call.runtime.defer.notices.get();
			const previous = result.ok && result.previous !== undefined ? result.previous : current;
			return await deliverNotice({
				kind: "reclaim",
				card: previous,
				by: call.me.label,
				ctx: call.ctx,
				deliver: call.deps.notify ?? createDeliver(call.pi),
				audience: { roster: () => call.runtime.roster(call.ctx.cwd), now: () => call.runtime.now() },
			});
		},
	});
}

/** `resume`: the lane the card's facts open — off a park, off the shelf, or from `plan` once approved. */
async function resumeCard(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const arg = cardArg(raw);
	if ("error" in arg) return refusal(call.action, call.me, arg.error);
	const card = await call.store.read(raw).catch(() => undefined);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	// An owned card's resume is work resumed: with `team.worktree.required` on it takes the same tree
	// the claim does. A shelved pool card has no owner and no work, so it unshelves as before.
	if (card.lane !== "backlog" && call.store.config().worktreeRequired) {
		const premise = worktreePremise(await repoStateFor(call.pi, effectiveCwdOf(call.ctx)));
		if (premise !== undefined) return refusal(call.action, call.me, worktreeRequiredRefusal(premise), card);
	}
	// A park is not a lane move: the ruling is recorded and the lane is the one the card's facts allow.
	if (card.lane === "blocked") return await lift(call, raw, card, args);
	// A shelved pool card comes back the same way and moves nothing else, so nothing else is asked.
	if (card.lane === "backlog" && card.waiting !== undefined) return await call.write({ kind: "unshelve" });
	// `why` is the park's ruling: a card that is not parked has nothing for it to answer.
	if (args.why !== undefined) {
		return refusal(
			call.action,
			call.me,
			`${cardRef(card.id)} is in ${card.lane}; \`why\` is the ruling a blocked card waits for.`,
			card,
		);
	}
	if (card.lane !== "plan") {
		const route =
			card.lane === "execute" ? "`close` ends it" : card.lane === "backlog" ? "`take` it first" : "it is finished";
		return refusal(call.action, call.me, `${cardRef(card.id)} is in ${card.lane}; ${route}.`, card);
	}
	// Entering `execute` owes the plan proof every entry into that lane owes.
	const { artifact: proved } = await call.proofOf(raw, "execute");
	const op = {
		kind: "move" as const,
		lane: "execute" as const,
		...(proved === undefined ? {} : { artifact: proved }),
	};
	return await call.write(op);
}

/** `close`: end a card in `execute`, recording the merge the caller names. */
async function closeCard(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const arg = cardArg(raw);
	if ("error" in arg) return refusal(call.action, call.me, arg.error);
	const card = await call.store.read(raw).catch(() => undefined);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	if (card.lane !== "execute") {
		const ref = cardRef(card.id);
		const route =
			card.lane === "plan"
				? "write the plan with `plan` action `write`, approve it with `plan` action `present`, then record it with `contract` and `card present`; an approval opens `execute`"
				: card.lane === "blocked"
					? "`resume` lifts it first"
					: card.lane === "backlog"
						? "`take` it first"
						: "it is finished";
		const sentence = card.lane === "blocked" ? `${ref} is parked; ${route}.` : `${ref} is in ${card.lane}; ${route}.`;
		return refusal(call.action, call.me, sentence, card);
	}
	if (args.landed !== undefined && args.instruction !== undefined) {
		return refusal(call.action, call.me, "`close` names one ending: `landed` or `instruction`, not both.", card);
	}
	// A landing the card names is validated before the chain is read: a bad argument costs no git call,
	// and the check that needs the branch stays in the rule.
	const declaration = args.landed === undefined ? undefined : await call.closingDeclaration(raw, args.landed, "done");
	if (declaration !== undefined && "error" in declaration) return refusal(call.action, call.me, declaration.error);
	const { artifact: proved, landed } = await call.proofOf(
		raw,
		"done",
		declaration === undefined ? undefined : declaration.sha,
	);
	// Decided here, not in `applyOp`: the write must not import the landing module, so the instruction
	// arrives as an answer beside the verdict it answers for.
	const instruction =
		args.instruction === undefined ? undefined : await call.closingInstruction(raw, args.instruction, "done", landed);
	const { holderFact } = await call.runtime.defer.writes.get();
	const op = {
		kind: "move" as const,
		lane: "done" as const,
		...(proved === undefined ? {} : { artifact: proved }),
		...(landed === undefined ? {} : { landed }),
		...(instruction === undefined ? {} : { instruction }),
		// A close is where a signed card went, and the lead may make it for a holder the bus has lost: the
		// one fact that door needs, read only for a `done`.
		...(await holderFact(call.runtime, call.store, raw, call.ctx.cwd)),
	};
	return await call.write(op);
}

/** `park`: set a card aside, in its lane or in the pool, with the one line saying why. */
async function park(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const arg = cardArg(raw);
	if ("error" in arg) return refusal(call.action, call.me, arg.error);
	if (args.why === undefined)
		return refusal(call.action, call.me, "`park` needs `why`: the line saying what it waits on.");
	const card = await call.store.read(raw).catch(() => undefined);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	// The bound is a spelling a person writes: `bound.ts` parses it and words the refusal, because
	// "nothing was parked" is this door's promise rather than the sweep's.
	const { shelfWidth } = await import("./bound.ts");
	const width = args.until === undefined ? undefined : shelfWidth(args.until);
	if (width !== undefined && "error" in width) return refusal(call.action, call.me, width.error);
	const until = width === undefined ? {} : { until: width.ms };
	// A pool card is set aside where it is; an owned card is parked in `blocked`, which is the lane's own
	// move and asks the brake's rules.
	if (card.owner === undefined) {
		if (args.reason !== undefined) {
			return refusal(
				call.action,
				call.me,
				"a pool card is set aside and asks nobody: `park` takes no `reason` here.",
				card,
			);
		}
		return await call.write({ kind: "shelve", note: args.why, ...until });
	}
	const pen = effectiveAuthority(call.store.config().authority, card.contract);
	const escalated = parkEscalation({ authority: pen, actor: call.me, rawReason: args.reason });
	if ("error" in escalated) return refusal(call.action, call.me, escalated.error, card);
	return await call.write({
		kind: "move",
		lane: "blocked",
		why: args.why,
		reason: args.reason,
		...until,
	});
}

/**
 * What `resume` does to a card in `blocked`: record the ruling and enter the lane it opens.
 *
 * A park is the one state a caller cannot leave by naming a lane — the way back is the one the card's
 * own facts allow, which is why the proof is taken here as every entry into `execute` takes it.
 */
async function lift(call: CardCall, raw: string, card: Card, args: CardArgs): Promise<CallResult> {
	// A pool card is held by nobody, so its way back is the pool's own field rather than a lane.
	if (card.owner === undefined) return await call.write({ kind: "unshelve" });
	// The ruling is read before the lock, in the step's own words: a sentence the card cannot hold
	// should cost nothing, and the step asks the same function under the write.
	if (args.why !== undefined) {
		const { normalizeRuling } = await import("./decide.ts");
		const why = normalizeRuling(args.why);
		if ("error" in why) return refusal(call.action, call.me, why.error);
	}
	// Lifting a park may re-enter `execute`, which owes the plan proof every entry into that lane owes.
	const proof = await call.proofOf(raw);
	return await call.write({
		kind: "decide",
		...(args.why === undefined ? {} : { why: args.why }),
		...(proof?.artifact === undefined ? {} : { artifact: proof.artifact }),
	});
}

/** `contract`: the plan file and the four promises a person's approval covers. */
async function contract(call: CardCall, args: CardArgs): Promise<CallResult> {
	// The store is resolved here, and the path proved where the rule asks: only a caller holding the
	// working directory can say where the plan store is, and only the locked pass can say whether the
	// file is still there when the write lands.
	const { planForContract } = await import("./artifact.ts");
	const fields = args.contract;
	const file = fields?.path;
	const planDir = file === undefined ? undefined : await call.runtime.planDir(call.ctx.cwd);
	const plan = planDir === undefined || file === undefined ? undefined : () => planForContract(planDir, file);
	// The peer is the one session that knows its wording is ready, so the same write tells the lead — by
	// its record, else by the seat's holder, whose label is the address a team name is not.
	const notice = async (card: import("../board/card.ts").Card): Promise<{ line?: string }> => {
		const { deliverNotice } = await call.runtime.defer.notices.get();
		const { readSeat } = await call.runtime.defer.seatLease.get();
		const read = await readSeat(call.store.dir).catch(() => undefined);
		return await deliverNotice({
			kind: "ready",
			card,
			ctx: call.ctx,
			deliver: call.deps.notify ?? createDeliver(call.pi),
			audience: { roster: () => call.runtime.roster(call.ctx.cwd), now: () => call.runtime.now() },
			...(read?.kind === "lease" ? { seat: read.lease.holder } : {}),
		});
	};
	const verify = fields?.verify === undefined || fields.verify === "" ? call.store.config().gate : fields.verify;
	return await call.write(
		{
			kind: "contract",
			...(plan === undefined ? {} : { artifact: plan }),
			goal: fields?.goal,
			acceptance: fields?.acceptance,
			scopeOut: fields?.scopeOut,
			verify,
			...(fields?.authority === undefined ? {} : { authority: fields.authority }),
			...(fields?.deps === undefined ? {} : { deps: fields.deps }),
			...(fields?.tests === undefined ? {} : { tests: fields.tests }),
			...(fields?.paths === undefined ? {} : { paths: fields.paths }),
		},
		{ notice },
	);
}

/**
 * `present`: ask for the signature this card's lane owes — and sign nothing.
 *
 * One verb over the two gates, because the lane already knows which one is open and a caller that had to
 * name it could name the wrong one: a card in `plan` presents its contract and its plan, and a card past
 * `execute` presents the run it finished. A signature is somebody else's judgement, so this call presents
 * what it ran and writes the request; `/board sign`, the seat on a `lead` board, or an independent
 * reviewer for a plain review answers it.
 */
async function presentCard(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const card = await call.store.read(raw);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	const { ranClause } = await import("../roster/round-text.ts");
	const { signOfLane } = await import("./signs.ts");
	const sign = signOfLane(card);
	if (sign === undefined) {
		return refusal(
			call.action,
			call.me,
			`${raw} is in ${card.lane}; a signature is asked for in plan or execute.`,
			card,
		);
	}
	// The plan proof and the fresh verify run are the two facts a presentation carries; a presentation
	// never starts a process itself: `card verify` ran it and left the evidence in the session cache.
	const artifact = sign === "approve" ? (await call.proofOf(raw)).artifact : undefined;
	let evidence: { verified: Verification } | undefined;
	if (sign === "review") {
		const fresh = await freshEvidence(call, raw, args.root, call.takeVerification(raw, args.root));
		if ("error" in fresh) return refusal(call.action, call.me, fresh.error, card);
		evidence = { verified: fresh.verified };
	}
	const at = call.now;
	const ran = ranClause(evidence?.verified);
	// A review signs the merge's words as well as the run: the subject is derived here, printed for the
	// signer, and re-derived by `land` so the artifact nobody can repair is the one the pen read.
	const subject = sign === "review" ? (await import("./land-subject.ts")).landSubject(card) : undefined;
	const written = await call.write(
		{
			kind: "present",
			sign,
			text: args.note,
			...(artifact === undefined ? {} : { artifact }),
			...(evidence === undefined ? {} : { verified: evidence.verified }),
		},
		// The word that turns the report into a signature, said where the reader is: one hand answers it,
		// and which hand is the board's setting and this session's seat (`penHand`, `board/sign.ts`), never
		// a sentence's guess — a `lead` board sent a session to a keyboard it did not need.
		{
			next: `presented${ran}${subject === undefined ? "" : `\nsubject: ${subject}`} · ${signNext(raw, penHand(call.me, effectiveAuthority(call.store.config().authority, card.contract)), sign)}`,
		},
		at,
	);
	// The gate the result names, so the todo nudge can tell a run from a request: `present` is the one verb
	// whose effect depends on the lane it was asked in.
	return { ...written, details: { ...written.details, sign } };
}

/**
 * `sign`: the session's word, where `/board sign` is the keyboard's.
 *
 * `signWord` picks the gate the same way the command does, and the gate's own rule (asked inside the
 * write) decides whether this session may spend the pen at all, or answer a plain review as an
 * independent reviewer — so the hands answer one rule, and a refusal names the hand the board and the
 * seat actually give. The run is the one a presentation already recorded: this call starts no process,
 * which is what keeps a spot-check evidence somebody produced rather than a claim the signer invented,
 * and what lets a seat sign work it did not run.
 *
 */
/**
 * `resign`: drop the spot-check a moved trunk outgrew, so the run can be made again at the tip.
 *
 * The rule owns every refusal — the lane, the holder, and whether there is a spot-check to drop — so
 * this door reads the card only for the sentence that follows: a successful re-sign leaves the card
 * owing a presentation, and naming the two calls that finish it is the whole point of the verb. The
 * hand that signs is `signNext`'s, as it is on every other surface that names one.
 */
async function resignCard(call: CardCall, raw: string): Promise<CallResult> {
	const card = await call.store.read(raw);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	const hand = signNext(raw, penHand(call.me, effectiveAuthority(call.store.config().authority, card.contract)));
	return await call.write(
		{ kind: "resign" },
		{
			next: `the spot-check is dropped, and the contract and its approval stand: \`card present ${raw}\` makes the run at this tip, and ${hand}.`,
		},
	);
}

/** Consume a session verification and prove it still names the tree the card is in. */
async function freshEvidence(
	call: CardCall,
	raw: string,
	root: string | undefined,
	cached: Verification | undefined,
): Promise<{ verified: Verification } | { error: string }> {
	if (cached === undefined) {
		return {
			error: `${cardRef(raw)} has no fresh verify run for this tree — call \`card verify ${raw}${root === undefined ? "" : ` root: ${JSON.stringify(root)}`}\` first, then retry.`,
		};
	}
	const cwd = call.verificationRoot(root);
	const { treeOf } = await import("./verify.ts");
	const facts = await treeOf(call.pi, call.store.config().landMode)(cwd).catch(() => undefined);
	if (facts !== undefined) {
		if (facts.dirty !== undefined && facts.dirty.length > 0) {
			return {
				error: `the fresh verify run is stale: the tree now has uncommitted work — rerun \`card verify ${raw}\`.`,
			};
		}
		if (cached.sha !== undefined && facts.sha !== undefined && cached.sha !== facts.sha) {
			return {
				error: `the fresh verify run is stale: the tree moved from ${cached.sha.slice(0, 8)} to ${facts.sha.slice(0, 8)} — rerun \`card verify ${raw}\`.`,
			};
		}
		if (cached.tree !== undefined && facts.tree !== undefined && cached.tree !== facts.tree) {
			return { error: `the fresh verify run is stale: the tree changed — rerun \`card verify ${raw}\`.` };
		}
	}
	return { verified: cached };
}

/** `verify`: the one verb that runs the contract's acceptance command, remembering its evidence in-session. */
async function verifyCard(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const card = await call.store.read(raw).catch(() => undefined);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	if (card.contract?.verify === undefined) {
		return refusal(call.action, call.me, `${cardRef(card.id)} has no contract verify command to run.`, card);
	}
	// The holder or the seat verifies the run it presents; a peer runs its own as the
	// independent reviewer, whose gate is the review's and whose evidence is its own.
	const mode = holds(card, call.me) || call.me.seat !== undefined ? "present" : "reviewer";
	const evidence = await call.verifiedFor(call.store, raw, args.root, mode);
	if (evidence === undefined) {
		return refusal(call.action, call.me, `${cardRef(card.id)} has no contract verify command to run.`, card);
	}
	if ("error" in evidence) return refusal(call.action, call.me, evidence.error, card);
	call.rememberVerification(raw, evidence.verified, args.root);
	return textResult(
		`Verified ${cardRef(card.id)}: ${evidence.verified.cmd} exited ${evidence.verified.exit} in ${evidence.verified.root ?? "this tree"}.`,
		{ action: call.action, me: call.me, card, verified: evidence.verified },
	);
}

/** The signature notice shared by `approve` and `review`. */
function signatureNotice(call: CardCall, at: number): WriteReport {
	return {
		notice: async (current, result) => {
			if (!result.ok || (result.notice !== "approve" && result.notice !== "review")) return undefined;
			const { settleNotice } = await call.runtime.defer.notices.get();
			const settled = await settleNotice({
				store: call.store,
				card: current,
				kind: result.notice,
				actor: call.me,
				ctx: call.ctx,
				deliver: deliverFor(call.pi, call.deps),
				at,
				by: signMark(call.me).by,
				audience: {
					roster: () => call.runtime.roster(call.ctx.cwd),
					now: () => call.runtime.now(),
				},
			});
			return { ...(settled.card === undefined ? {} : { card: settled.card }), line: settled.line };
		},
	};
}

/** `approve`: the plan's contract approval, as the pen allows; no process runs. */
async function approveCard(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const card = await call.store.read(raw);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	const artifact = (await call.proofOf(raw)).artifact;
	const written = await call.write(
		{
			kind: "approve",
			...(artifact === undefined ? {} : { artifact }),
			...(args.note === undefined ? {} : { text: args.note }),
		},
		signatureNotice(call, call.now),
		call.now,
	);
	return { ...written, details: { ...written.details, sign: "approve" } };
}

/** `review`: the spot-check; an independent reviewer consumes its own fresh `verify` run. */
async function reviewCard(call: CardCall, raw: string, args: CardArgs): Promise<CallResult> {
	const card = await call.store.read(raw);
	if (card === undefined) return refusal(call.action, call.me, `${cardRef(raw)} does not exist.`);
	const authority = effectiveAuthority(call.store.config().authority, card.contract);
	let verified: Verification | undefined;
	let ran = false;
	const gate = reviewGate(card, call.me, args.note, call.ownerLabel, authority);
	if (!("error" in gate) && gate.authority === "reviewer") {
		const fresh = await freshEvidence(call, raw, args.root, call.takeVerification(raw, args.root));
		if ("error" in fresh) return refusal(call.action, call.me, fresh.error, card);
		verified = fresh.verified;
		ran = true;
	}
	const at = ran ? call.runtime.now() : call.now;
	const written = await call.write(
		{
			kind: "review",
			...(args.note === undefined ? {} : { text: args.note }),
			...(verified === undefined ? {} : { verified }),
		},
		signatureNotice(call, at),
		at,
	);
	return { ...written, details: { ...written.details, sign: "review" } };
}
