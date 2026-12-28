/**
 * The run a sign records: the one shape the board keeps as evidence, and the checks a stored one passes.
 *
 * This module is the floor of `lib/record/board`'s record modules (`card`, `contract`, `sign`, `lane`)
 * and imports none of them. It exists because `contract.ts` and `sign.ts` used to guard each other's
 * fields in both directions — a static value cycle whose only symptom would be a `Cannot access … before
 * initialization` in a module order nobody chose. A guard lives with the shape it checks, and this is
 * the shape: a sign's `verified` field, taken by whichever call ran the contract's own command.
 *
 * Nothing here executes anything, and nothing here decides a sign: `isVerification` reads a file a
 * person can edit, so it refuses a record this build could not have written rather than repairing it.
 */

/**
 * One run of a contract's acceptance command, as the sign records it.
 *
 * The board executes nothing: the sign's own call runs the command and hands this over, so the
 * record is evidence of a run rather than an instruction to make one. `sha` is the commit the
 * tree was on, `branch` the ref, and `root` with `checkout` the tree they were read from: absent
 * outside a repository, and evidence for a reader, never a gate, because a board outside git has
 * no commit to name — and because a green run in the wrong tree is still a green run.
 */
export interface Verification {
	/** The command as the contract wrote it, so a changed line cannot ride an old result. */
	cmd: string;
	/** What the command exited with. Only zero is a check that passed. */
	exit: number;
	/** When the run finished, on the board's clock. */
	at: number;
	/** The commit the tree was on, when it was a repository. */
	sha?: string;
	/**
	 * That commit's tree, as `rev-parse HEAD^{tree}` names it — the one fact uncommitted work cannot move.
	 *
	 * A commit id already names a tree, so the pair is what lets a landing prove that the commit it
	 * carries is the tree the gate ran on, without asking whether anything was wrong beside it (card
	 * #1320). A present asks git whether the commit really names this tree before it records the pair
	 * (#1623): reading the two facts in one `rev-parse`, and refusing a pair that disagrees — a commit
	 * and a tree that contradict each other name no commit at all, and this shape check cannot compute
	 * that any more than it can trust a hand-edited file. Absent on signs written before the board
	 * recorded one, and a record without it refuses nothing.
	 */
	tree?: string;
	/**
	 * The tree the command ran in, absolute: the checkout, or the worktree the reviewer entered.
	 *
	 * A sha alone cannot say which tree it proves — a branch and `main` share a repository — so a
	 * reader deciding whether the evidence covers the work needs the tree beside it. Absent on
	 * signs written before the board recorded one.
	 */
	root?: string;
	/**
	 * The branch that tree had checked out, when it had one.
	 *
	 * `main` in the checkout and the worktree's own branch in a worktree, which is the reproduction a
	 * reader reaches for first. A detached HEAD is a sha with no branch, and a tree git cannot name
	 * is neither.
	 */
	branch?: string;
	/**
	 * The merge subject this review signed: `merge(<scope>): <title> (#<id>)`.
	 *
	 * A landing is permanent and a merge subject cannot be repaired, so the words are part of the
	 * evidence the pen reads rather than a derivation the landing makes alone. The landing re-derives
	 * them from the card's current title and paths and refuses a mismatch — the review is the moment a
	 * reader can still see the one artifact nobody can edit afterwards. Absent on signs written before
	 * this was recorded, which refuse a landing with a re-present rather than guessing.
	 */
	subject?: string;
	/**
	 * `true` when that tree was the repository's checkout rather than one of its worktrees.
	 *
	 * The one fact a path does not say at a glance. A record states a checkout or says nothing, because
	 * {@link isVerification} takes no `false`.
	 */
	checkout?: true;
	/**
	 * The size gates the retired pre-run answered, on the signs that recorded one (#481).
	 *
	 * Nothing writes this now: the pre-run became a `gate` diagnosis. Kept because old records carry it
	 * and the round still prints it (`extensions/team/roster/round-text.ts`), which a review card must not move.
	 */
	sizeGates?: SizeGatesOutcome;
	/**
	 * The repository's gate, run only to explain a red check: its command and the exit it gave.
	 *
	 * Absent when the check passed, when no gate is declared, and on every older sign.
	 */
	gate?: { cmd: string; exit: number };
	/**
	 * The card whose recorded run this ask reused instead of repeating.
	 *
	 * A run is evidence about a tree and a command, so the second ask about one pair cites the first;
	 * absent when the ask made its own run, which is every first ask and every moved tree.
	 */
	reused?: { card: string };
	/**
	 * The base branch's tip, when it holds a commit this tree does not — the landing's own warning.
	 *
	 * A sign names a tree, and the landing merges it into a base that may have moved since; a reader
	 * who cannot tell learns it as a delta proof at the merge, or as a second sign. `base` is the ref
	 * git named for the repository's default branch (`origin/main` where a remote calls it that, which
	 * is also the ref the landing proof names) and `sha` its tip, so a record says which branch moved
	 * rather than assuming one. Absent when the base was already in the tree, and on every sign
	 * written before this was recorded.
	 */
	behind?: { base: string; sha: string };
	/**
	 * Whether {@link behind}'s base merges into the tree the run was taken in, when the sign got that far.
	 *
	 * The one fact that makes a sync after the sign pointless: the landing merges the same two trees with
	 * `--no-ff`, so `true` is the reconciliation a holder would otherwise fetch to prove, `false` a
	 * conflict that owes the sync *before* the sign, and absent a git that could not answer — which is no
	 * fact, and leaves the sentence as it was (card #1073).
	 */
	clean?: boolean;
	/**
	 * The paths `git status --porcelain` named, when the tree had work in it that no commit holds.
	 *
	 * The one fact a sha cannot carry: `38eaf6c7e` and `38eaf6c7e` plus an uncommitted row are the same
	 * commit and were not the same test, which is how #1280's gate went green and landed red (card
	 * #1320). Absent means the tree was clean **or** that git would not say — the two are one fact here,
	 * because a read that failed refuses nothing — and it is never an empty list, because the clean tree is
	 * the absence. `clean` above is the trial merge's answer and says nothing about this.
	 */
	dirty?: string[];
}

