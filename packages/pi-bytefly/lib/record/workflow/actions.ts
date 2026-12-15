/**
 * The tools' verbs: what each one is, whether it reads, what it can do to a tree, and the sentence and
 * the fields it publishes.
 *
 * Three tables, because there are three tools. `board` is the collection and never names a card; `card`
 * is one card, by the id every one of its verbs names; `git` is one repository, ten verbs that read it
 * and six that change it. A verb belongs to exactly one table, so the prompt, the policies and the gates
 * all read one answer — and `git`'s six writes are why `effect` has a `none`: a log changes nothing while
 * a commit changes the tree, and the todo nudge asks exactly that.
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

import { CARD_TOOL, GIT_TOOL, TEAM_TOOL } from "../../host/tool-names.ts";

/**
 * The `card` tool's verbs: the collection first, then one card by the id every later verb names.
 *
 * The collection verbs were the `board` tool's until #1607: the split was by "did you type an id", which
 * is mechanical, and it cost a tool and a page. `list` reads the board, `add` puts a card in the pool,
 * and `sweep` folds finished ones away — the three answers a session asks before it holds anything.
 */
export const CARD_ACTIONS = [
	"list",
	"add",
	"sweep",
	"show",
	"edit",
	"take",
	"release",
	"resume",
	"park",
	"note",
	"contract",
	"present",
	"sign",
	"resign",
	"close",
	"hand",
	"drop",
	"land",
] as const;

/** One `card` verb. */
export type CardAction = (typeof CARD_ACTIONS)[number];

/** The `card` verbs retired from the table, kept so a gate can prove the surface names none of them. */
export const RETIRED_CARD_ACTIONS = ["advance", "move", "decide", "shelve", "unshelve", "archive"] as const;

/**
 * The `team` tool's verbs: the round's people, its mail, and the seat.
 *
 * They were the `session` tool's five and the `team` entry's sentences until #1607, when the bus, the
 * cards and the membership became one extension: a session joins the round, hears it and holds its
 * seat through one noun, and the mail's five keep their meanings.
 */
export const TEAM_ACTIONS = [
	"join",
	"leave",
	"name",
	"claim",
	"unclaim",
	"send",
	"read",
	"discard",
	"withdraw",
	"status",
	"state",
] as const;

/** One `team` verb. */
export type TeamAction = (typeof TEAM_ACTIONS)[number];

/**
 * The `git` tool's verbs: the ten that read the repository, then the six that change it.
 *
 * One list, read by the schema, the effect table, plan mode's judge and the board's gate — the read half
 * first, in the order the description states them, so `kind` is a contiguous split and no caller has to
 * say which side a verb is on twice.
 */
export const GIT_ACTIONS = [
	"status",
	"diff",
	"log",
	"show",
	"blame",
	"ls-tree",
	"cat-file",
	"rev-parse",
	"merge-base",
	"describe",
	"commit",
	"restore",
	"switch",
	"branch",
	"fetch",
	"push",
] as const;

/** One `git` verb. */
export type GitAction = (typeof GIT_ACTIONS)[number];

/** Whether a verb reads the board or writes it. */
export type VerbKind = "read" | "write";

/**
 * What a verb's call can do to the working tree.
 *
 * `none` changes nothing anywhere and is what a reader says, so `git`'s first ten verbs and the board's
 * two readers do not have to borrow a write's word; `state` writes the agent directory — the board's
 * records — and nothing in a checkout; `work` runs a child process in a tree. `depends` is the one
 * answer a verb cannot give alone: a card's `present` runs the contract's command at the review gate and
 * nothing at the approval gate, so the result's own `sign` decides it.
 */
export type VerbEffect = "none" | "state" | "work" | "depends";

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

/** The `card` tool: the collection's three verbs, then one card's fifteen.
 *
 * `land` is work because a landing fetches, merges in a private arena and publishes — the one verb whose work is the trunk
 * itself — and `present` is `depends`, because only its review gate runs the contract's command.
 */
