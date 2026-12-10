/**
 * The board's tools: one per noun.
 *
 * `board` is the collection and never names a card; `card` is one card, by the id every one of its verbs
 * names. A model picks a tool by whether it has an id, which is the one rule the two surfaces share, and
 * a verb belongs to exactly one of them. What a call *does* lives in `lib/record/workflow/dispatch.ts` and
 * `lib/record/workflow/card-dispatch.ts` — so this module is the surface: the names, the schemas, the text the
 * prompt budget measures, and the transcript hooks `render.ts` owns.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Deliver } from "../../lib/record/session/client.ts";
import { BOARD_TOOL, CARD_TOOL } from "../../lib/host/tool-names.ts";
import { ROUND_CLOSED } from "../../lib/base/round.ts";
import type { BoardSession } from "./card/session.ts";
import type { BoardDeferred } from "./index.ts";
import type { VerifyRun } from "./card/answer.ts";
import { BOARD_VERBS, CARD_VERBS, verbHelp } from "../../lib/record/workflow/actions.ts";
import { type BoardArgs, BoardParams, type CardArgs, CardParams } from "./card/params.ts";
import { renderBoardCall, renderBoardResult, renderCardCall, renderCardResult } from "./render.ts";

/**
 * The two tools' descriptions: what the noun is, and the verbs that act on it.
 *
 * Each opens with the round's rule (`lib/base/round.ts`), because the tools are registered in every
 * session and the one thing a session on no team must know is that the surface is closed and where
 * the door is. The rule is stated in the description and answered at the call (`card/call.ts`), from
 * the same sentence, so a model that plans against the text and a call that arrives without it are
 * told the same thing twice rather than two different things once.
 *
 * Exported, with the guidelines and snippets, so the surface budget in `test/prompt-budget.test.ts`
 * measures the text that is really registered instead of a second copy of it. The verbs are stated once,
 * in the tables `actions.ts` owns.
 */
export const BOARD_DESCRIPTION =
	`${ROUND_CLOSED} The shared feature list for this repository: one card per feature, which any session ` +
	`reads and writes. ${verbHelp(BOARD_VERBS)}`;

export const CARD_DESCRIPTION =
	`${ROUND_CLOSED} One card, by the id every verb names: its lane, owner, contract, notes, and the offer ` +
	`to a peer. ${verbHelp(CARD_VERBS)}`;

/**
 * The workflow itself: the order a card moves in, the lane count, and the offer.
 *
 * No verb doc can say the order, because each one owns a single verb — the gates are what a session gets
 * wrong on its own, and a checklist that stops at `execute` leaves the review to a paragraph a model
 * reads only when it reaches `done`. The order lives on `card` because that is the tool a session works a
 * card with; the board's three are the round's, which a lead does alone. Everything else a bullet used to
 * say is stated once by the field or the verb it is about — a `blocked` card's resume is the `blocker`
 * parameter's sentence, `dependsOn`'s refusal is its own parameter's, and "in `execute` they are the
 * write boundary" closes `paths`. Repeating one here costs every request for nothing, which is what the
 * ceiling in `test/prompt-budget.test.ts` is for: one idea per bullet, and none of them already said.
 */
export const CARD_GUIDELINES = [
	"`take` a card, design it in plan mode, `contract` it, `present` it, `advance` to `execute`; `present` again before `done`.",
	"Edit only what you hold, sign only another's: `hand` it on, `release` it, or `release from` a stopped owner's.",
	"An offer in your mail is nobody's: `take` it, then plan it.",
];

/** The board's three: the round, the lane count, and the role that signs. */
export const BOARD_GUIDELINES = [
	"`read round` is the lead's: who is here, and what needs a decision.",
	"Note each phase, and release a card you stop holding, so the lane count means what it says.",
	"The seat is the role that presents and lands; `/lead take` holds it.",
];

/** The one line in the system prompt's tool list: the verbs, and nothing they do. */
export const BOARD_SNIPPET = `The shared feature list for this repository: ${BOARD_VERBS.actions.join(", ")}.`;

export const CARD_SNIPPET = "One card by id: its lane, contract, notes, and the offer to a peer.";

export function registerTools(
	pi: ExtensionAPI,
	runtime: BoardSession,
	deps: { notify?: Deliver; verify?: VerifyRun; defer: BoardDeferred },
): void {
	pi.registerTool({
		name: BOARD_TOOL,
		label: "Board",
		// Registered active, like every tool this pack ships: the list answers whether the build has the
		// surface, never whether this session may use it. What closes it is the sentence in the
		// description and the refusal in `card/call.ts`, which share their words.
		description: BOARD_DESCRIPTION,
		promptSnippet: BOARD_SNIPPET,
		promptGuidelines: BOARD_GUIDELINES,
		parameters: BoardParams,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// The state read is the session's own: the door asks for it through the input rather than
			// importing the surface, and loading it here keeps it off the registration graph. The dispatch
			// loads the same way, through the entry's own record: the bare word reads the same call, and one
			// deferral site per module is `test/deferrals.test.ts`'s rule.
			const { runAction } = await deps.defer.dispatch.get();
			return runAction({
				pi,
				runtime,
				ctx,
				deps,
				args: params as BoardArgs,
				readState: async (input) =>
					(await deps.defer.stateRead.get()).readState(input, { load: () => deps.defer.leadContext.get() }),
			});
		},
		renderCall: renderBoardCall,
		renderResult: renderBoardResult,
	});
	pi.registerTool({
		name: CARD_TOOL,
		label: "Card",
		// Active with the board: one registration rule for the two halves of one surface.
		description: CARD_DESCRIPTION,
		promptSnippet: CARD_SNIPPET,
		promptGuidelines: CARD_GUIDELINES,
		parameters: CardParams,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// The dispatch loads per call, as the board's does: the tool exists before any call does, so
			// nothing about a verb's run is worth paying at registration.
			const { runCard } = await import("./card/card-dispatch.ts");
			return runCard({ pi, runtime, ctx, deps, args: params as CardArgs });
		},
		renderCall: renderCardCall,
		renderResult: renderCardResult,
	});
}
