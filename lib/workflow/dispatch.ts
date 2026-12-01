/**
 * What one `board` call does: the verb it names, resolved into the store's write, the notice it owes,
 * and the result the transcript prints.
 *
 * Five verbs, and every one of them is about the collection: `read` shows it, `state` prints this
 * session's standing, `add` puts a card in the pool, `seat` takes or hands the role that signs, and
 * `archive` folds finished cards away. A card's own life is `card-dispatch.ts`'s, and the preamble both
 * dispatches share — the actor, the store, the writer, the proofs — is `call.ts`'s, so this module is
 * one switch and the bodies only a `board` verb has.
 *
 * `tools.ts` keeps what a call *is* — its registration and the text a model reads — while everything
 * between a call's arguments and its result lives here.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../core/errors.ts";
import { createDeliver } from "../session/client.ts";
import { textResult } from "../host/tool-result.ts";
import { BOARD_VERBS } from "./actions.ts";
import { type BoardDetails, refusal } from "./answer.ts";
import { type CallResult, type CallSeams, openCall } from "./call.ts";
import type { BoardStore } from "./door.ts";
import type { BoardArgs } from "./params.ts";
import { formatCard } from "./row.ts";
import { seatAnswer } from "./seat-answer.ts";
import type { BoardSession } from "./session.ts";

/** What one call hands its dispatch: the tool's seams, the session it answers, and the arguments. */
export interface ActionInput {
	pi: ExtensionAPI;
	runtime: BoardSession;
	ctx: ExtensionContext;
	/** The dispatch's own seams: the notice it owes a person, and the check it runs for a sign. */
	deps: CallSeams;
	/** The read that prints the seat's line unfitted: the surface's module, handed in rather than reached. */
	readState: (input: { runtime: BoardSession; ctx: ExtensionContext; me: BoardDetails["me"] }) => Promise<CallResult>;
	args: BoardArgs;
}

/** One action, dispatched: the result the transcript prints, or the refusal that wrote nothing. */
export async function runAction(input: ActionInput): Promise<CallResult> {
	const { readState, args } = input;
	const opening = await openCall(BOARD_VERBS, input);
	if (!opening.ok) return opening.result;
	const call = opening.call;
	try {
		switch (call.action) {
			case "read": {
				// The four answers live with the reads behind them, loaded on the call that asks for one.
				// The roster is passed rather than read there: a rename is a fact about the bus, so the
				// listing asks it once, and the rows carry the live name while the rollup folds the rest.
				// The plan store goes the same way: only a read that names one card stats a plan.
				const { read } = await import("./listing.ts");
				return await read(call.store, call.action, call.me, args, () => call.runtime.roster(call.ctx.cwd));
			}
			case "add":
				return await add(call.store, call.me, args, call.now);
			case "state":
				return await readState({ runtime: call.runtime, ctx: call.ctx, me: call.me });
			case "seat": {
				// The board's role, from the board's own door: `/lead` is the mode's way in, and this is
				// the round's — a session that wants the role without the mode takes it here, and a lead
				// can hand it to a peer in one write.
				const answer = await seatAnswer({
					session: call.runtime,
					store: call.store,
					pi: call.pi,
					ctx: call.ctx,
					me: call.me,
					deliver: call.deps.notify ?? createDeliver(call.pi),
					now: call.now,
					verb: args.verb,
					to: args.to,
					steal: args.steal,
				});
				return answer.ok
					? textResult(answer.text, { action: "seat", me: call.me })
					: refusal("seat", call.me, answer.error);
			}
			case "archive": {
				// The archive lives with the sweep it runs, loaded when it is called. `board`'s is the
				// sweep: one finished card is the card tool's verb, so this form names a bound and no id.
				const { archiveCards } = await import("./archive.ts");
				return await archiveCards(call.store, call.me, { olderThan: args.olderThan }, call.now);
			}
		}
	} catch (error) {
		return refusal(call.action, call.me, messageOf(error));
	}
}

/** `add`: the only `board` verb that creates a card. */
async function add(store: BoardStore, me: BoardDetails["me"], args: BoardArgs, now: number): Promise<CallResult> {
	// Loaded here rather than at registration: `add` is the only caller, and a session that never adds
	// a card pays nothing for the argument boundary.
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
