/**
 * Whether a held card lets this session write: one table, keyed by the lane.
 *
 * The rule the workflow states — claim, plan, contract, sign, then `execute` before editing —
 * used to have no gate. The only barrier was plan *mode*, which is a property of the session and
 * ends at approval, before the card crosses into `execute`; a session that never entered plan
 * mode (resumed, non-interactive, `plan` toggled off) had no barrier at all. So the key here is
 * the card's lane, which is the record rather than a mode, and it is read from the cards the
 * session already holds (`card/context.ts`'s `heldCards`).
 *
 * The leash therefore begins at `claim`: `card.ts` keeps a card in the pool ownerless, so a
 * backlog card is never in `held` and nothing here can see it. A session whose work is still
 * unclaimed is gated by nothing, which is why the step before this table — whether there is a
 * card at all — is `enter-gate.ts`'s question and not a branch of this one.
 *
 * That last sentence was written when a card-less member's tools were *removed* instead; they are
 * not any more (#1173). The table answers the no-card state too, because it is the one state only
 * a hide ever spoke for: a team member holding nothing is owed the two verbs that give it a card,
 * and a seat is owed nothing; a member without a card is leashed. Nothing is hidden now, so nothing can
 * go missing; the sentence is the whole of the narrow.
 *
 * What this deliberately is not: a sandbox. Its subject is the checkout — a card's `paths` and the
 * files under them — so a tool whose writes land outside it (`memory`'s store under the agent
 * directory, a `worktree` the session moves into, the owner's chat, a fetch cache) is the person's
 * own state, and its exemption is a decision rather than an oversight (#1307). Making every
 * mutating tool take this gate was declined, because the gate would have to know each tool's write
 * surface and no `paths` entry can express `~/.pi/agent`. A command under an `execute` card is
 * judged by lane and
 * not by path, because a command's effect is not decidable — and that covers the tools that run one
 * as well as the shell, which is why `job` is judged by the action it names; a session
 * holding no card writes exactly as it always did, because a board must never brick work that is not
 * its own; and a `done` card gates nothing, because what comes after a finished card is `next`'s
 * business.
 *
 * Value-only apart from path resolution through `lib/path.ts`, and that is the same resolution a
 * claim takes (`mail/resolve.ts`), so a card's `paths` mean one thing to the
 * gate and another to nobody.
 */

