/**
 * The board's two tools' verbs: what each one is, whether it reads, what it can do to a tree, and the
 * sentence and the fields it publishes.
 *
 * Two tables, because there are two tools. `board` is the collection and never names a card; `card` is
 * one card, by the id every one of its verbs names. A verb belongs to exactly one of them, so the model
 * picks a tool by whether it has an id — the one rule the two surfaces share.
 *
 * The verbs and their classification are one table because they were once two: a tool registered the
 * verbs, and `lib/` compared a call's action to a bare string, so nothing could prove the two agreed — a
 * second read verb would have been refused by plan mode and counted as work by the todo nudge, with
 * every suite green. Each `kind` is a `Record<Verb, …>`, so a verb added to a list does not compile
 * until somebody says whether it reads; `effect` is the same device for the other question, whether the
 * call can touch a working tree, because "writes the board" and "does work" stopped being one answer.
 *
 * The docs and the field tables live beside them for the same reason: a description built from a second
 * copy is a description that drifts, and a field published without a verb that acts on it is what `add`
 * did with `dependsOn` — accepted, ignored, and reported as recorded.
 *
 * The refusal that names the reads is built here too, beside the table it derives from, for the same
 * reason `limits.ts` keeps `wipRefusal` beside its limit: a sentence a model reads is the table said
 * aloud, and a sentence written where it is printed is a second copy of the answer.
 */

import { BOARD_TOOL, CARD_TOOL } from "../../kernel/host/tool-names.ts";

/** The `board` tool's verbs: the collection, and never a card id. */
export const BOARD_ACTIONS = ["read", "state", "add", "archive"] as const;

/** One `board` verb. */
export type BoardAction = (typeof BOARD_ACTIONS)[number];

export const SEAT_VERBS = ["take", "hand", "drop", "work", "unwork"] as const;

/** One seat verb. */
export type SeatVerb = (typeof SEAT_VERBS)[number];

/** Whether a value is one of the seat's verbs, so an unknown one is a refusal and not a crash. */
export function isSeatVerb(value: unknown): value is SeatVerb {
	return typeof value === "string" && (SEAT_VERBS as readonly string[]).includes(value);
}

/** The `card` tool's verbs: one card, by the id every one of them names. */
export const CARD_ACTIONS = [
	"show",
	"edit",
	"take",
	"release",
	"advance",
	"park",
	"resume",
	"note",
	"contract",
	"present",
	"sign",
	"resign",
	"hand",
	"archive",
	"drop",
	"land",
] as const;

/** One `card` verb. */
export type CardAction = (typeof CARD_ACTIONS)[number];

/** Whether a verb reads the board or writes it. */
export type VerbKind = "read" | "write";

/**
 * What a verb's call can do to the working tree.
 *
 * `state` writes the agent directory — the board's records — and nothing in a checkout; `work` runs a
 * child process in a tree. `depends` is the one answer a verb cannot give alone: a card's `present` runs
 * the contract's command at the review gate and nothing at the approval gate, so the result's own
 * `sign` decides it.
 */
export type VerbEffect = "state" | "work" | "depends";

/** One tool's verbs, and every answer each of them owes. */
export interface Verbs<Action extends string> {
	/** The tool's name, for the refusals that name it. */
	readonly tool: string;
	/** What a write changes, in the words the refusal uses. */
	readonly subject: string;
	/** The verbs, in the order the description lists them. */
	readonly actions: readonly Action[];
	/** Whether each verb reads or writes. */
	readonly kind: Readonly<Record<Action, VerbKind>>;
	/** What each verb can do to a working tree. */
	readonly effect: Readonly<Record<Action, VerbEffect>>;
	/** What each verb does, in one sentence: the description is this table said once. */
	readonly docs: Readonly<Record<Action, string>>;
	/** The fields each verb acts on, so a field no verb reads cannot be published. */
	readonly fields: Readonly<Record<Action, readonly string[]>>;
}

/**
 * The verbs as one sentence, in the table's order: the table owns the words.
 *
 * Here rather than at either surface because a tool states its verbs twice — once in the tool
 * description and once on the `action` field a caller picks one with — and two hand-written
 * sentences are how a field came to offer a verb no table had (#1315).
 */
