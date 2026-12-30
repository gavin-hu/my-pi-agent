/**
 * `team state`: the seat's four sections, unfitted — the read the round's tool hands `state` to.
 *
 * The turn line is capped by design, so the facts it counts need a door that prints them whole, and
 * this is it: the same `leadFacts` the line is built from, rendered by `leadState`, so the line and
 * the door cannot describe one board two ways. It was `board state` until #1607 folded the board's
 * verbs into two tools, and it is the round's verb now because the seat is the round's office.
 *
 * Loaded with `import()` by the round half's wiring: a session that never asks for the state pays
 * nothing for the module, and the entry's registration graph does not move.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	failedResult,
	textResult,
	type ToolFailure,
	type ToolResult,
} from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import type { BoardSessionBase } from "../card/session-base.ts";
import type { LeadFacts, LeadRead } from "./context.ts";
import type { BoardDetails } from "../card/answer.ts";
import type { SeatFacts, SeatReadDetails } from "../tool/wire.ts";

/**
 * What `state` says when the seat's read raised: the step it was in, and the error it got.
 *
 * A refusal rather than an empty state: the line a turn carries is dropped when the read fails, and a
 * door that printed the same emptiness would read as a board with nothing on it. It names the step
 * because the sentence this replaced blamed the board for every failure, and a store every other verb
 * reads is the one thing the read usually proves is fine — the next door says which it was (#1079).
 */
export function stateUnreadable(error: string): string {
	return `the seat's read raised, so there is no state to print — ${error}. That is one read, not a verdict on the round: \`card list\` reads the same store`;
}

/**
 * What `state` says when the answer is not a shape this build reads.
 *
 * The sentence above is for a read that raised; this one is for the shape a session gets when its
 * modules are halves of two builds — a `/reload` keeps a module another extension already loaded
 * (#672), so this module and `lead/context.ts` can be two vintages of one signature. A field read off
 * the older half is a `TypeError` naming no file, which is what a seat process reported twice at
 * `713b4543`; naming the restart is all that door can honestly say, because the board is fine and
 * this process is not.
 */
export function stateStale(): string {
	return "the seat's read answered a shape this build does not know — a session carrying half of one build, not a round with nothing on it. Restart the session, then `team seat` again";
}

/** What a stale answer narrows to, beside the two halves `leadFacts` answers in this build. */
export type SeatAnswer = LeadRead | { stale: true };

/** The fields `leadState` reads: the narrowing is what the renderer needs, not a schema. */
const FACTS_FIELDS = [
	"approve",
	"review",
	"untold",
	"requested",
	"pool",
	"ready",
	"blocked",
	"peers",
	"escalations",
	"dispatch",
] as const;

/**
 * The seat's read, trusted no further than the fields the renderer reads.
 *
 * The value arrives from a module this one did not just compile, which is why it is narrowed here —
 * at the boundary — rather than assumed at the first use. Anything else is `stale`: not an empty
 * state, and not a thrown `TypeError` naming a property of nothing.
 */
export function stateAnswer(raw: unknown): SeatAnswer {
	if (typeof raw !== "object" || raw === null) return { stale: true };
	// A cast that names its guarantee: the two keys this build's `leadFacts` can answer, each of
	// which is checked below before anything is read from it.
	const answer = raw as { error?: unknown; facts?: unknown };
	if (typeof answer.error === "string") return { error: answer.error };
	if (typeof answer.facts !== "object" || answer.facts === null) return { stale: true };
	const carried = answer.facts as Partial<Record<keyof LeadFacts, unknown>>;
	const standing = carried.standing as { kind?: unknown } | undefined;
	if (typeof carried.mail !== "number") return { stale: true };
	if (typeof standing !== "object" || standing === null || typeof standing.kind !== "string") return { stale: true };
	const gates = carried.gates as { plan?: unknown; review?: unknown; land?: unknown } | undefined;
	if (
		typeof gates !== "object" ||
		gates === null ||
		typeof gates.plan !== "number" ||
		typeof gates.review !== "number" ||
		typeof gates.land !== "number"
	) {
		return { stale: true };
	}
	if (!FACTS_FIELDS.every((field) => Array.isArray(carried[field]))) return { stale: true };
	// Every field read above is present and of its type, which is the guarantee this cast names.
	return { facts: answer.facts as LeadFacts };
}

/** What the read needs: the session, its context, and the actor a refusal answers as. */
export interface StateInput {
	runtime: BoardSessionBase;
	ctx: ExtensionContext;
	me: BoardDetails["me"];
}

/** What the door reads the facts through, so a case can answer a shape this build cannot make. */
type ReadAnswer = (context: typeof import("./context.ts")) => Promise<unknown>;

/** What a state read needs besides its input: the context module, and the seam a case answers through. */
export interface StateReadOptions {
	/**
	 * The context module, from the entry's record through the caller that has it (#1208).
	 *
	 * Taken rather than imported: this module is reached only by the tool's `state` verb, which holds the
	 * record, and a second `import()` here would be a second deferred site for one module.
	 */
	load: () => Promise<typeof import("./context.ts")>;
	/** What the door reads the facts through; absent, the module's own `leadFacts`. */
	answer?: ReadAnswer;
}

/**
 * The four sections, unfitted, or the refusal that says why there is none: the read raised, or it
 * answered a shape this build does not know.
 */
export async function readState(
	input: StateInput,
	options: StateReadOptions,
): Promise<ToolResult<SeatReadDetails> | ToolFailure<SeatReadDetails>> {
	const context = await options.load();
	const answer = options.answer ?? ((module: typeof context) => module.leadFacts(input.runtime, input.ctx));
	const read = stateAnswer(await answer(context));
	if ("facts" in read) {
		return textResult(context.leadState(read.facts), {
			action: "seat",
			me: input.me,
			facts: read.facts as SeatFacts,
		});
	}
	const message = "stale" in read ? stateStale() : stateUnreadable(read.error);
	const details: SeatReadDetails = { action: "seat", me: input.me, error: message };
	return failedResult(`Error: ${message}`, details);
}
