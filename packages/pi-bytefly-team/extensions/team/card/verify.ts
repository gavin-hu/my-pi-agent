/**
 * The acceptance command a contract names, and the one run a spot-check records.
 *
 * A contract's `verify` line is a promise the board can check: the sign's own call runs it and
 * keeps `{ cmd, exit, at, root, branch, checkout, sha }` on the sign (`extensions/team/board/contract.ts`).
 * Nothing here decides anything — the board never executes a command on its own, and the store
 * never reads this module — so what it owns is the run itself: one shell, a bound, and the tail of
 * what it said, beside the tree it was started in.
 *
 * The bound is the only thing keeping a sign finite. A command that outlives it is killed with
 * its tree through `./child.ts`, and the answer says `killed`, which no door records as a result.
 *
 * The tail is for the refusal, never for the sign: a record keeps a verdict, and an output
 * buffer in a card file would grow with whatever the command decided to print.
 */

import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type ChildSink, type ChildSlot, createChildSupervisor } from "./child.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { sanitizeLine, shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

import {
	createExecRunner,
	currentBranch,
	defaultBranch,
	gitCommonDir,
} from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { Card } from "../board/card.ts";
import type { Verification } from "../board/contract.ts";
import type { LandingMode } from "../board/settings.ts";
import { commitAndTree, pairRefusal, treeOfCommit, type TreeOfSha } from "../board/pair.ts";
import { planEvidence, type RecordedRun, reusedEvidence } from "../evidence/evidence.ts";
import { short } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { behindBase, carriedPast, dirtyTree, mergeClean, PLATFORM_PATHS, type TreePaths } from "../git/facts.ts";
import { landSubject } from "./land-subject.ts";
import { failedSpotCheck, killedSpotCheck, reviewGate } from "./lead.ts";
import { presentGate } from "./signs.ts";
import type { VerifyOutcome, VerifyRun } from "./answer.ts";
import type { Actor } from "../board/contract.ts";

/**
 * The tree one commit names, bound to the tree the run was made in.
 *
 * The rule itself is `extensions/team/board/pair.ts`'s, beside the record's shape; the door asks this module for
 * it because a run and the pair it records are one question, and `card present` imports nothing else.
 */
export function treeOfSha(pi: Pick<ExtensionAPI, "exec">, cwd: string): TreeOfSha {
	return treeOfCommit(createExecRunner(pi), cwd);
}

/** How long one run may take before it is killed with its tree. */
export const VERIFY_TIMEOUT_MS = 10 * 60_000;

/**
 * What a red check is diagnosed against, when the repository names one: `pen.gate`'s line.
 *
 * The board used to run this repository's size gates before every card's own line, so a green sign
 * meant the repository's bars held whatever the card remembered to name (#849, #853). That pre-run is
 * gone — a review proves the card, and the landing proves the repository — so the declared gate is
 * asked only once the card's own check has failed, where its answer decides *whose* failure it is.
 * Nothing here spells a command: the repository states its own in `bytefly.json`.
 */

/** Characters of output kept for a refusal: enough for a failing assertion, not the whole log. */
export const MAX_VERIFY_OUTPUT = 400;

/**
 * The tree a run was started in, as git answers for it: the commit, the branch, and which of the
 * repository's trees it is.
 *
 * A sha names a commit and a commit backs every worktree of a branch, so a reader who has only the
 * commit cannot say *where* the evidence was taken. `checkout` is the one word a path does not say
 * at a glance — work is made in a worktree and lands in the checkout — and it is absent when git
 * cannot name the tree rather than guessed, so a record never claims a tree it did not run in.
 */