export const CARD_VERBS: Verbs<CardAction> = {
	tool: CARD_TOOL,
	subject: "the card",
	actions: CARD_ACTIONS,
	kind: {
		list: "read",
		add: "write",
		sweep: "write",
		show: "read",
		edit: "write",
		take: "write",
		release: "write",
		resume: "write",
		park: "write",
		note: "write",
		contract: "write",
		present: "write",
		sign: "write",
		resign: "write",
		close: "write",
		hand: "write",
		drop: "write",
		land: "write",
	},
	effect: {
		list: "state",
		add: "state",
		sweep: "state",
		show: "state",
		edit: "state",
		take: "state",
		release: "state",
		resume: "state",
		park: "state",
		note: "state",
		contract: "state",
		present: "depends",
		sign: "state",
		resign: "state",
		close: "state",
		hand: "state",
		drop: "state",
		land: "work",
	},
	docs: {
		list: "shows the board; `round` also prints the lead's rollup over the whole board",
		add: "creates a `backlog` card",
		sweep:
			"sets a finished card aside — the one `id` names, or every one `olderThan` clears, never one an open card waits on",
		show: "reads it",
		edit: "fixes what the card says",
		take: "pulls it into `plan`, if the lane has room",
		release: "gives it back to `backlog`, leaving the holder's claims",
		resume: "opens the lane its facts allow — off a park, off the shelf, or from `plan`",
		park: "sets it aside, out of the lane and the pool count",
		note: "appends to its history",
		contract: "records the plan file and the card's four promises, and drops any approval",
		present: "asks for the signature its lane owes — the contract in `plan`, the run past `execute`",
		sign: "writes the signature its gate owes, as the hand the pen allows — `waive` excuses the check on a `lead` board",
		resign: "drops the spot-check a moved trunk outgrew, keeping contract and approval",
		close: "ends a card in `execute`, recording the merge the caller names",
		hand: "offers it to a peer, who claims it; the card stays nobody's",
		drop: "deletes a `backlog` or a `done` card, or one you hold",
		land: "lands a reviewed card, from the seat or the keyboard",
	},
	fields: {
		list: ["lane", "mine", "query", "round", "archived"],
		add: ["title", "paths", "type", "breaking", "priority", "note"],
		sweep: ["id", "olderThan"],
		show: ["id"],
		edit: ["id", "title", "paths", "type", "breaking", "priority", "dependsOn"],
		take: ["id"],
		release: ["id", "from"],
		resume: ["id", "why"],
		park: ["id", "why", "until", "reason"],
		note: ["id", "note"],
		contract: [
			"id",
			"path",
			"goal",
			"acceptance",
			"scopeOut",
			"verify",
			"authority",
			"waiver",
			"deps",
			"tests",
			"paths",
		],
		present: ["id", "note", "root"],
		sign: ["id", "waive", "note"],
		resign: ["id"],
		close: ["id", "instruction", "landed"],
		hand: ["id", "to", "note"],
		drop: ["id"],
		land: ["id"],
	},
};

/**
 * The `git` tool: sixteen verbs, ten of them reads.
 *
 * The read half is unchanged: the same ten argv the tool built when it was read-only, and `effect: "none"`
 * where everything else in this file says `state` or `work`. The write half is the six a session needs to
 * record, undo, move, sync and publish — and each answers `work`, because each changes the tree or a ref.
 *
 * No verb here destroys what its argv cannot name: `reset --hard`, `clean`, `stash`, `merge`, `rebase`,
 * `branch -D` and an unleased force-push are absent on purpose, and `land.ts` or the worktree area owns the
 * door each of them needs.
 */
