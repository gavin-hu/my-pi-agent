/**
 * Whether a held card lets this session write: one table, keyed by the lane.
 *
 * The rule the workflow states — claim, plan, contract, sign, then `execute` before editing —
 * used to have no gate. The only barrier was plan *mode*, which is a property of the session and
 * ends at approval, before the card crosses into `execute`; a session that never entered plan
 * mode (resumed, non-interactive, `plan` toggled off) had no barrier at all. So the key here is
 * the card's lane, which is the record rather than a mode, and it is read from the cards the
 * session already holds (`context.ts`'s `heldCards`).
 *
 * The leash therefore begins at `claim`: `card.ts` keeps a card in the pool ownerless, so a
 * backlog card is never in `held` and nothing here can see it. A session whose work is still
 * unclaimed is gated by nothing, which is why the step before this table — whether there is a
 * card at all — is `enter-gate.ts`'s question and not a branch of this one.
 *
 * That last sentence was written when a card-less member's tools were *removed* instead; they are
 * not any more (#1173). The table answers the no-card state too, because it is the one state only
 * a hide ever spoke for: a team member holding nothing is owed the two verbs that give it a card,
 * and a seat or a solo board — `leashed` — is owed nothing. Nothing is hidden now, so nothing can
 * go missing; the sentence is the whole of the narrow.
 *
 * What this deliberately is not: a sandbox. A command under an `execute` card is judged by lane and
 * not by path, because a command's effect is not decidable — and that covers the tools that run one
 * as well as the shell, which is why `job` and `watch` are judged by the action they name; a session
 * holding no card writes exactly as it always did, because a board must never brick work that is not
 * its own; and a `done` card gates nothing, because what comes after a finished card is `next`'s
 * business.
 *
 * Value-only apart from path resolution through `lib/path.ts`, and that is the same resolution a
 * claim takes (`extensions/session-bus/resolve.ts`), so a card's `paths` mean one thing to the
 * gate and another to nobody.
 */

import { resolve } from "node:path";
import { type ModePhrasing, readOnlyBashRefusal } from "../../lib/git/read-command.ts";
import { isInsideReal } from "../../lib/core/path.ts";
import { type Card } from "../../lib/board/card.ts";
import { cardRef } from "../../lib/board/card.ts";
import { laneFacts } from "../../lib/workflow/view.ts";
import { BASH_TOOL, EDIT_TOOL, JOB_TOOL, SUBAGENT_TOOL, WATCH_TOOL, WRITE_TOOL } from "../../lib/host/tool-names.ts";

/** The one shell with no read-only form: it is judged by lane, and never by the git grammar. */
const POWERSHELL_TOOL = "powershell";

/** One tool judged by the action it names: what runs a command, what is bookkeeping, and the noun a refusal says. */
interface JudgedAction {
	/** The actions that run a command, so a lane before `execute` refuses them. */
	runs: readonly string[];
	/** The actions that read a job already on the books or clean one up; everything here is allowed. */
	reads: readonly string[];
	/** What the refusal calls the work: "a background command", "a watcher". */
	what: string;
}

/**
 * The tools whose action decides whether a call runs a command, and the noun a refusal names.
 *
 * `job` and `watch` are the two ways to run one without `bash`: `job start` spawns a process, `job
 * send` drives its stdin, and `watch add` tails a command. Their other actions read a job already
 * on the books or clean one up — `kill`, `stop`, `clear` — and write no tree, so the lane has
 * nothing to say about them. Both lists are here rather than only the reads because a suite walks
 * them against each tool's own verb table: an action added later has to be classified, and the suite
 * fails until it is. Exported for that walk, which lives under `test/` because an extension's tests
 * may not import another extension's modules (`test/boundaries.test.ts`).
 */
export const ACTION_JUDGED: Record<string, JudgedAction> = {
	[JOB_TOOL]: {
		runs: ["start", "send"],
		reads: ["list", "status", "logs", "kill", "wait", "clear"],
		what: "a background command",
	},
	[WATCH_TOOL]: { runs: ["add"], reads: ["list", "status", "matches", "logs", "stop", "clear"], what: "a watcher" },
};

/** The board's own words for the shell guard, so its refusals read like the rest of the board's. */
const BOARD_PHRASING: ModePhrasing = { label: "board", whileDoing: "for a card outside execute" };

/** One tool call as the gate reads it: the name, and the parameters it would run with. */
export interface GateCall {
	/** The registered tool's name. */
	tool: string;
	/** The call's parameters, mutated when a `subagent` is pinned read-only. */
	input: unknown;
}

