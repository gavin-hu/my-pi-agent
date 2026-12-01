/**
 * The board's actions, which of them only read it, and which of them can change a tree.
 *
 * The list and the classification are one table because they were once two: the tool
 * registered the actions, and `lib/` compared a call's action to a bare string, so
 * nothing could prove the two agreed — a second read action would have been refused by
 * plan mode and counted as work by the todo nudge, with every suite green.
 *
 * `BOARD_ACTION_KIND` is a `Record<BoardAction, …>`, so an action added to
 * {@link BOARD_ACTIONS} does not compile until somebody says whether it reads. That is
 * the whole point: the answer is a type error, not a comment. `BOARD_ACTION_EFFECT` is
 * the same device for a different question — whether the call can touch a working tree —
 * because "writes the board" and "does work" stopped being one answer.
 *
 * The refusal that names the reads is built here too, beside the table it derives from,
 * for the same reason `limits.ts` keeps `wipRefusal` beside its limit: a sentence a model
 * reads is the table said aloud, and a sentence written where it is printed is a second
 * copy of the answer.
 */

/** The actions the tool accepts, in the order the description lists them. */
export const BOARD_ACTIONS = [
	"list",
	"state",
	"add",
	"claim",
	"release",
	"reclaim",
	"move",
	"note",
	"contract",
	"approve",
	"review",
	"edit",
	"shelve",
	"unshelve",
	"archive",
	"drop",
	"land",
] as const;

/** One action. */
export type BoardAction = (typeof BOARD_ACTIONS)[number];

/** Whether an action reads the board or writes it. */
export type BoardActionKind = "read" | "write";

/**
 * What each action does to the board.
 *
 * Exhaustive on purpose: a new action is a compile error here before it can be an
 * unnoticed assumption in the read-only policy.
 */
export const BOARD_ACTION_KIND: Record<BoardAction, BoardActionKind> = {
	list: "read",
	state: "read",
	add: "write",
	claim: "write",
	release: "write",
	reclaim: "write",
	move: "write",
	note: "write",
	contract: "write",
	approve: "write",
	review: "write",
	edit: "write",
	shelve: "write",
	unshelve: "write",
	archive: "write",
	drop: "write",
	land: "write",
};

/**
 * Whether an action's call can change a working tree.
 */
export type BoardActionEffect = "state" | "work";

/**
 * What each action does to the working tree, as against {@link BOARD_ACTION_KIND}'s "to the
 * board".
 *
 * Every action but `review` writes `~/.pi/agent/board/<repo.key>` — the agent directory a plan
 * file and the bus already live in — so the call is the board's state and says nothing about
 * the checkout. `review` is the exception: it runs the contract's verify command as a real
 * child process in the tree the card names, so it can format a file or write build output, and
 * that is work by the same test `bash` meets. Exhaustive like the kind table, so a new action
 * is a compile error here before a reader can assume its answer.
 */
export const BOARD_ACTION_EFFECT: Record<BoardAction, BoardActionEffect> = {
	list: "state",
	state: "state",
	add: "state",
	claim: "state",
	release: "state",
	reclaim: "state",
	move: "state",
	note: "state",
	contract: "state",
	approve: "state",
	review: "work",
	edit: "state",
	shelve: "state",
	unshelve: "state",
	archive: "state",
	drop: "state",
	// A landing fetches, merges and pushes: it is the one action whose work is the trunk itself.
	land: "work",
};

/**
 * The actions that only read, in the tool's own order.
 *
 * Plan mode names them in its refusal, so the sentence a model reads is built from the
 * table rather than from a second list of what counts as reading.
 */
export const BOARD_READ_ACTIONS: readonly BoardAction[] = BOARD_ACTIONS.filter(
	(action) => BOARD_ACTION_KIND[action] === "read",
);

/**
 * The reads as one phrase — `` `list` and `state` read `` — for the refusal that tells a model
 * which actions it may still use.
 *
 * The list is a parameter so both branches are testable, and the plural is the live one since
 * `state` joined the table: a refusal naming one action would be a policy the tool no longer has.
 * The phrase stays "or", not a comma list, because the reads are expected to stay few.
 */
export function readActionsText(actions: readonly BoardAction[] = BOARD_READ_ACTIONS): string {
	const named = actions.map((action) => `\`${action}\``).join(" or ");
	return `${named} ${actions.length === 1 ? "reads" : "read"}`;
}

/**
 * The refusal a board write meets while plan mode is on.
 *
 * Plan mode owns the rule and supplies its own exit guidance; the sentence is here because
 * it is {@link readActionsText}'s sentence, and because the order it names is the board's:
 * a claim comes before planning, and the plan is recorded once it is approved. Written once
 * so the refusal and the docs cannot teach two different orders.
 */