export function verbHelp<Action extends string>(verbs: Verbs<Action>): string {
	return `${verbs.actions.map((action) => `\`${action}\` ${verbs.docs[action]}`).join("; ")}.`;
}

/** The `board` tool: four verbs, two of them reads. */
export const BOARD_VERBS: Verbs<BoardAction> = {
	tool: BOARD_TOOL,
	subject: "the board",
	actions: BOARD_ACTIONS,
	kind: { read: "read", state: "read", add: "write", archive: "write" },
	effect: { read: "state", state: "state", add: "state", archive: "state" },
	docs: {
		read:
			"shows the board; `round` also prints the lead's rollup: owners, ready, unassigned, shelved, unplanned, " +
			"awaiting approval, awaiting review, untold, requested, blocked, untouched, done, archivable",
		state: "prints the seat's line unfitted: standing, owed, decide, more",
		add: "creates a `backlog` card",
		archive: "sets finished cards aside — never one an open card waits on — and `olderThan` bounds the sweep",
	},
	fields: {
		read: ["lane", "mine", "query", "round", "archived"],
		state: [],
		add: ["title", "paths", "type", "breaking", "priority", "note"],
		archive: ["olderThan"],
	},
};

/**
 * The `card` tool: sixteen verbs, one of them a read.
 *
 * `land` is work because a landing fetches, merges in a private arena and publishes — the one verb whose work is the trunk
 * itself — and `present` is `depends`, because only its review gate runs the contract's command.
 */
export const CARD_VERBS: Verbs<CardAction> = {
	tool: CARD_TOOL,
	subject: "the card",
	actions: CARD_ACTIONS,
	kind: {
		show: "read",
		edit: "write",
		take: "write",
		release: "write",
		advance: "write",
		park: "write",
		resume: "write",
		note: "write",
		contract: "write",
		present: "write",
		sign: "write",
		resign: "write",
		hand: "write",
		archive: "write",
		drop: "write",
		land: "write",
	},
	effect: {
		show: "state",
		edit: "state",
		take: "state",
		release: "state",
		advance: "state",
		park: "state",
		resume: "state",
		note: "state",
		contract: "state",
		present: "depends",
		sign: "state",
		resign: "state",
		hand: "state",
		archive: "state",
		drop: "state",
		land: "work",
	},
	docs: {
		show: "reads it",
		edit: "fixes what the card says",
		take: "pulls it into `plan`, if the lane has room",
		release: "gives it back to `backlog`, leaving the holder's claims",
		advance: "moves it to the lane its facts open — `execute`, then `done` — and names the one missing fact",
		park: "sets it aside, out of the lane and the pool count",
		resume: "answers the park a card waits on: `why` the ruling, and the lane its facts derive",
		note: "appends to its history",
		contract: "records the plan file and the card's four promises, and drops any approval",
		present: "asks for the signature its lane owes — the contract in `plan`, the run past `execute`; `sign` answers it",
		sign: "writes the signature its gate owes, as the hand the pen allows — `override` waives the check on a `lead` board",
		resign: "drops the spot-check a moved trunk outgrew, keeping contract and approval",
		hand: "offers it to a peer, who claims it — `to` names one, or `*` for every live session; the card stays nobody's",
		archive: "sets one finished card aside",
		drop: "deletes a `backlog` or a `done` card, or one you hold",
		land: "lands a reviewed card from the seat",
	},
	fields: {
		show: ["id"],
		edit: ["id", "title", "paths", "type", "breaking", "priority", "dependsOn"],
		take: ["id"],
		release: ["id", "from"],
		advance: ["id", "override", "landed"],
		park: ["id", "why", "until"],
		resume: ["id", "why"],
		note: ["id", "note"],
		contract: ["id", "path", "goal", "acceptance", "scopeOut", "verify"],
		present: ["id", "note", "root"],
		sign: ["id", "override", "note"],
		resign: ["id"],
		hand: ["id", "to", "note"],
		archive: ["id"],
		drop: ["id"],
		land: ["id"],
	},
};

/** Both tables, so a caller that keeps one list cannot forget the other. */
export const VERBS: readonly Verbs<string>[] = [BOARD_VERBS, CARD_VERBS];

/** One table by the name of the tool it belongs to. */
export function verbsOf(tool: string): Verbs<string> | undefined {
	return VERBS.find((verbs) => verbs.tool === tool);
}

/** An action, when the table holds it — an unknown string is not one. */
function known<Action extends string>(verbs: Verbs<Action>, raw: unknown): Action | undefined {
	return typeof raw === "string" && (verbs.actions as readonly string[]).includes(raw) ? (raw as Action) : undefined;
}

/** Whether a value is one of a tool's verbs, so an unknown one is a refusal and not a crash. */
export function normalize<Action extends string>(verbs: Verbs<Action>, raw: unknown): Action | undefined {
	return known(verbs, raw);
}

/** Whether a value is one of the `board`'s verbs. */
export function normalizeBoardAction(raw: unknown): BoardAction | undefined {
	return known(BOARD_VERBS, raw);
}

/** Whether a value is one of the `card`'s verbs. */
export function normalizeCardAction(raw: unknown): CardAction | undefined {
	return known(CARD_VERBS, raw);
}

/**
 * The verbs that only read, in the tool's own order.
 *
 * Plan mode names them in its refusal, so the sentence a model reads is built from the table rather
 * than from a second list of what counts as reading.
 */
export function readActions<Action extends string>(verbs: Verbs<Action>): readonly Action[] {
	return verbs.actions.filter((action) => verbs.kind[action] === "read");
}

/**
 * The reads as one phrase — `` `read` or `state` read `` — for the refusal that tells a model which
 * verbs it may still use.
 *
 * The list is a parameter so both branches are testable, and the singular is the live form for `card`:
 * one read verb needs "reads", not "read".
 */
export function readActionsText<Action extends string>(verbs: Verbs<Action>, actions = readActions(verbs)): string {
	const named = actions.map((action) => `\`${action}\``).join(" or ");
	return `${named} ${actions.length === 1 ? "reads" : "read"}`;
}