export interface TreeFacts {
	/** The commit the tree was on. */
	sha?: string;
	/**
	 * That commit's tree, as `rev-parse HEAD^{tree}` names it: a landing compares it with the tree the
	 * committed branch carries, so a sign naming another tree is refused rather than merged under (#1320).
	 * Absent when git cannot name the commit, and on every sign written before this was recorded.
	 */
	tree?: string;
	/** The branch it had checked out, which a detached HEAD does not have. */
	branch?: string;
	/** `true` when the tree is the repository's checkout rather than one of its worktrees. */
	checkout?: true;
	/**
	 * Whether the tree carries a commit the base branch does not already have.
	 *
	 * The spot-check's own question, asked before it runs anything: a tree that is the base runs a
	 * contract's `verify` on the base, where it passes by construction and the sign attests nothing.
	 * Absent when git cannot name the base or cannot place the commit, which refuses nothing.
	 */
	carries?: boolean;
	/** The branch that answer was taken against, so a refusal can name both ends. */
	base?: string;
	/**
	 * The base's tip, when it holds a commit this tree does not — the fact a landing pays for.
	 *
	 * A sign names a tree and the landing merges it into a base that may have moved since, so a review
	 * that cannot say so costs the holder a sync merge, a second `verify` and a second sign. Absent when
	 * the base was already in the tree, and when git could not answer either end.
	 */
	behind?: { base: string; sha: string };
	/**
	 * Whether {@link behind}'s base merges into this tree without a conflict, as git's own trial merge
	 * answers it.
	 *
	 * The fact that makes a sync after the sign pointless: the landing merges the same two trees with
	 * `--no-ff`, so a clean answer here is the reconciliation the holder would otherwise fetch to prove.
	 * `true` is a clean merge, `false` a conflict, and absent is git unable to answer — an older git, or a
	 * read that failed — which asserts nothing and leaves the sentence as it was (card #1073).
	 */
	clean?: boolean;
	/**
	 * The paths `git status --porcelain` named, when the tree held work no commit does (#1320): `38eaf6c7e`
	 * plus one uncommitted row is not the test `38eaf6c7e` was. Absent means clean **or** git would not say
	 * — one answer, because a read that failed refuses nothing — and it is never an empty list.
	 */
	dirty?: string[];
}

/**
 * How a door reads the facts of the tree it is about to run in: one git question per sign, so the
 * gate's tree is git's answer and not the caller's guess.
 */
export type TreeReader = (cwd: string) => Promise<TreeFacts>;

/** The one answer a door records: the evidence, or the run that stopped the spot-check. */
export type VerifyAnswer = { verified: Verification } | { failure: VerifyOutcome };

/**
 * The production run: a shell in `cwd`, its output merged and clipped, killed at the bound.
 *
 * `shell: true` because a contract line is a command a person wrote — `bun test --changed=main` —
 * and not an argv the board could split without guessing at quoting. The supervisor is
 * `./child.ts`'s, so the SIGTERM → SIGKILL escalation has one implementation
 * rather than a second copy of it here.
 */
export function defaultVerifyRun(
	timeoutMs: number = VERIFY_TIMEOUT_MS,
	supervisor = createChildSupervisor(),
): VerifyRun {
	return async (command, cwd) => {
		const slot: ChildSlot = {};
		let tail = "";
		let timedOut = false;
		return new Promise<VerifyOutcome>((resolve) => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const settle = (outcome: VerifyOutcome): void => {
				if (timer !== undefined) clearTimeout(timer);
				supervisor.clearTimer(slot);
				resolve(outcome);
			};
			const sink: ChildSink = {
				onData(chunk) {
					tail = keepTail(tail + chunk.toString("utf8"));
				},
				onSettled(outcome) {
					if (outcome.kind === "failed") return settle({ exit: -1, output: outcome.message, killed: false });
					// A killed run has no exit code: the signal is what ended it, and the bound is ours.
					const exit = outcome.code ?? -1;
					settle({ exit, output: tail, killed: timedOut });
				},
			};
			const failure = supervisor.start(slot, command, { cwd, shell: true }, sink);
			if (failure !== undefined) return settle({ exit: -1, output: failure, killed: false });
			timer = setTimeout(() => {
				timedOut = true;
				supervisor.terminate(slot);
			}, timeoutMs);
			timer.unref?.();
		});
	};
}

/** The last {@link MAX_VERIFY_OUTPUT} characters, so a chatty command cannot grow the buffer. */
function keepTail(text: string): string {
	return text.length <= MAX_VERIFY_OUTPUT ? text : text.slice(text.length - MAX_VERIFY_OUTPUT);
}

/**
 * Run the contract's command and answer with what a sign records, or the run that stopped it.
 *
 * Only a clean exit is a result: a red command is not a failed *call* — it is the check doing
 * its job — so the answer is the outcome itself and the door words the refusal. A run that
 * throws is an outcome with no exit, because a seam that broke must never read as a pass.
 */
