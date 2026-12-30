/**
 * The round's two tools: one per noun.
 *
 * `card` is the board and one card by id — the collection's three verbs (`list`, `add`, `sweep`) and a
 * card's fifteen — and `team` is the round's people, its mail and the seat (`mail/tools.ts`). They were
 * three tools across three entries until #1607: a model picked by whether it had an id, which is
 * mechanical rather than a difference anyone has to learn, and the mail's `session` was a third name for
 * the same subject.
 *
 * What a call *does* lives in `card/dispatch.ts`, `card/card-dispatch.ts` and `mail/tools.ts` — so this
 * module is the surface: the name, the schema, the text the prompt budget measures, and the transcript
 * hooks `tui/render.ts` owns.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Deliver } from "./session/client.ts";
import { createDispatchTrigger } from "./round/doors.ts";
import { CARD_TOOL } from "./tool/names.ts";
import { ROUND_SCOPE } from "./tool/round.ts";
import type { BoardSession } from "./card/session.ts";
import type { BoardDeferred } from "./deferred.ts";
import type { VerifyRun } from "./card/answer.ts";
import { CARD_VERBS, normalize, verbHelp } from "./tool/verbs.ts";
import type { TeamGate } from "./session/membership.ts";
import { mirrorResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { startToolProgress } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import { type CardArgs, CardParams } from "./card/params.ts";
import { CardOutput } from "./card/output.ts";
import { renderCardCall, renderCardResult } from "./tui/render.ts";

/**
 * The card's description: what the noun is, and the verbs that act on it.
 *
 * It opens with the round's rule (`extensions/team/tool/round.ts`): both `card` and `team` belong to
 * team mode and are offered only after `/team join`. The rule is stated in the description and the
 * call gate refuses outside the team in the same words, so a model that plans against the text and a
 * call that arrives without it are told the same thing twice rather than two different things once.
 *
 * Exported, with the guidelines and snippet, so the surface budget can
 * measure the text that is really registered instead of a second copy of it. The verbs are stated once,
 * in the table `tool/verbs.ts` owns; the opening sentence states only the id split that `verbHelp`
 * cannot.
 */
export const CARD_DESCRIPTION = `${ROUND_SCOPE} The board and one card: \`list\`, \`add\` and \`sweep\` name no card, \`sweep\` also taking \`id\`, and every other verb names one by \`id\`. ${verbHelp(CARD_VERBS)}`;

/**
 * The workflow itself: the order a card moves in, the lane count, and the offer.
 *
 * No verb doc can say the order, because each one owns a single verb — the gates are what a session gets
 * wrong on its own, and a checklist that stops at `execute` leaves the review to a paragraph a model
 * reads only when it reaches `done`. Everything else a bullet used to say is stated once by the field or
 * the verb it is about — a blocked card's `resume` is `why`'s sentence in `params.ts`, both list fields
 * (`paths`, `dependsOn`) state in their own sentence how to clear them, and "in `execute` they are the
 * write boundary" closes `paths`.
 */
export const CARD_GUIDELINES = [
	"A card's own life starts at `take`.",
	"`take`, `contract`, `present`; approval opens `execute`; spot-check sign; only seat lands `done`.",
	"Edit only what you hold, sign only another's.",
	"An offer in your mail is nobody's: `take` it, then plan it.",
];

/** The one line in the system prompt's tool list: the nouns, and nothing they do. */
export const CARD_SNIPPET = "The board and one card by id: list, add, sweep, then a card's own verbs.";

export function registerTools(
	pi: ExtensionAPI,
	runtime: BoardSession,
	deps: {
		notify?: Deliver;
		verify?: VerifyRun;
		defer: BoardDeferred;
		teamGate: TeamGate;
	},
): void {
	const dispatch = createDispatchTrigger(pi, runtime, deps.defer);
	pi.on("session_start", async (_event, ctx) => {
		await dispatch(ctx, false);
	});
	pi.on("agent_settled", async (_event, ctx) => {
		await dispatch(ctx, false);
	});
	pi.registerTool({
		name: CARD_TOOL,
		label: "Card",
		// Registered inactive: the member tools reconcile both round tools into the active list in
		// team mode, and the execute gate refuses a stale solo call in the same words.
		defaultActive: false,
		description: CARD_DESCRIPTION,
		promptSnippet: CARD_SNIPPET,
		promptGuidelines: CARD_GUIDELINES,
		parameters: CardParams,
		outputSchema: CardOutput,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",
		async execute(_toolCallId, params, _signal, onUpdate, ctx) {
			const gate = await deps.teamGate(ctx);
			if (gate !== undefined) {
				const action = normalize(CARD_VERBS, (params as { action?: unknown }).action) ?? CARD_VERBS.actions[0];
				const { refusal } = await import("./card/answer.ts");
				return mirrorResult(refusal(action, { label: "solo" }, gate, undefined, "not-in-team"));
			}
			startToolProgress(onUpdate);
			// The dispatch loads per call, as the collection's does: the tool exists before any call does,
			// so nothing about a verb's run is worth paying at registration.
			const { runCard } = await import("./card/card-dispatch.ts");
			// The collection's dispatch is the record's own site, so both halves of one `card` call are one
			// load (#1193): the call awaits the entry's load rather than starting a second.
			const result = await runCard({
				pi,
				runtime,
				ctx,
				deps: {
					...deps,
					dispatch: () => deps.defer.dispatch.get(),
					afterWrite: (ctx) => dispatch(ctx, true),
				},
				args: params as CardArgs,
			});
			return mirrorResult(result);
		},
		renderCall: renderCardCall,
		renderResult: renderCardResult,
	});
}