/**
 * The refusal a write meets while plan mode is on.
 *
 * Plan mode owns the rule and supplies its own exit guidance; the sentence is here because it is
 * {@link readActionsText}'s sentence, and because the order it names is the board's: a card is taken
 * before it is planned, and the plan is recorded once it is approved. Written once so the refusal and
 * the docs cannot teach two different orders.
 */
export function writeRefusal<Action extends string>(
	verbs: Verbs<Action>,
	rawAction: unknown,
	guidance: string,
): string {
	const verb = known(verbs, rawAction) ?? verbs.tool;
	return `Plan mode: \`${verb}\` changes ${verbs.subject} — only ${readActionsText(verbs)} it; take the card before you plan, and record its plan once the plan is approved. ${guidance}`;
}

/**
 * Whether a call's action only reads.
 *
 * A call's `action` is whatever the model sent, so an unknown string is not a read: the answer has to be
 * safe before the tool has normalized the argument.
 */
export function isReadAction<Action extends string>(verbs: Verbs<Action>, raw: unknown): boolean {
	const action = known(verbs, raw);
	return action !== undefined && verbs.kind[action] === "read";
}

/**
 * Whether a finished call's action can have changed a working tree.
 *
 * A call's `action` is whatever the model sent, and a result recorded before the tool was folded may
 * carry none. An unknown or missing action is not work: the todo nudge spends a whole model request on a
 * false positive, so a missed reminder is the cheaper failure.
 */
export function isWorkAction<Action extends string>(verbs: Verbs<Action>, raw: unknown, details?: unknown): boolean {
	const action = known(verbs, raw);
	if (action === undefined) return false;
	const effect = verbs.effect[action];
	if (effect === "depends") return isPresentedRun(details);
	return effect === "work";
}

/**
 * What a `present`'s gate did: the review's spot-check runs the contract's command, the contract's own
 * gate writes nothing but the board.
 *
 * The one answer a verb cannot give alone, recorded in the result's details beside the action — the same
 * record a `tool_execution_end` event carries. Anything else is not a run, the bias {@link isWorkAction}
 * states.
 */
export function isPresentedRun(details: unknown): boolean {
	if (typeof details !== "object" || details === null) return false;
	return (details as { sign?: unknown }).sign === "review";
}

/** Any verb either tool publishes: what a refusal and a result carry, whichever surface asked. */
export type AnyVerb = BoardAction | CardAction;