export async function verifiedCommand(
	cmd: string,
	cwd: string,
	run: VerifyRun,
	now: () => number,
	tree?: TreeReader,
): Promise<VerifyAnswer> {
	const outcome = await run(cmd, cwd).catch(
		(error: unknown): VerifyOutcome => ({ exit: -1, output: messageOf(error), killed: false }),
	);
	if (outcome.killed || outcome.exit !== 0) return { failure: outcome };
	const read = await tree?.(cwd).catch(() => undefined);
	// The record names the tree the run finished in, and nothing else: `carries` and `base` are the
	// gate's question, asked before the process started, so a sign that stored them would describe a
	// moment the run had already moved past.
	const { carries: _carries, base: _base, ...facts } = read ?? {};
	// The tree is the run's own: the directory the command was started in, which is what the facts
	// beside it were read from. A reader can then tell a branch's evidence from the checkout's, and
	// a checkout's from the worktree the work was made in.
	return { verified: { cmd, exit: outcome.exit, at: now(), root: cwd, ...facts } };
}

/**
 * The tree a tree was on, through the git runner the rest of the board already uses.
 *
 * One call, three questions: the commit, the branch, and the git directory the tree shares with the
 * rest of the repository — whose parent is the checkout, which is how a worktree is told from the
 * tree everything lands in without naming a branch anybody's project may spell differently.
 */
export function treeOf(
	pi: Pick<ExtensionAPI, "exec">,
	mode: LandingMode = "auto",
	paths: TreePaths = PLATFORM_PATHS,
): TreeReader {
	const runGit = createExecRunner(pi);
	return async (cwd) => {
		const [snapshot, dirty, branch, common, base] = await Promise.all([
			// The commit and its tree in **one** `rev-parse`, because they are one fact and two calls let a
			// ref move between them: measured 2026-12-11, a present recorded the trunk's tip with the
			// branch's tree, which no commit can name (#1623). `revParseMany` is this module's own answer
			// to that, and its doc states the rule — a snapshot is one call, or it is two instants.
			commitAndTree(runGit, cwd),
			dirtyTree(runGit, cwd),
			currentBranch(runGit, cwd).catch(() => undefined),
			gitCommonDir(runGit, cwd).catch(() => undefined),
			defaultBranch(runGit, cwd, { fallback: true }).catch(() => undefined),
		]);
		const [sha, tree] = snapshot;
		// Both ends, or no answer: a tree whose commit git cannot name has nothing to compare, and a
		// base it cannot name is no evidence either — the same rule as a roster that would not read.
		const carries = base === undefined || sha === undefined ? undefined : await carriedPast(runGit, cwd, base);
		const behind = base === undefined ? undefined : await behindBase(runGit, cwd, base, mode);
		// Asked only about the two trees the landing would merge, and only once they are known to be two: a
		// conflict is a fact this presentation owes, and silence is the answer when git will not say.
		const clean = behind === undefined ? undefined : await mergeClean(runGit, cwd, behind.sha);
		// Resolved, because the two sides do not arrive in one spelling: git for Windows prints the
		// common directory with forward slashes while a cwd is native, and a POSIX literal under a
		// Windows cwd disagrees the same way. `dirname` alone compares bytes, and never matched there.
		const checkout = common !== undefined && paths.resolve(paths.dirname(common)) === paths.resolve(cwd);
		return {
			...(sha === undefined ? {} : { sha }),
			...(tree === undefined ? {} : { tree }),
			...(dirty === undefined ? {} : { dirty }),
			...(branch === undefined ? {} : { branch }),
			...(checkout ? { checkout: true as const } : {}),
			...(carries === undefined ? {} : { carries }),
			...(base === undefined ? {} : { base }),
			...(behind === undefined ? {} : { behind }),
			...(clean === undefined ? {} : { clean }),
		};
	};
}

/**
 * The tree's own uncommitted work and the trial merge live in `tree-facts.ts`, beside the two questions that
 * read them; what follows is the run, and the record it leaves.
 */

/**
 * The evidence one card's spot-check records, read from the card the store holds.
 *
 * Both doors sign — the tool's `review` and the person's `/board sign` — and both have to ask
 * the same question of the same field and word a failure the same way, so the read of the
 * contract, the run, and the sentence are one body here rather than two that drift. A card whose
 * contract names no command is `undefined`: nothing ran, and nothing is owed.
 *
 * The green path is **one process**: the contract's own line. The repository's gate is a diagnosis
 * rather than a prerequisite (`evidence.ts`), because the review proves the card and the landing
 * proves the repository — so a red check buys the gate's sentence, and a green one never pays for it.
 */