export function boardWriteRefusal(rawAction: unknown, guidance: string): string {
	const verb = typeof rawAction === "string" && rawAction.trim() !== "" ? rawAction.trim() : "board";
	return `Plan mode: \`${verb}\` changes the board — only ${readActionsText()} it; claim the card before you plan, and record its plan once the plan is approved. ${guidance}`;
}

/**
 * Whether a value is a board action that only reads.
 *
 * A call's `action` is whatever the model sent, so an unknown string is not a read:
 * the answer has to be safe before the tool has normalized the argument.
 */
export function isBoardReadAction(raw: unknown): boolean {
	if (typeof raw !== "string") return false;
	if (!BOARD_ACTIONS.includes(raw as BoardAction)) return false;
	return BOARD_ACTION_KIND[raw as BoardAction] === "read";
}

/**
 * Whether a value is a board action that can have changed a working tree.
 *
 * A call's `action` is whatever the model sent, and a result recorded before the tool was
 * folded may carry none. An unknown or missing action is not work: the todo nudge spends a
 * whole model request on a false positive, so a missed reminder is the cheaper failure.
 */
export function isBoardWorkAction(raw: unknown): boolean {
	if (typeof raw !== "string") return false;
	if (!BOARD_ACTIONS.includes(raw as BoardAction)) return false;
	return BOARD_ACTION_EFFECT[raw as BoardAction] === "work";
}

/**
 * What each action does, in one sentence.
 *
 * The tool description is built from this table and the parameter's `action`
 * description points at that sentence, so the actions are stated once. A new action is
 * a row here and an entry in {@link BOARD_ACTIONS}; `test` holds the two together.
 */
export const BOARD_ACTION_DOCS: Record<BoardAction, string> = {
	list:
		"shows the board; `round` also prints the lead's rollup: owners, ready, unassigned, shelved, unplanned, " +
		"awaiting approval, awaiting review, untold, requested, blocked, unwritten, done, archivable",
	state: "prints the seat's line unfitted: standing, owed, decide, more",
	add: "creates a `backlog` card",
	claim: "pulls one into `plan` for this session, if it has room",
	release: "gives it back to `backlog`; an `execute` card re-claims its paths",
	reclaim:
		"returns it to `backlog`, leaving the holder's claims; the lead from anyone, a peer only from a stopped owner",
	move: "changes lane, through the only transition allowed from where it is; `execute` and `done` need the recorded plan still stored",
	note: "appends to its history",
	contract: "records the plan file and a card's four promises, and drops any approval",
	approve: "presents the contract and the plan it names for a signature; a person signs with `/board approve <id>`",
	review:
		"presents the finished work for a spot-check, running the contract's command; a person signs with `/board review <id>`, and a landed tree is the signed one plus its `CHANGELOG.md` bullet",
	edit: "fixes what the card says",
	shelve: "sets a pool card aside, with its reason, out of offers and the unassigned count",
	unshelve: "puts a shelved card back in the pool",
	archive: "sets a finished card aside — never one an open card waits on",
	drop: "deletes a `backlog` or a `done` card, or one you hold",
	land: "lands a reviewed card from the seat",
};

/**
 * The fields each action acts on: the behaviour, where {@link BOARD_ACTION_DOCS} is prose.
 *
 * The parameters are one flat object, so a field is published to every action at once;
 * that is only harmless while each action reads its own. A call carrying a field its
 * action never reads is refused against this table, because the alternative is what
 * `add` did with `dependsOn`: accepted, ignored, and reported as recorded.
 *
 * `test` holds the other direction — every parameter but `action` is claimed here — so
 * a new field cannot be published without an action that acts on it.
 */
export const ACTION_FIELDS: Record<BoardAction, readonly string[]> = {
	list: ["card", "lane", "mine", "query", "round", "archived"],
	state: [],
	add: ["title", "paths", "type", "breaking", "priority", "note"],
	claim: ["card"],
	release: ["card"],
	reclaim: ["card"],
	move: ["card", "lane", "blockedBy", "blocker", "override", "landed"],
	note: ["card", "note"],
	contract: ["card", "path", "goal", "acceptance", "scopeOut", "verify"],
	approve: ["card", "note"],
	review: ["card", "note", "root"],
	edit: ["card", "title", "paths", "type", "breaking", "priority", "dependsOn"],
	shelve: ["card", "note", "until"],
	unshelve: ["card"],
	archive: ["card", "olderThan"],
	drop: ["card"],
	land: ["card"],
};

/**
 * Whether a value is one of the actions, so an unknown one is a refusal and not a crash.
 *
 * Inlined rather than `json.ts`'s `memberOf`: this module is loaded by the plan extension for
 * `boardWriteRefusal`, and reaching json from here would put a parser on that entry's graph for a
 * tuple lookup.
 */
export function normalizeBoardAction(raw: unknown): BoardAction | undefined {
	return typeof raw === "string" ? BOARD_ACTIONS.find((action) => action === raw) : undefined;
}
