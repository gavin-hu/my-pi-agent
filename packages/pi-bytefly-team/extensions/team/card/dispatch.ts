/**
 * What one collection call does: `list`, `add` and `sweep` — the three verbs that name no card.
 *
 * They were the `board` tool's until #1607, when the split by "did you type an id" cost a tool and a
 * page. A card's own life is `card-dispatch.ts`'s, and the preamble both dispatches share — the actor,
 * the store, the writer, the proofs — is `call.ts`'s, so this module is one switch and the bodies only a
 * collection verb has.
 *
 * `tools.ts` keeps what a call *is* — its registration and the text a model reads — while everything
 * between a call's arguments and its result lives here.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { CARD_VERBS } from "../tool/verbs.ts";
import { type BoardDetails, refusal } from "./answer.ts";
import { type CallDeferred, type CallResult, type CallSeams, openCall } from "./call.ts";
import type { BoardStore } from "./door.ts";
import type { CardArgs } from "./params.ts";
import { formatCard } from "./row.ts";
import type { Lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { BoardSessionBase } from "./session-base.ts";

/** The deferred modules a collection call reads, typed by the modules themselves. */
interface DispatchDeferred extends CallDeferred {
	listing: Lazy<typeof import("./listing.ts")>;
	archive: Lazy<typeof import("./archive.ts")>;
	teammate: Lazy<typeof import("../roster/name.ts")>;
}

/** The session a collection call answers as: every method plus the slice it loads. */
type DispatchSession = BoardSessionBase & { defer: DispatchDeferred };

/** What one collection call hands its dispatch: the tool's seams, the session it answers, and the arguments. */
export interface ActionInput {
	pi: ExtensionAPI;
	runtime: DispatchSession;
	ctx: ExtensionContext;
	/** The dispatch's own seams: the notice it owes a person, and the check it runs for a sign. */
	deps: CallSeams;
	args: CardArgs;
	/**
	 * The board's own command asking for the screen body: a read a person scans, not a report a model reads.
	 *
	 * It rides the call rather than the arguments because it is not something a caller may ask *for*: a
	 * `screen` field on `args` would be a verb field the schema does not publish, and `openCall`'s
	 * `strayField` would refuse it one level before the read that honours it — correctly, since every
	 * other field on a read is a question about which cards, and this one is about which surface.
	 */
	screen?: true;
}

/**
 * One collection action, dispatched: the result the transcript prints, or the refusal that wrote nothing.
 *
 * A collection verb names no card, so `openCall` is given no id reader — and the three verbs are the
 * ones `runCard` refuses to run, which is the one place the split between the two dispatches is decided.
 */
export async function runAction(input: ActionInput): Promise<CallResult> {
	const { args } = input;
	const opening = await openCall(CARD_VERBS, input);
	if (!opening.ok) return opening.result;
	const call = opening.call;
	try {
		switch (call.action) {
			case "list": {
				// The four answers live with the reads behind them, loaded on the call that asks for one.
				// The roster is passed rather than read there: a rename is a fact about the bus, so the
				// listing asks it once, and the rows carry the live name while the rollup folds the rest.
				// The plan store goes the same way: only a read that names one card stats a plan.
				const { read } = await call.runtime.defer.listing.get();
				return await read(
					call.store,
					call.action,
					call.me,
					args,
					() => call.runtime.roster(call.ctx.cwd),
					call.runtime.defer,
					input.screen === true,
				);
			}
			case "add":
				return await add(call.store, call.me, args, call.now);
			case "sweep": {
				// One verb, two arities: `id` sets one card aside, `olderThan` sweeps the bound. Both at once
				// asks for two errands, which `archiveCards` refuses. The archive lives with the sweep it runs,
				// loaded when it is called.
				const { archiveCards } = await call.runtime.defer.archive.get();
				return await archiveCards(call.store, call.me, { card: args.id, olderThan: args.olderThan }, call.now);
			}
			default:
				// Only a collection verb reaches this dispatch; anything else is a routing bug rather than a
				// call, so it is refused in the words the schema would have used.
				return refusal(call.action, call.me, `\`${call.action}\` names a card: pass \`id\`.`);
		}
	} catch (error) {
		return refusal(call.action, call.me, messageOf(error));
	}
}

/** `add`: the only collection verb that creates a card. */
async function add(store: BoardStore, me: BoardDetails["me"], args: CardArgs, now: number): Promise<CallResult> {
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