export async function verifySpotCheck(
	card: Card | undefined,
	cwd: string,
	run: VerifyRun,
	now: () => number,
	tree?: TreeReader,
	context: SpotContext = {},
): Promise<{ verified: Verification } | { error: string } | undefined> {
	const cmd = card?.contract?.verify;
	if (card === undefined || cmd === undefined) return undefined;
	// The tree first, before any process: a tree that carries no commit past the base *is* the base,
	// so the contract's line would pass there by construction and the sign would attest nothing about
	// the work. A tree git cannot place is no evidence of an empty one, so it signs as it always has.
	const asked = await tree?.(cwd).catch(() => undefined);
	if (asked?.carries === false) return { error: noWorkSentence(cwd, asked) };
	// A tree holding uncommitted work cannot be signed, and refusing here costs the run it would have
	// started: the gate you sign must be the tree that lands (#1320).
	if (asked?.dirty !== undefined) return { error: dirtySentence(cwd, asked) };
	// One run per ask, unless this board already made it on this very tree: the record it cites names
	// the command, the commit and its tree, so a moved tree can never hit.
	const plan = planEvidence({ cmd, target: asked, recorded: context.recorded ?? [] });
	if (plan === undefined) return undefined;
	if (plan.kind === "reuse") {
		// A cited run is the stamp a reader trusts without re-reading the tree, so the pair rule is asked of
		// it too: a record this board reused is evidence, and evidence that contradicts itself is not.
		const cited = { ...reusedEvidence(plan.run), subject: landSubject(card) };
		const refused = await pairRefusal(cited, context.treeOfSha);
		return refused === undefined ? { verified: cited } : { error: refused };
	}
	const answer = await verifiedCommand(plan.cmd, cwd, run, now, tree);
	// The merge's words are part of what the pen reads: a landed subject cannot be repaired, so the
	// review signs the one the landing will use. The landing re-derives it and refuses a drift.
	if ("verified" in answer) {
		// The record's own tree, asked again: a command can dirty the tree it was checked on (#1320).
		if (answer.verified.dirty !== undefined) return { error: dirtySentence(cwd, answer.verified) };
		const recorded = { ...answer.verified, subject: landSubject(card) };
		// The pair, before it can become evidence: a commit and a tree that disagree name no commit at all.
		const refused = await pairRefusal(recorded, context.treeOfSha);
		return refused === undefined ? { verified: recorded } : { error: refused };
	}
	// Red, so the party at fault is worth one more process: the repository's gate, when it named one.
	// The sentence is the whole of what the diagnosis buys, and it says whose failure this is.
	const gate = context.gate;
	if (gate === undefined) return { error: cardFailure(card, plan.cmd, answer.failure) };
	const diagnosed = await run(gate, cwd).catch(
		(error: unknown): VerifyOutcome => ({ exit: -1, output: messageOf(error), killed: false }),
	);
	if (diagnosed.exit !== 0 || diagnosed.killed) return { error: repositoryGateSentence(gate, diagnosed) };
	return { error: cardFailure(card, plan.cmd, answer.failure) };
}

/** What a spot-check is told beyond its own card: the repository's gate, and the runs already recorded. */
export interface SpotContext {
	/** The command the repository's own gate runs, absent when it declares none. */
	gate?: string;
	/** Every green run this board recorded, so one on this very tree is cited instead of repeated. */
	recorded?: readonly RecordedRun[];
	/**
	 * The tree a commit names, so a record's `sha` and `tree` can be held to each other.
	 *
	 * Absent is a board that cannot ask — the same silence every unproved fact here keeps — so a sign is
	 * never refused for a question nobody asked (#1623).
	 */
	treeOfSha?: TreeOfSha;
}

/** The sentence a red check earns from the card's own command: failed, or outlived its bound. */
function cardFailure(card: Card, cmd: string, failure: VerifyOutcome): string {
	const tail = outputLine(failure);
	const sentence = failure.killed
		? killedSpotCheck(card, cmd, VERIFY_TIMEOUT_MS)
		: failedSpotCheck(card, cmd, failure.exit);
	// The tail is what says why, and it rides the sentence as one clip rather than a second line.
	return tail === undefined ? sentence : `${sentence} — ${tail}`;
}