/** What the gate needs from the session it judges for. */
export interface GateDeps {
	/**
	 * The worktree the card's `paths` resolve against: the store's `root()`, which is the
	 * repository the hints are written relative to and the one a claim resolves against.
	 */
	root: string;
	/**
	 * Pin a `subagent` call read-only, or say why it cannot be pinned. One body, in
	 * `lib/policy.ts`, shared with plan mode; the gate does not spell the probe again.
	 */
	pinSubagent: (input: unknown) => string | undefined;
	/**
	 * Whether holding nothing is a state this session is owed a sentence about.
	 *
	 * A team member is: the two verbs that give it a card are the answer, and the round is the reason
	 * its work waits. A board with no bus is somebody's own list, leashed by nothing; and the seat is
	 * a licence — it can hold no card (`lead.ts`'s `seatTakes`) and is refused nothing here.
	 */
	leashed: boolean;
}

/**
 * Why this session may not make `call`, or `undefined` when it may.
 *
 * The cards decide and nothing else: a session holding no card in `plan`, `blocked`, or
 * `execute` is the ordinary answer — a card in the pool has no holder, so it is not in `held` at
 * all — and so is every tool this table does not judge — the board, session, team, plan, todo, and
 * goal verbs are how a card leaves its lane, and a refusal that trapped a session in one would be
 * a board nobody could use.
 *
 * The one exception is a leashed session holding nothing: it is the state a member is *in* before it
 * takes a card, and the whole answer is the two verbs that end it.
 */
export function gateRefusal(held: readonly Card[], call: GateCall, deps: GateDeps): string | undefined {
	const live = held.filter((card) => card.lane !== "done");
	if (live.length === 0) return deps.leashed ? judged(NO_CARD, call, deps) : undefined;
	const executing = live.filter((card) => card.lane === "execute");
	if (executing.length > 0) {
		const scoped = call.tool === WRITE_TOOL || call.tool === EDIT_TOOL;
		return scoped ? scopeRefusal(executing, call.input, deps.root) : undefined;
	}
	// Nothing is in execute, so every card held is on its way there and the work is not this
	// session's to start yet. The whole set is named rather than one of them: `board.wip.perOwner`
	// may be above one, and the gate cannot tell which card a call means, so a sentence about a
	// chosen card would answer a call about a different one.
	return judged(subjectOf(live), call, deps);
}

/**
 * The table itself, for one state: which calls do work, and the sentence that says why not.
 *
 * Two states share it — a set of cards on their way to `execute`, and a member holding none — because
 * the question a call asks is the same one, and two copies of this ladder would be two answers to it.
 */
function judged(subject: Subject, call: GateCall, deps: GateDeps): string | undefined {
	if (call.tool === WRITE_TOOL || call.tool === EDIT_TOOL) return laneRefusal(subject, "a file write");
	if (call.tool === SUBAGENT_TOOL) {
		const unpinned = deps.pinSubagent(call.input);
		return unpinned === undefined ? undefined : subagentRefusal(subject, unpinned);
	}
	if (call.tool === BASH_TOOL) return shellRefusal(subject, call.input);
	if (call.tool === POWERSHELL_TOOL) return laneRefusal(subject, "a PowerShell command");
	const actionJudged = ACTION_JUDGED[call.tool];
	if (actionJudged !== undefined) {
		return runsAction(call.input, actionJudged) ? laneRefusal(subject, actionJudged.what) : undefined;
	}
	return undefined;
}

/**
 * Whether an action-judged call does the one thing its lane cares about, or bookkeeping.
 *
 * The action is the model's argument, so only an action this record calls a read is a read: an
 * absent one, a non-string, or a verb neither list names is the lane's business, because a call the
 * table cannot classify is not bookkeeping.
 */
function runsAction(input: unknown, judged: JudgedAction): boolean {
	const action = (input as { action?: unknown } | undefined)?.action;
	return typeof action !== "string" || !judged.reads.includes(action);
}

/** The refusal for a `write`/`edit` outside every `execute` card's `paths`, or `undefined` inside one. */
function scopeRefusal(executing: readonly Card[], input: unknown, root: string): string | undefined {
	const requested = pathOf(input);
	if (requested === undefined) return undefined;
	// An unscoped card names no paths, and the session that wrote it chose not to say where the
	// work happens; the gate says nothing it cannot know rather than inventing a boundary.
	const scoped = executing.filter((card) => card.paths.length > 0);
	if (scoped.length === 0) return undefined;
	const target = resolve(root, requested);
	if (!isInsideReal(root, target)) {
		return `board: ${requested} is outside the worktree, so no card's paths can name it.`;
	}
	if (scoped.some((card) => card.paths.some((hint) => isInsideReal(resolve(root, hint), target)))) return undefined;
	const card = scoped[0];
	const named = card.paths.map((path) => `\`${path}\``).join(", ");
	return `board: ${cardRef(card.id)} in execute names ${named}; ${requested} is outside them — \`card edit ${card.id} paths [...]\` adds it.`;
}

/** The refusal for a `bash` call the lane does not allow, or `undefined` when it is read-only git. */
function shellRefusal(subject: Subject, input: unknown): string | undefined {
	// The one body plan mode also runs: an empty command, the git grammar, and the approved command
	// written back onto the call. Its sentence names no card, and a batch's door clause names none
	// either, so the state is named here — one card is already named by the door that ends the sentence.
	const state = subject.single ? "" : `${subject.state}. `;
	const reason = readOnlyBashRefusal(input, subject.phrasing, `${state}${subject.route} ${subject.exit}`);
	return reason === undefined ? undefined : `board: ${capitalized(reason)}`;
}