/** One answer for the repository's own gate: it ran and passed, or it was skipped and why. */
export type SizeGatesOutcome = { ran: true } | { skipped: string };

/**
 * Whether `value` is a recorded run: a command, a whole exit code, a whole moment, and a tree that
 * is a string when it is there.
 *
 * The exit code is kept as it ran rather than required to be zero — a file may hold the run that
 * failed, and the gate is what refuses it — so this checks the shape and not the verdict. `checkout`
 * is the one shape with a value of its own: `true` is the fact and `false` is a spelling of the
 * absence, so a record says which tree it was or says nothing. `sizeGates` is absent on signs written
 * before the gate recorded one, and one of its two shapes when it is there.
 */
export function isVerification(value: unknown): value is Verification {
	if (typeof value !== "object" || value === null) return false;
	const run = value as Record<string, unknown>;
	if (typeof run.cmd !== "string" || run.cmd.trim() === "") return false;
	if (typeof run.exit !== "number" || !Number.isInteger(run.exit)) return false;
	if (typeof run.at !== "number" || !Number.isInteger(run.at)) return false;
	if (!optionalText(run.root)) return false;
	if (!optionalText(run.branch)) return false;
	if (!optionalText(run.subject)) return false;
	if (run.checkout !== undefined && run.checkout !== true) return false;
	if (run.sizeGates !== undefined && !isSizeGatesOutcome(run.sizeGates)) return false;
	if (!optionalText(run.tree)) return false;
	if (run.dirty !== undefined && !isDirtyPaths(run.dirty)) return false;
	if (run.behind !== undefined && !isBehind(run.behind)) return false;
	if (run.gate !== undefined && !isGateOutcome(run.gate)) return false;
	if (run.reused !== undefined && !isCitation(run.reused)) return false;
	// A clean answer is about the two trees `behind` names: without it the boolean has no subject, so a
	// record carrying one is this build's own mistake and not an older sign. Absent when git could not
	// answer, which is why the field itself is optional.
	if (run.clean !== undefined) {
		if (typeof run.clean !== "boolean") return false;
		if (run.behind === undefined) return false;
	}
	return optionalText(run.sha);
}

/**
 * A string a record carries, or nothing: absent is fine, empty and non-text are not.
 *
 * Exported because the contract's own records are read the same way — a landing's subject and a
 * handoff's note are optional text too — and this module is below the ones that read them.
 */
export function optionalText(value: unknown): boolean {
	return value === undefined || (typeof value === "string" && value !== "");
}

/** The base a sign was behind: a ref git named and its tip, both non-empty — or a record this build wrote wrong. */
function isBehind(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const behind = value as Record<string, unknown>;
	return typeof behind.base === "string" && behind.base !== "" && typeof behind.sha === "string" && behind.sha !== "";
}

/** The diagnosis a red check earned: a command and a whole exit code, or a record this build wrote wrong. */
function isGateOutcome(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const gate = value as Record<string, unknown>;
	return typeof gate.cmd === "string" && gate.cmd.trim() !== "" && Number.isInteger(gate.exit);
}

/** The card a reuse cites: an id, non-empty, and nothing else. */
function isCitation(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const citation = value as Record<string, unknown>;
	return typeof citation.card === "string" && citation.card.trim() !== "";
}

/** The uncommitted paths a sign recorded: at least one, each a non-empty line — never an empty list. */
function isDirtyPaths(value: unknown): boolean {
	if (!Array.isArray(value) || value.length === 0) return false;
	return value.every((path) => typeof path === "string" && path.trim() !== "");
}

/**
 * The gate's one record: `ran` is the fact and nothing else, `skipped` the reason as a whole line.
 *
 * Both at once is not a state a call can produce, so a hand-edited file saying both is refused with
 * the rest of the record rather than read as whichever the reader happens to check first.
 */
function isSizeGatesOutcome(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const gates = value as Record<string, unknown>;
	if (gates.ran !== undefined) return gates.ran === true && gates.skipped === undefined;
	return typeof gates.skipped === "string" && gates.skipped !== "";
}