/**
 * What a sign is refused with when its tree carries nothing of its own.
 *
 * It names the directory, because the seat's fix is usually a different tree — the card's worktree,
 * through `root` — and it names the other door, because a card whose work is already in the base
 * cannot be reviewed at all: the landing carried the commit, so the merged tree is refused by the
 * same rule, and the close is `done` with an `instruction`.
 */
function noWorkSentence(cwd: string, facts: TreeFacts): string {
	const at = [facts.sha, facts.branch === undefined ? undefined : `on ${facts.branch}`]
		.filter((part): part is string => part !== undefined)
		.join(" ");
	const where = at === "" ? "at its HEAD" : `at ${at}`;
	return (
		`the tree at ${treeAt(cwd)} is ${where} and carries no commit past ${facts.base ?? "the base branch"}: ` +
		"a spot-check there would sign the base — name the card's worktree with `root`, or close the card with `done` and an `instruction` when the chain declares its merge."
	);
}

/**
 * What a sign is refused with when the tree it would run in holds work no commit does (#1320).
 *
 * The commit when git named one and the directory when it did not, then the paths — five of them, and past
 * five the directory they share rather than a name clipped mid-path. It ends on the rule rather than only
 * the fix: the gate you sign is the tree that lands, so the ways out are a commit and a revert.
 */
function dirtySentence(cwd: string, facts: Pick<TreeFacts, "sha" | "dirty">): string {
	const paths = facts.dirty ?? [];
	const what = paths.length === 1 ? "1 uncommitted change" : `${paths.length} uncommitted changes`;
	const at = facts.sha === undefined ? treeAt(cwd) : short(facts.sha);
	const list =
		paths.length <= MAX_DIRTY_PATHS ? paths.join(", ") : `${dirname(paths[0] ?? "")}/… and ${paths.length - 1} more`;
	return (
		`the tree at ${at} has ${what} — ${list}: ` +
		"the gate you sign must be the tree that lands, so commit the work or revert it."
	);
}

/** How many changed paths a refusal names before it summarises: enough to act on in one line. */
const MAX_DIRTY_PATHS = 5;

/**
 * A tree's path as a refusal prints it: the caller's own spelling, so `root` reads back, shortened
 * against home and never carrying a second line.
 */
function treeAt(cwd: string): string {
	return sanitizeLine(shortenPath(cwd, homedir()));
}

/**
 * What a spot-check is refused with when the tree it would run in is not a directory.
 *
 * A wrong `root` reached the run as a spawn the shell never started, and the board read the spawn's
 * `-1` as the command's own — `exited -1` about a gate that never ran, with the fix pointed at the
 * suite. So the one fact is answered before a process exists: the path is not there, or a file stands
 * where a directory was meant. A directory is `undefined`, and the run is the caller's to make.
 */
/** Whether two paths name the same place, through symlinks when both exist. */
function sameTree(a: string, b: string): boolean {
	const canonical = (value: string): string => {
		try {
			return realpathSync.native(value);
		} catch {
			return resolve(value);
		}
	};
	return canonical(a) === canonical(b);
}

/**
 * What a spot-check is refused with when `root` names a tree of another repository, or no repository.
 *
 * The trees a card's run may start in are this repository's checkout and its linked worktrees: git
 * answers each of them with the same common directory. Anything else would run the contract's verify
 * command in a tree the board never read.
 */
export async function foreignTreeSentence(
	pi: Pick<ExtensionAPI, "exec">,
	base: string,
	cwd: string,
): Promise<string | undefined> {
	const run = createExecRunner(pi);
	const [here, there] = await Promise.all([gitCommonDir(run, base), gitCommonDir(run, cwd)]);
	if (here !== undefined && there !== undefined && sameTree(here, there)) return undefined;
	return (
		`the tree at ${treeAt(cwd)} is not this repository's checkout or worktree, so the card's verify was not run — ` +
		"`root` names the card's worktree of this repository, or leave it out to use the session's tree."
	);
}