/** The refusal for a `subagent` the lane cannot pin read-only. */
function subagentRefusal(subject: Subject, unpinned: string): string {
	return `board: ${subject.state}; ${unpinned} ${subject.route} ${subject.exit}`;
}

/** The whole refusal for a call the cards' lane does not allow. */
function laneRefusal(subject: Subject, what: string): string {
	return `board: ${subject.state}; ${what} needs the card in execute. ${subject.route} ${subject.exit}`;
}

/**
 * What a refusal says about the cards it is about: their state, the route to `execute`, and the way
 * out of holding them.
 *
 * One card reads exactly as it always has, because that is the case the settings default to and the
 * sentences are a surface a suite pins. Several are named together: the lane cap is a setting, so a
 * session may hold a batch, and the sentence has no card to pick — the door is named instead of one
 * card's route.
 */
interface Subject {
	/** `#928 is in plan`, `#928 and #929 are in plan`, `#928 is in plan and #929 is in blocked`. */
	state: string;
	/** What still stands between the cards and `execute`. */
	route: string;
	/** The escape hatch. */
	exit: string;
	/** Whether one card is named, which the shell's grammar already says without a prefix. */
	single: boolean;
	/** The words the shell's read-only grammar prints while it refuses. */
	phrasing: ModePhrasing;
}

/**
 * The member holding nothing: where it stands, the two verbs that give it a card, and the door off
 * the round.
 *
 * The one state a hide ever spoke for, asserted here instead. A set that removed the tools and a
 * sentence that explained the removal were two answers to one question, and the sentence could never
 * arrive: Pi answers a call to a tool outside the active set with "not found" before `tool_call`.
 */
const NO_CARD: Subject = {
	state: "no card of yours is open",
	route: "`card take <id>` then `card move <id> lane: execute` opens the work.",
	exit: "Or `/team leave` to work without the round.",
	single: false,
	phrasing: { label: "board", whileDoing: "with no card in hand" },
};

/** The door a batch names, since there is no single card to move. */
const MOVE_ASKS = "Move the one you are working with `card move <id> lane: execute`";

/** The other half of that door: one whose contract nobody approved is not movable yet. */
const NEEDS_CONTRACT = "a card nobody approved needs `contract` first";

/** The batch's escape hatch: one release per card the session is not working. */
const RELEASE_ASKS = "Or `card release <id>` for the card you are not working.";

function subjectOf(cards: readonly Card[]): Subject {
	const only = cards.length === 1 ? cards[0] : undefined;
	if (only !== undefined) {
		return {
			state: `${cardRef(only.id)} is in ${only.lane}`,
			route: routeSentence(only),
			exit: exitSentence(only),
			single: true,
			phrasing: BOARD_PHRASING,
		};
	}
	const approved = cards.every((card) => card.contract?.approved !== undefined);
	return {
		state: laneClause(cards),
		route: approved ? `${MOVE_ASKS}.` : `${MOVE_ASKS}; ${NEEDS_CONTRACT}.`,
		exit: RELEASE_ASKS,
		single: false,
		phrasing: BOARD_PHRASING,
	};
}

/** The set's lanes: one clause when they agree, one per card when they do not. */
function laneClause(cards: readonly Card[]): string {
	const lane = cards[0]?.lane;
	const agreed = lane !== undefined && cards.every((card) => card.lane === lane);
	if (agreed) return `${listed(cards.map((card) => cardRef(card.id)))} are in ${lane}`;
	return listed(cards.map((card) => `${cardRef(card.id)} is in ${card.lane}`));
}

/** `a`, `a and b`, `a, b and c` — the clauses a sentence names together. */
function listed(parts: readonly string[]): string {
	const last = parts[parts.length - 1];
	if (last === undefined || parts.length === 1) return parts.join("");
	return `${parts.slice(0, -1).join(", ")} and ${last}`;
}

/** What still stands between the card and execute, as the one clause that ends the refusal. */
function routeSentence(card: Card): string {
	if (card.contract?.approved === undefined) return `${capitalized(laneFacts(card.lane).route)} Approval clears it.`;
	return `\`card move ${card.id} lane: execute\` clears it.`;
}

/** The escape hatch: a session that is not doing this card's work releases it and writes. */
function exitSentence(card: Card): string {
	return `Or \`card release ${card.id}\` to work without it.`;
}

/** `sentence` with its first letter up, because it follows a full stop or a colon. */
function capitalized(sentence: string): string {
	return `${sentence.slice(0, 1).toUpperCase()}${sentence.slice(1)}`;
}

/** The path a `write`/`edit` call names, when it names one. */
function pathOf(input: unknown): string | undefined {
	const path = (input as { path?: unknown } | undefined)?.path;
	return typeof path === "string" && path !== "" ? path : undefined;
}