export const GIT_VERBS: Verbs<GitAction> = {
	tool: GIT_TOOL,
	subject: "the repository",
	actions: GIT_ACTIONS,
	kind: {
		status: "read",
		diff: "read",
		log: "read",
		show: "read",
		blame: "read",
		"ls-tree": "read",
		"cat-file": "read",
		"rev-parse": "read",
		"merge-base": "read",
		describe: "read",
		commit: "write",
		restore: "write",
		switch: "write",
		branch: "write",
		fetch: "write",
		push: "write",
	},
	effect: {
		status: "none",
		diff: "none",
		log: "none",
		show: "none",
		blame: "none",
		"ls-tree": "none",
		"cat-file": "none",
		"rev-parse": "none",
		"merge-base": "none",
		describe: "none",
		commit: "work",
		restore: "work",
		switch: "work",
		branch: "work",
		fetch: "work",
		push: "work",
	},
	docs: {
		status: "short status with the branch",
		diff: "the diff, `staged` for the index",
		log: "commits, one line each",
		show: "one commit and its diff",
		blame: "who wrote each line",
		"ls-tree": "a directory in a commit",
		"cat-file": "one object",
		"rev-parse": "resolve a revision",
		"merge-base": "where two lines parted",
		describe: "the nearest tag",
		commit: "records the named paths as a commit",
		restore: "puts paths back from a ref",
		switch: "changes branch",
		branch: "creates a branch",
		fetch: "updates origin's refs",
		push: "publishes a branch to origin",
	},
	fields: {
		status: ["path"],
		diff: ["ref", "path", "staged", "stat"],
		log: ["ref", "path", "limit", "stat"],
		show: ["ref", "path", "stat"],
		blame: ["ref", "path"],
		"ls-tree": ["ref", "path", "recursive"],
		"cat-file": ["ref", "print"],
		"rev-parse": ["ref", "short"],
		"merge-base": ["ref", "other"],
		describe: ["ref", "tags", "always"],
		commit: ["message", "paths", "amend", "expected"],
		restore: ["ref", "paths", "staged"],
		switch: ["ref"],
		branch: ["ref", "other"],
		fetch: ["ref"],
		push: ["ref", "expected"],
	},
};

/**
 * The `team` tool: the round's people, its mail and the seat.
 *
 * Two of the verbs are reads (`status`, `state`): this session's standing, and the seat's own line;
 * everything else writes the round's records — the member file, an inbox, a claim — or, for `send`,
 * another session's.
 */
export const TEAM_VERBS: Verbs<TeamAction> = {
	tool: TEAM_TOOL,
	subject: "the round",
	actions: TEAM_ACTIONS,
	kind: {
		join: "write",
		leave: "write",
		name: "write",
		claim: "write",
		unclaim: "write",
		send: "write",
		read: "write",
		discard: "write",
		withdraw: "write",
		status: "read",
		state: "read",
	},
	effect: {
		join: "state",
		leave: "state",
		name: "state",
		claim: "state",
		unclaim: "state",
		send: "state",
		read: "state",
		discard: "state",
		withdraw: "state",
		status: "state",
		state: "state",
	},
	docs: {
		join: "puts this session on the round under a name the team states, asking first",
		leave: "takes it off the round and releases its path claims, refusing while a card or the seat is yours",
		name: "renames it, asking first and taking a stated name",
		claim: "claims paths for this session, so two sessions agree not to edit one file",
		unclaim: "gives claimed paths back",
		send: "writes a message to one peer, or every live one",
		read: "pages the inbox and marks what it showed",
		discard: "ends messages this session holds",
		withdraw: "takes back an ask its recipient has not answered",
		status: "prints this session's standing: its name, its mail and its watch",
		state: "the seat's four sections: what needs a decision, and what is owed a sign",
	},
	fields: {
		join: ["name"],
		leave: [],
		name: ["name"],
		claim: ["paths"],
		unclaim: ["paths"],
		send: ["to", "text", "kind", "key", "replyTo", "about", "reason", "paths"],
		read: ["limit", "after", "before"],
		discard: ["ids"],
		withdraw: ["id"],
		status: [],
		state: [],
	},
};

/** All three tables, so a caller that keeps one list cannot forget the others. */
export const VERBS: readonly Verbs<string>[] = [CARD_VERBS, GIT_VERBS, TEAM_VERBS];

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

/** Whether a value is one of the `card`'s verbs. */
export function normalizeCardAction(raw: unknown): CardAction | undefined {
	return known(CARD_VERBS, raw);
}

/** Whether a value is one of the `team`'s verbs. */
export function normalizeTeamAction(raw: unknown): TeamAction | undefined {
	return known(TEAM_VERBS, raw);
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
export type AnyVerb = CardAction | TeamAction;