import { resolve } from "node:path";
import { isInsideReal } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { GIT_VERBS } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { type Card } from "../board/card.ts";
import { cardRef } from "../board/card.ts";
import { speaks } from "../board/sign.ts";
import { laneFacts } from "./view.ts";
import { worktreeCardRefusal } from "./worktree.ts";
import {
	BASH_TOOL,
	CODE_TOOL,
	CODEMODE_TOOL,
	EDIT_TOOL,
	GIT_TOOL,
	GOAL_TOOL,
	JOB_TOOL,
	PLAN_TOOL,
	PROJECT_TOOL,
	QUESTION_TOOL,
	READ_DOC_TOOL,
	SUBAGENT_TOOL,
	TODO_TOOL,
	TOOL_SEARCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WRITE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { CARD_TOOL, TEAM_TOOL } from "../tool/names.ts";

/** The Windows shell, which no list admits: the lane judges it as it judges `bash`. */
export const POWERSHELL_TOOL = "powershell";

/** One tool judged by the action it names: what runs a command, what is bookkeeping, and the noun a refusal says. */
interface JudgedAction {
	/** The actions that run a command, so a lane before `execute` refuses them. */
	runs: readonly string[];
	/** The actions that read a job already on the books or clean one up; everything here is allowed. */
	reads: readonly string[];
	/** What the refusal calls the work: "a background command", "a git write". */
	what: string;
}

/**
 * The `git` tool's two halves, read off its verb table rather than listed again here.
 *
 * The lane's question is "does this call do work in the tree", and the answer is the same `kind` the
 * schema and the prompt read — so a verb added to the table lands on the right side of the gate in the
 * same edit that publishes it.
 */
const GIT_WRITES = GIT_VERBS.actions.filter((verb) => GIT_VERBS.kind[verb] === "write");
const GIT_READS = GIT_VERBS.actions.filter((verb) => GIT_VERBS.kind[verb] === "read");

/**
 * The tools whose action decides whether a call runs a command, and the noun a refusal names.
 *
 * `job` and `git` are the two ways to work without `bash`: `job start` spawns a process,
 * `job send` drives its stdin, and the six `git` writes change the tree, a ref or the remote.
 * Their other actions read a job already on the books, clean one up, or read the repository —
 * `kill`, `clear`, `status`, `log` — and write no tree, so the lane has nothing to say about them.
 * Both lists are here rather than only the reads because a suite walks them against each tool's own
 * verb table: an action added later has to be classified, and the suite fails until it is. Exported so
 * a surface walk can hold the table against the registered tools.
 */
export const ACTION_JUDGED: Record<string, JudgedAction> = {
	[JOB_TOOL]: {
		runs: ["start", "send"],
		reads: ["list", "status", "logs", "kill", "wait", "clear"],
		what: "a background command",
	},
	[GIT_TOOL]: { runs: GIT_WRITES, reads: GIT_READS, what: "a git write" },
};

/**
 * How the lane treats one tool: judged in one of four shapes, or exempt with the reason stated.
 *
 * The four shapes are the gate's whole vocabulary — a file write judged by `paths`, a command, a
 * delegation that can be pinned read-only, and a tool whose own action decides. What the gate does
 * not judge is still a decision, so it is written as `exempt` with the sentence that says why: an
 * omission and a ruling must not read alike, which is how `memory`, `worktree`, `send_wechat` and
 * `web_fetch` came to sit outside the gate unremarked.
 */
export type Verdict =
	/** `write` and `edit`: refused by lane, and by `paths` once a card is in `execute`. */
	| { judge: "scope" }
	/** A tool that runs one command: `bash`, and the Windows shell no list admits. */
	| { judge: "command"; what: string }
	/** `subagent`: judged by whether the call can be pinned read-only. */
	| { judge: "subagent" }
	/** `job` and `git`: judged by the action the call names. */
	| { judge: "action"; action: JudgedAction }
	/** Not the lane's business, for the reason stated. */
	| { exempt: string };

/** The seven verbs that move a card out of its lane, and why a gate must not refuse one. */
const CARD_DOOR = "a card's own door — a refusal here would trap a session in the lane it is leaving";

/**
 * Every tool a session can call, and what the lane makes of it.
 *
 * A tool with no row is not judged: the gate must never refuse work it has no reason to, so the run
 * treats a missing row as a silent yes. What makes a missing row visible is the surface walk —
 * the registered tools against this table — so a tool added later cannot arrive unclassified, and the
 * failure names the tool and the two ways out.
 *
 * The exemption sentences are the record `#1307` lands in: `memory` writes neither the tree nor
 * nothing, and its row says so rather than pretending the question is settled.
 */
export const TOOL_LANES: Record<string, Verdict> = {
	[WRITE_TOOL]: { judge: "scope" },
	[EDIT_TOOL]: { judge: "scope" },
	[BASH_TOOL]: { judge: "command", what: "a shell command" },
	[POWERSHELL_TOOL]: { judge: "command", what: "a PowerShell command" },
	[SUBAGENT_TOOL]: { judge: "subagent" },
	[JOB_TOOL]: { judge: "action", action: ACTION_JUDGED[JOB_TOOL] },

	[CARD_TOOL]: { exempt: CARD_DOOR },
	[TEAM_TOOL]: { exempt: CARD_DOOR },
	[PLAN_TOOL]: { exempt: CARD_DOOR },
	[TODO_TOOL]: { exempt: CARD_DOOR },
	[GOAL_TOOL]: { exempt: CARD_DOOR },
	[QUESTION_TOOL]: { exempt: CARD_DOOR },

	read: { exempt: "reads a file and writes nothing" },
	grep: { exempt: "searches the tree and writes nothing" },
	find: { exempt: "finds paths and writes nothing" },
	ls: { exempt: "lists a directory and writes nothing" },
	[READ_DOC_TOOL]: { exempt: "reads a document and writes nothing" },
	[CODE_TOOL]: { exempt: "reads the code graph and maintains only the local .codegraph cache" },
	open_path: { exempt: "hands a path to the desktop and writes nothing" },
	[GIT_TOOL]: { judge: "action", action: ACTION_JUDGED[GIT_TOOL] },

	[TOOL_SEARCH_TOOL]: { exempt: "searches tool metadata and writes no tree" },
	[CODEMODE_TOOL]: { exempt: "runs scripts whose nested tool calls the lane gate judges again" },
	[PROJECT_TOOL]: { exempt: "initializes git or records the project check — repository setup, not card work" },
	[WEB_FETCH_TOOL]: { exempt: "writes the fetch cache, outside the checkout the round governs" },
	[WEB_SEARCH_TOOL]: { exempt: "reads the network and writes no tree" },
	send_wechat: { exempt: "posts to the owner's chat, outside the checkout" },
	code_review: { exempt: "records a review in its own store, not the tree" },
	worktree: { exempt: "creates and removes checkouts — the round's furniture, not a file in one" },
	memory: {
		exempt: "writes the note store under the agent directory — the person's own state, not the checkout",
	},
};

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
	/**
	 * Why this session's tree is not a linked worktree, when `team.worktree.required` is on and a card
	 * is held. Absent is the setting off or no git answer to the question — what cannot be read gates
	 * nothing.
	 */
	worktreePremise?: string;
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
		// The worktree rule answers before the path boundary, and only for a call that does work: reads,
		// the board's own verbs and a subagent pinned read-only still run from the checkout.
		if (deps.worktreePremise !== undefined && isWork(call, deps)) {
			return worktreeRefusal(executing, deps.worktreePremise);
		}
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
 * The refusal for one state, read off `TOOL_LANES`: which calls do work, and the sentence that says
 * why not.
 *
 * Two states share it — a set of cards on their way to `execute`, and a member holding none — because
 * the question a call asks is the same one, and two copies of this ladder would be two answers to it.
 *
 * Only a row that says *how* the lane judges a call can refuse it: an exempt row and a tool with no
 * row are both allowed, because the gate must never refuse work it has no reason to. The table's
 * completeness is a suite's to hold, not the run's — see `TOOL_LANES`.
 */
function judged(subject: Subject, call: GateCall, deps: GateDeps): string | undefined {
	const verdict = TOOL_LANES[call.tool];
	if (verdict === undefined || "exempt" in verdict) return undefined;
	switch (verdict.judge) {
		case "scope":
			return laneRefusal(subject, "a file write");
		case "command":
			return laneRefusal(subject, verdict.what);
		case "subagent": {
			const unpinned = deps.pinSubagent(call.input);
			return unpinned === undefined ? undefined : subagentRefusal(subject, unpinned);
		}
		case "action":
			return runsAction(call.input, verdict.action) ? laneRefusal(subject, verdict.action.what) : undefined;
	}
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

/** Whether a call does work in the tree: the judged verdicts, minus a subagent that pins read-only. */
function isWork(call: GateCall, deps: GateDeps): boolean {
	const verdict = TOOL_LANES[call.tool];
	if (verdict === undefined || "exempt" in verdict) return false;
	switch (verdict.judge) {
		case "scope":
		case "command":
			return true;
		case "action":
			return runsAction(call.input, verdict.action);
		case "subagent":
			return deps.pinSubagent(call.input) !== undefined;
	}
}

/** The refusal for execute cards worked outside a linked worktree (`team.worktree.required`). */
function worktreeRefusal(executing: readonly Card[], premise: string): string {
	const only = executing.length === 1 ? executing[0] : undefined;
	const subject =
		only !== undefined
			? `${cardRef(only.id)} in execute`
			: `${listed(executing.map((card) => cardRef(card.id)))} are in execute`;
	return worktreeCardRefusal(subject, premise);
}

/** The refusal for a `write`/`edit` outside every `execute` card's `paths`, or `undefined` inside one. */
function scopeRefusal(executing: readonly Card[], input: unknown, root: string): string | undefined {
	const requested = pathOf(input);
	if (requested === undefined) return undefined;
	const target = resolve(root, requested);
	// The worktree's edge is the first answer: no hint the author can add reaches past it, so a
	// sentence asking for one would name a remedy that cannot work.
	if (!isInsideReal(root, target)) {
		return `board: ${requested} is outside the worktree, so no card's paths can name it.`;
	}
	const unscoped = executing.filter((card) => card.paths.length === 0);
	// One card naming no boundary is enough to refuse the whole set: the gate cannot tell which card a
	// call means (`gateRefusal`), so a sibling's hint would license work nobody recorded (#1360).
	if (unscoped.length > 0) return noPathsRefusal(unscoped);
	if (executing.some((card) => card.paths.some((hint) => isInsideReal(resolve(root, hint), target)))) return undefined;
	const card = executing[0];
	const named = card.paths.map((path) => `\`${path}\``).join(", ");
	return `board: ${cardRef(card.id)} in execute names ${named}; ${requested} is outside them — \`card edit ${card.id} paths [...]\` adds it.`;
}

/**
 * The refusal for an `execute` card that names no paths: a boundary nobody drew contains nothing.
 *
 * The silence this replaces (#1358) read an empty `paths` as "unscoped", so every write passed, and the
 * one card shape with no boundary was the one the whole checkout bounded. Nothing said so either:
 * `paths` is optional on `add` and `edit`, the move into `execute` never asks for it, and a refusal is
 * the only surface that repeats. The door is the verb that draws the boundary, and a card that really
 * means the whole checkout says so with `.` or the directory its files share.
 *
 * It fires on the set, not on the card (#1360): a session holding one unscoped card beside a scoped one
 * used to write anywhere the scoped card's hints reached, because the gate asks whether *some* card
 * admits the write and cannot ask which card means it. A sibling's boundary is no substitute for the
 * card saying where its own work lives, so the whole set is refused until the empty one names paths.
 * Naming it aloud instead was declined: `tool_call` cannot speak on an allow, so that would add the
 * package's first annotate path for a state only a raised `board.wip.perOwner` can reach.
 */
function noPathsRefusal(executing: readonly Card[]): string {
	const only = executing.length === 1 ? executing[0] : undefined;
	if (only !== undefined) {
		return `board: ${cardRef(only.id)} in execute names no paths, so every write is outside it — \`card edit ${only.id} paths [...]\` names the boundary.`;
	}
	const named = listed(executing.map((card) => cardRef(card.id)));
	return `board: ${named} are in execute and name no paths, so every write is outside them — \`card edit <id> paths [...]\` names each boundary.`;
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
	route:
		"`card take <id>`, then `plan` action `write`, `plan` action `present` (not `card present`), `contract` and `card present`; an approval opens `execute`.",
	exit: "Or `/team leave` to work without the round.",
};

/** What opens a batch of cards that are still waiting for a contract. */
const RECORD_ASKS =
	"Record each with `plan` action `write`, `plan` action `present`, then `contract` and `card present`; an approval opens `execute`";

/** What a batch whose contracts are already approved is owed. */
const APPROVED_ASKS = "Each approval opens `execute`";

/** The batch's escape hatch: one release per card the session is not working. */
const RELEASE_ASKS = "Or `card release <id>` for the card you are not working.";

function subjectOf(cards: readonly Card[]): Subject {
	const only = cards.length === 1 ? cards[0] : undefined;
	if (only !== undefined) {
		return {
			state: `${cardRef(only.id)} is in ${only.lane}`,
			route: routeSentence(only),
			exit: exitSentence(only),
		};
	}
	const approved = cards.every((card) => speaks(card, "approve") !== undefined);
	return {
		state: laneClause(cards),
		route: `${approved ? APPROVED_ASKS : RECORD_ASKS}.`,
		exit: RELEASE_ASKS,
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
	// The sign that still speaks, not the record beside it: a re-planned contract keeps the approval
	// and stops answering for it, and telling that session `card resume` clears it would print the
	// contradiction the refusal exists to avoid (#1532).
	if (speaks(card, "approve") === undefined)
		return `${capitalized(laneFacts(card.lane).route)} An approval opens \`execute\`.`;
	return `Its approval opens \`execute\`.`;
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