export function noTreeSentence(cwd: string, cmd: string): string | undefined {
	let state: "directory" | "absent" | "file";
	try {
		state = statSync(cwd).isDirectory() ? "directory" : "file";
	} catch {
		state = "absent";
	}
	if (state === "directory") return undefined;
	const what = state === "absent" ? "is not there" : "is not a directory";
	return (
		`the tree at ${treeAt(cwd)} ${what}, so \`${cmd}\` was not run — ` +
		"`root` names the card's worktree, the directory rather than its branch."
	);
}

/** What a spot-check is asked with: the card, the gate it must pass, and the tree to run in. */
export interface SpotCheck {
	card: Card;
	/** The session presenting or signing, which the gate is asked about. */
	actor: Actor;
	/** The account the presentation carries, so a card that cannot keep it starts no process. */
	note?: unknown;
	/** True when an independent reviewer signs its own fresh run rather than answering a presentation. */
	reviewer?: boolean;
	/** The tree the command runs in, which is the one the caller is working in. */
	cwd: string;
	run: VerifyRun;
	now: () => number;
	/** How the tree's own facts are read, so the record names the branch and which tree it was. */
	tree?: TreeReader;
	/** The command the repository's own gate runs, absent when it declares none. */
	gate?: string;
	/** Every green run this board recorded, so one on this very tree is cited instead of repeated. */
	recorded?: readonly RecordedRun[];
	/** The tree a commit names, so the run's `sha` and `tree` are held to each other (#1623). */
	treeOfSha?: TreeOfSha;
}

/**
 * The evidence a sign records, or nothing when no command should run.
 *
 * The gate is asked *before* the process, because a presentation that will be refused must not start
 * one — the lane, the holder, the asker and the note are all its — and it answers no
 * refusal of its own: the store asks the same questions under the lock, in the order a caller reads,
 * and its sentence is the one a result carries. An instruction runs nothing at all: it is the close a
 * gate did not get. A card whose contract names no command is `undefined` from
 * {@link verifySpotCheck}, which is the same answer it gives an instruction.
 */
export async function spotCheck(
	options: SpotCheck,
): Promise<{ verified: Verification } | { error: string } | undefined> {
	// A presentation asks the holder/seat gate; a reviewer's own run asks the reviewer's membership
	// gate. Either way a call the rule would refuse costs no process.
	if (options.reviewer === true) {
		const gate = reviewGate(options.card, options.actor, options.note);
		if ("error" in gate || gate.authority !== "reviewer") return undefined;
	} else if (presentGate(options.card, "review", options.actor, options.note) !== undefined) {
		return undefined;
	}
	// The tree before the run, and after the gate: a root that names no directory is a presentation
	// that cannot start, not a check that failed, so it costs no git read and no process.
	const missing = options.card.contract?.verify;
	if (missing === undefined) return undefined;
	const sentence = noTreeSentence(options.cwd, missing);
	if (sentence !== undefined) return { error: sentence };
	return verifySpotCheck(options.card, options.cwd, options.run, options.now, options.tree, {
		...(options.gate === undefined ? {} : { gate: options.gate }),
		...(options.recorded === undefined ? {} : { recorded: options.recorded }),
		...(options.treeOfSha === undefined ? {} : { treeOfSha: options.treeOfSha }),
	});
}

/**
 * What a red diagnosis refuses with: the repository's gate and its tail, never the card's.
 *
 * The failure is the repository's — a module or a suite past its bar is the state the trunk is in,
 * and the card is only the session that noticed — so the sentence must not read as a verdict on the
 * card's work, and it must name the command a reader can run.
 */
function repositoryGateSentence(gate: string, outcome: VerifyOutcome): string {
	const tail = outputLine(outcome);
	const said = outcome.killed
		? `\`${gate}\` did not finish within ${Math.max(1, Math.round(VERIFY_TIMEOUT_MS / 60_000))} minutes`
		: `\`${gate}\` exited ${outcome.exit}`;
	const sentence = `the repository's gates are red: ${said}, so nothing can be signed on this tree`;
	return tail === undefined ? `${sentence}.` : `${sentence} — ${tail}`;
}

/** The clipped output as one line a refusal can carry: merged, collapsed, and sanitized. */
export function outputLine(outcome: VerifyOutcome): string | undefined {
	const text = sanitizeLine(outcome.output).trim();
	return text === "" ? undefined : text;
}
