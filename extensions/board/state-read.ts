/**
 * `board state`: the seat's four sections, unfitted — the read the dispatch hands `state` to.
 *
 * The turn line is capped by design, so the facts it counts need a door that prints them whole, and
 * this is it: the same `leadFacts` the line is built from, rendered by `leadState`, so the line and
 * the door cannot describe one board two ways. Its own module because `actions.ts` is at the line
 * bar and this is one read with one refusal sentence — a verb that only reads has no business in
 * the dispatch's write path.
 *
 * Loaded with `import()` by the dispatch: a session that never asks for the state pays nothing for
 * the module, and the entry's registration graph does not move.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { textResult } from "../../lib/tool-result.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import { refusal } from "./result.ts";
import type { BoardDetails } from "./types.ts";

/**
 * What `state` says when the seat's read raised: the step it was in, and the error it got.
 *
 * A refusal rather than an empty state: the line a turn carries is dropped when the read fails, and a
 * door that printed the same emptiness would read as a board with nothing on it. It names the step
 * because the sentence this replaced blamed the board for every failure, and a store every other verb
 * reads is the one thing the read usually proves is fine — the next door says which it was (#1079).
 */
export function stateUnreadable(error: string): string {
	return `the seat's read raised, so there is no state to print — ${error}. That is one read, not a verdict on the board: \`board list\` reads the same store`;
}

/** What the read needs: the session, its context, and the actor a refusal answers as. */
export interface StateInput {
	runtime: BoardSession;
	ctx: ExtensionContext;
	me: BoardDetails["me"];
}

/** The four sections, unfitted, or the refusal that names the read that raised. */
export async function readState(input: StateInput): Promise<ReturnType<typeof textResult<BoardDetails>>> {
	const context = await import("./context.ts");
	const read = await context.leadFacts(input.runtime, input.ctx);
	if ("error" in read) return refusal("state", input.me, stateUnreadable(read.error));
	return textResult(context.leadState(read.facts), { action: "state", me: input.me });
}
