/**
 * The landing verb: a reviewed card's merge and push, in a private arena.
 *
 * `review` runs the card's own check in the tree the work was made in; this puts that tree on
 * trunk. It no longer reads the session's checkout at all: `fetch`, a detached worktree cut from
 * the fetched `origin/main`, the merge there, the proof, and a push that publishes it. The push is
 * the only shared mutation and it runs after the proof, so every failure before it leaves the
 * world exactly as it found it — there is no `reset --keep`, and no peer edit can be eaten by an
 * undo because the arena is private and disposable.
 *
 * The order is the safety argument: fetch, the arena at the fetched tip, the signed commit's ancestry,
 * the trunk's tip inside the sign, the merge, the proof, the seat fence, the card's record, the push —
 * the merge's tree is the signed tree's because a trunk past the sign is refused before anything merges.
 * The record is the last thing before the push because the push is the first mutation anybody shares:
 * everything that can refuse before it writes nothing at all, and a process that dies after it leaves
 * a merge the card can resolve.
 *
 * It writes no file and no changelog: the changelog a release ships is derived at release time
 * from the cards this verb landed, not written here.
 *
 * The caller supplies the seam — {@link RunGit} — and this module keeps no state, so a suite
 * drives every refusal without a repository and a second landing cannot see the first's memory.
 */

import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { gitCommonDir } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { short } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { askGit, gitTranscript } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { type Call, firstLine } from "./git-call.ts";
import { baseMovedPast } from "./landing.ts";
import type { DeclaredSuite } from "./suite-declarations.ts";
import type { LandingVerb } from "./verb.ts";

/** The branch a landing publishes. Fixed: the record's landing is resolved against it too. */
export const LAND_BRANCH = "main";

/** The remote a landing reads and publishes to. Fixed for the same reason the branch is. */
export const LAND_REMOTE = "origin";

/** The hotspot whose deletion a card may owe: the line a removed suite leaves behind. */
export const SUITE_HOTSPOT = "test/suite-manifest.ts";

/** How long one git command may take before the seam gives up on it. */
export const LAND_TIMEOUT_MS = 120_000;

/** What a landing needs: the card, the tree that locates the repository, and the git seam. */
export interface LandOptions {
	/** The card being landed: its title and paths write the subject, and nothing else is read. */
	card: Card;
	/**
	 * The session's tree. It locates the repository the arena belongs to; the merge never runs here,
	 * so a dirty trunk and a worktree are both valid.
	 */
	cwd: string;
	/**
	 * What the spot-check recorded: the commit that was read, the branch it was made on, and the tree the
	 * sign named.
	 *
	 * The first two come from the review's own evidence, so a branch that moved after the sign is caught
	 * by the ancestry check rather than merged because a caller said so. `tree` is the third, and it is
	 * what a review written over uncommitted work could not say before #1320: the landing compares it with
	 * the tree the commit carries, and a record without it — an older sign — binds nothing.
	 */
	reviewed: { sha: string; branch: string; tree?: string };
	/** The git seam: `createExecRunner` in production, a fake in a suite. */
	run: RunGit;
	/**
	 * A landing already on the published trunk, checked after the fetch and before the arena.
	 *
	 * The retry after a crash between the push and the close: the chain names the merge, the card
	 * recorded the tree, and there is nothing to merge again. `undefined` is a landing that still
	 * needs the arena; `{ error }` is a chain read that failed, which refuses rather than guessing.
	 */
	resume?: () => Promise<{ merge: string; subject: string } | { error: string } | undefined>;
	/**
	 * The verb this landing runs: the subject, the scope check and the suite declarations, loaded
	 * from disk at this call rather than held since the process imported them.
	 *
	 * Injected rather than imported because a cache-busted `import()` of this module cannot bust its
	 * own static imports: the door loads them under the digest and hands them in here. The arena and
	 * the push are this module's own halves, so the digest that loads `land.ts` loads them too.
	 */
	verb: LandingVerb;
	/**
	 * The card's own record of the tree and words this landing was handed, or the sentence
	 * refusing it.
	 *
	 * Called once every refusal above has passed, after the fence and immediately before the push,
	 * because that position is the whole of the guarantee: the push is the first shared mutation, so a
	 * process that dies after it must leave the reviewed tree on the card, and a refusal anywhere
	 * before it writes nothing at all — no record of a merge that never happened.
	 */
	record?: (subject: string) => Promise<string | undefined>;
	/**
	 * Whether this session still holds the seat, asked after the proof and before the push.
	 *
	 * A landing is long enough for a person to steal the seat; the fence is what keeps a stolen
	 * landing from publishing, and its `undefined` is the only answer that lets the push run.
	 */
	fence?: () => Promise<string | undefined>;
	/**
	 * This attempt's own name under the arena root, and the whole of what keeps two landings apart.
	 *
	 * The seat is meant to serialize landings, but a landing is long enough to steal and the fence is
	 * the code's own admission of it: a second attempt must be able to open its arena without deleting
	 * the first's. Generated when the caller does not name one, so no caller can land into a shared
	 * arena by forgetting the argument.
	 */
	token?: string;
}

/** One numstat row, as the proof reports it. */
export interface LandRow {
	/** The path git names, which a rename spells `old => new`. */
	path: string;
	/** Lines the merge added. */
	added: number;
	/** Lines it removed. */
	deleted: number;
}

/** What a landing produced, or the sentence stopping it. */
export type LandAnswer =
	| {
			/** The merge commit that carried the reviewed tree. */
			merge: string;
			/** The subject it was given, which the arena merged under. */
			subject: string;
			/** Its numstat, so the caller can print what moved. */
			rows: LandRow[];
			/** The ref that now carries the merge, as `origin main`. */
			published: string;
			/**
			 * What became of the branch the merge landed: the deletion it made, or the reason it stood.
			 *
			 * Always a sentence, and never an error: the merge is on `main` by the time this answers, so a
			 * ref git would not let go is a fact to say rather than a landing to undo.
			 */
			branch: string;
			/** `true` when this call closed a crash the previous attempt left, rather than merging again. */
			resumed?: true;
	  }
	| { error: string };

/**
 * Land `options.card`, or answer why not.
 *
 * Every refusal before the push leaves the branch and the remote as they were; the arena is
 * removed on every path, so a merge that failed its proof is not left behind. A landing that
 * succeeds has published the merge and then clears the branch it landed — the ref a worktree
 * leaves behind once its land is done — and the answer says which of the two happened, because a
 * branch git will not let go is a sentence and not a failed landing.
 */
export async function landCard(options: LandOptions): Promise<LandAnswer> {
	const { card, cwd, reviewed, run, verb } = options;
	const remote = LAND_REMOTE;
	const branch = LAND_BRANCH;
	// The card's own record, before any command: a scope that names a module is the record's defect
	// rather than the checkout's, and a card the door would write `merge(lib)` for is refused while
	// the branch is still untouched.
	const unnamed = verb.landScopeProblem(card);
	if (unnamed !== undefined) return { error: unnamed };
	const call =
		(where: string) =>
		(args: string[]): Promise<Call> =>
			callAt(run, where, args);
	const fetched = await call(cwd)(["fetch", remote]);
	if (!fetched.ok) {
		return { error: `could not fetch ${remote} (${firstLine(fetched.out)}) — \`/lead take\` and land by hand.` };
	}
	// The retry after a crash between the push and the close: the card recorded the reviewed tree, and
	// the fetched trunk already carries the merge the chain declares. The arena would merge nothing.
	const resumed = options.resume === undefined ? undefined : await options.resume();
	if (resumed !== undefined) {
		if ("error" in resumed) return { error: resumed.error };
		return {
			merge: resumed.merge,
			subject: resumed.subject,
			rows: [],
			published: `${remote} ${branch}`,
			branch: await dropBranch({ run, cwd, branch: reviewed.branch }),
			resumed: true,
		};
	}
	const opened = await openArena({
		cwd,
		run,
		remote,
		branch,
		token: options.token ?? randomUUID(),
		timeoutMs: LAND_TIMEOUT_MS,
	});
	if ("error" in opened) return { error: opened.error };
	const arena = opened.arena;
	const at = call(arena.path);
	try {
		const branchTip = await at(["rev-parse", reviewed.branch]);
		if (!branchTip.ok) {
			return {
				error: `could not read \`${reviewed.branch}\` (${firstLine(branchTip.out)}): the branch a spot-check ran on must still exist.`,
			};
		}
		// The signed tree *is* the branch: ancestry is not enough, or a commit added after the sign
		// would land under it — the same defect as a stale spot-check, one layer out. The refusal names
		// what a holder can act on rather than merging a tree nobody read, and it names the whole door:
		// the run is made again at the tip, and `resign` is the one call that makes room for it (#1258).
		if (branchTip.out !== reviewed.sha) {
			return {
				error: `\`${reviewed.branch}\` is at ${short(branchTip.out)}, not ${short(reviewed.sha)}: the branch moved past the sign, so the run no longer covers the tree this would land. \`card resign ${card.id}\` drops the spot-check and keeps the contract and its approval; \`card present ${card.id}\` then runs the contract's command at the new tip, and \`/board sign ${card.id}\` signs that run.`,
			};
		}
		// The sign covers only the branch: a trunk past it makes a merge nobody read — the tree #1655 shipped.
		const parted = await at(["merge-base", arena.base, reviewed.sha]);
		if (firstLine(parted.out) !== arena.base) {
			return { error: baseMovedPast(`${remote}/${branch}`, reviewed.branch, reviewed.sha, card.id) };
		}
		const recordedTree = reviewed.tree;
		// The sign's tree is the tree this commit carries: a record written against another tree is evidence
		// about work that is not landing, so it is refused rather than merged under (#1320). The read is the
		// arena's, the one tree that holds the commit being landed, and the comparison is against the commit
		// and not the merge — a landing onto a base that moved reconciles two trees by design, so the
		// merge's own tree is a different fact and refusing on it would refuse every landing after a peer's.
		const carriedTree = recordedTree === undefined ? undefined : await at(["rev-parse", `${reviewed.sha}^{tree}`]);
		// A record with no tree binds nothing, and a read git will not answer refuses nothing either: the rule
		// every fact in `verify.ts` follows, kept here so a broken git cannot refuse a landing by accident.
		if (recordedTree !== undefined && carriedTree?.ok === true && carriedTree.out !== recordedTree) {
			return {
				error: `the sign names tree ${short(recordedTree)}, and the commit it lands carries ${short(carriedTree.out)}: the evidence was taken on a tree this commit does not have — re-present at the tip that has the fix.`,
			};
		}
		const subject = verb.landSubject(card);
		const merged = await at(["merge", "--no-ff", "-m", subject, reviewed.sha]);
		if (!merged.ok) {
			// A conflict leaves a half-merge behind: abort it, so the arena is the one it was. The arena is
			// removed below either way.
			await at(["merge", "--abort"]);
			return { error: "the merge conflicts; the branch is untouched — `/lead take`, then resolve it by hand." };
		}
		const mergeSha = await at(["rev-parse", "HEAD"]);
		if (!mergeSha.ok) {
			return {
				error: `could not read the merge's sha (${firstLine(mergeSha.out)}): the merge was discarded; nothing shared changed.`,
			};
		}
		const merge = mergeSha.out;
		// A `--no-ff` merge of a tree the base already carries makes no commit: the answer is the base, and
		// closing on it would record a landing that shipped nothing (#1290). The arena is discarded below.
		if (merge === arena.base) {
			return {
				error:
					"the merge carries nothing: the reviewed tree is already on the branch — close the card instead of landing it.",
			};
		}
		// The signed tree is what the merge carries, so the landing's whole proof is that and the numstat
		// that follows: a hook, a filter, or a stray write that changed anything else is caught there.
		const carries = await at(["merge-base", "--is-ancestor", reviewed.sha, merge]);
		if (!carries.ok) {
			return {
				error: `the merge does not carry the signed tree ${short(reviewed.sha)}: the merge was discarded; nothing shared changed.`,
			};
		}
		const numstat = await at(["diff", "--numstat", arena.base, merge]);
		if (!numstat.ok) {
			return {
				error: `could not read the landing's numstat (${firstLine(numstat.out)}): the merge was discarded; nothing shared changed.`,
			};
		}
		const rows = parseNumstat(numstat.out);
		// The manifest's deletion is the one a suite's removal requires, so it is judged by the suite it
		// names: gone from the merge is a removal, still there is a rewritten record.
		if (rows.some((row) => row.deleted > 0 && row.path === SUITE_HOTSPOT)) {
			const suites = await removedSuitesAbove(at, arena.base, merge, verb);
			if (suites.kind === "failed") {
				return { error: `${suites.message}: the merge was discarded; nothing shared changed.` };
			}
			if (suites.alive.length > 0) {
				const named = suites.alive.map((suite) => `"${suite.stem}" (${suite.path})`).join(", ");
				return {
					error: `the landing removes the suite line ${named}, which the merge still carries — a suite's removal is the deletion the layout gate requires, while a line whose suite survives is a rewritten record: the merge was discarded; nothing shared changed.`,
				};
			}
		}
		// The last moment a steal can be stopped: after the proof, before the push. A changed seat is a
		// landing that must not publish, and the arena below is removed either way.
		const fenced = options.fence === undefined ? undefined : await options.fence();
		if (fenced !== undefined) return { error: fenced };
		// The card's record of the tree and words it was handed, at the last moment a refusal still leaves
		// the card exactly as it was and the first moment a process that dies leaves a merge to resolve:
		// the push is the only shared mutation, and it is the next command.
		const recorded = options.record === undefined ? undefined : await options.record(subject);
		if (recorded !== undefined) return { error: recorded };
		const published = await publish({ arena, run, remote, branch, timeoutMs: LAND_TIMEOUT_MS });
		if ("error" in published) return { error: published.error };
		// After the push, before the close: the branch has served its purpose, and a landing that dies
		// between the two leaves a merge the card can resolve rather than a ref nobody remembers.
		const cleared = await dropBranch({ run, cwd, branch: reviewed.branch });
		return { merge, subject, rows, published: published.published, branch: cleared };
	} finally {
		await closeArena({ arena, run, timeoutMs: LAND_TIMEOUT_MS }).catch(() => undefined);
	}
}

/** One command run in `where`, folded to the landing's answer by the shared seam. */
async function callAt(run: RunGit, where: string, args: string[]): Promise<Call> {
	const answer = await askGit(run, args, { cwd: where, timeoutMs: LAND_TIMEOUT_MS });
	return { ok: answer.ok, out: gitTranscript(answer) };
}

/**
 * The arena's home under the main checkout. Named by `.pi/.gitignore`, so one attempt's directory
 * needs no ignore line of its own.
 */
const ARENA_ROOT = ".pi/landing";

/** The file an attempt writes its own name into, so a close can prove whose tree it is removing. */
const ARENA_TOKEN = ".pi-landing-token";

/**
 * How long an arena may lie about before the next attempt sweeps it.
 *
 * An hour against a landing that lives seconds: the sweep is what recovers a directory a killed
 * process left, and it must never be the reason a live attempt loses its tree.
 */
const ARENA_STALE_MS = 60 * 60 * 1_000;

/** The private checkout a landing merges in, and the attempt that owns it. */
interface Arena {
	path: string;
	repo: string;
	base: string;
	token: string;
}

type ArenaAnswer = { arena: Arena } | { error: string };

interface ArenaOpen {
	cwd: string;
	run: RunGit;
	remote: string;
	branch: string;
	/** The attempt's own name under the root: two landings cannot address one directory. */
	token: string;
	timeoutMs: number;
}

interface ArenaClose {
	arena: Arena;
	run: RunGit;
	timeoutMs: number;
}

interface PublishOptions {
	arena: { path: string; base: string };
	run: RunGit;
	remote: string;
	branch: string;
	timeoutMs: number;
}

type PublishAnswer = { published: string } | { error: string };

/**
 * Open this attempt's arena under `<main checkout>/.pi/landing`, cut from `<remote>/<branch>`.
 *
 * The directory is named by the attempt's token, so two landings in one repository never address the
 * same tree: a stolen seat makes the second attempt open its own arena instead of deleting the
 * first's, and each `finally` removes only what it made. Only a directory this root left behind by a
 * process that died is swept, and only once it is an hour old. `git worktree add` refuses an existing
 * path, so this attempt's own leftover — a retry of the same token — is cleared first: `worktree
 * prune` forgets a registration whose directory is gone, `worktree remove --force` detaches one that
 * is still registered, and `rmSync` clears a plain directory.
 */
async function openArena(options: ArenaOpen): Promise<ArenaAnswer> {
	const { cwd, run, remote, branch, token } = options;
	const common = await gitCommonDir(run, cwd).catch(() => undefined);
	if (common === undefined) {
		return { error: "could not find the repository's git directory: a landing needs a checkout." };
	}
	const repo = dirname(common);
	// Git printed this path, and git prints `/` on every platform: a `join` here would re-spell the
	// arena with the platform's separator and hand `worktree add` a path spelled differently from the
	// one the rest of the tree (and the card's own output) names.
	const root = posixPath(join(repo, ARENA_ROOT));
	const path = posixPath(join(root, token));
	await callAt(run, repo, ["worktree", "prune"]);
	await sweepArenas({ root, repo, run, token });
	await callAt(run, repo, ["worktree", "remove", "--force", path]);
	if (existsSync(path)) rmSync(path, { recursive: true, force: true });
	const added = await callAt(run, repo, ["worktree", "add", "--detach", path, `${remote}/${branch}`]);
	if (!added.ok) {
		return {
			error: `could not open the landing arena at ${path} (${firstLine(added.out)}) — the branch is untouched.`,
		};
	}
	writeToken(path, token);
	const head = await callAt(run, path, ["rev-parse", "HEAD"]);
	if (!head.ok) {
		await closeArena({ arena: { path, repo, base: "", token }, run, timeoutMs: LAND_TIMEOUT_MS });
		return {
			error: `could not read the landing arena's commit (${firstLine(head.out)}) — the branch is untouched.`,
		};
	}
	return { arena: { path, repo, base: head.out, token } };
}

/**
 * Sweep the arenas a process that died left, and nothing else.
 *
 * The sibling directories under the root are other attempts' trees, or this attempt's own from a run
 * that was killed — an arena lives seconds, so a directory an hour old has no owner left to remove
 * it. This is the only code that touches a path another attempt named, and it reads the clock for
 * exactly that reason: the age is the whole of the proof.
 */
async function sweepArenas(options: { root: string; repo: string; run: RunGit; token: string }): Promise<void> {
	const { root, repo, run, token } = options;
	let entries: string[];
	try {
		entries = readdirSync(root);
	} catch {
		// No root yet, which a first landing in this repository is: nothing to sweep.
		return;
	}
	const cutoff = Date.now() - ARENA_STALE_MS;
	for (const entry of entries) {
		if (entry === token) continue;
		const path = join(root, entry);
		const info = statSync(path, { throwIfNoEntry: false });
		if (info === undefined || !info.isDirectory() || info.mtimeMs >= cutoff) continue;
		await callAt(run, repo, ["worktree", "remove", "--force", path]);
		if (existsSync(path)) rmSync(path, { recursive: true, force: true });
	}
}

/**
 * Write the attempt's name into the tree it just made.
 *
 * Best effort on purpose: a tree git could not be given a token is still this attempt's own path, so
 * a write that fails costs the second half of the proof rather than the landing.
 */
function writeToken(path: string, token: string): void {
	try {
		writeFileSync(join(path, ARENA_TOKEN), token);
	} catch {
		// Nothing to say: the proof is a belt, and the braces are the token in the path.
	}
}

/** The token an arena wrote, or nothing when it has none to show. */
function readToken(path: string): string | undefined {
	try {
		return readFileSync(join(path, ARENA_TOKEN), "utf-8").trim();
	} catch {
		return undefined;
	}
}

/**
 * Remove this attempt's arena, and never another attempt's.
 *
 * The token file is the proof: a directory whose token is not ours belongs to a landing still
 * running — a seat stolen under this one, or a stale registration pointing at a rival's tree — so it
 * is left for its owner or for the age sweep. A tree with no token to show is still this attempt's
 * own path, because nothing else names it. Best effort otherwise: the merge is either nowhere (a
 * failure) or already published, so a removal that fails costs a prunable tree rather than a landing.
 */
async function closeArena(options: ArenaClose): Promise<void> {
	const { arena, run } = options;
	const token = readToken(arena.path);
	if (token !== undefined && token !== arena.token) return;
	await callAt(run, arena.repo, ["worktree", "remove", "--force", arena.path]);
	if (existsSync(arena.path)) rmSync(arena.path, { recursive: true, force: true });
	await callAt(run, arena.repo, ["worktree", "prune"]);
}

/**
 * Publish the arena's HEAD to `<remote>/<branch>`, under the lease the landing holds.
 *
 * The lease is the compare-and-swap stated rather than inferred: the base the arena was cut from is
 * the value `<remote>/<branch>` must still have, so a peer's landing that moved it rejects the push
 * and every local byte stays as it was. A non-fast-forward lease also refuses a remote that rewound
 * to an ancestor of our base, which an unqualified push would have accepted and quietly shipped over
 * commits somebody dropped. The sentence quotes git's first line, because "rejected" and
 * "Permission denied" are different repairs and a reader must be able to tell them apart.
 */
async function publish(options: PublishOptions): Promise<PublishAnswer> {
	const { arena, run, remote, branch } = options;
	const lease = `--force-with-lease=${branch}:${arena.base}`;
	const answer = await callAt(run, arena.path, ["push", lease, remote, `HEAD:${branch}`]);
	if (answer.ok) return { published: `${remote} ${branch}` };
	const said = firstLine(answer.out);
	return {
		error: `the push to ${remote} ${branch} was refused${said === "" ? "" : ` (${said})`}: nothing shared changed — the branch and the remote are as they were.`,
	};
}

/**
 * The branch the merge landed, cleared once the push has published it.
 *
 * `-d` and never `-D`: the merge just made this branch's tree reachable from the trunk, so git's own
 * merged-check is the proof that nothing is lost, and a branch it refuses is a branch with work in it
 * — or one another checkout still has open, which is the ordinary answer when the card is landed from
 * its own worktree. Either way the landing stands and the sentence says which happened, in git's own
 * words, because a ref left behind is a fact a reader can act on and a failed landing is not.
 *
 * The one branch this never asks about is the trunk itself: `main` is what a landing publishes, and a
 * `git branch -d main` would be refused by git anyway, which is a sentence nobody needs to read.
 */
async function dropBranch(options: { run: RunGit; cwd: string; branch: string }): Promise<string> {
	const { run, cwd, branch } = options;
	if (branch === LAND_BRANCH) return `left \`${LAND_BRANCH}\` alone: a landing publishes it`;
	const answer = await callAt(run, cwd, ["branch", "-d", branch]);
	if (answer.ok) return `deleted the branch \`${branch}\` it landed`;
	return `left \`${branch}\` alone (${firstLine(answer.out)})`;
}

/** The suite a removed declaration left behind: its stem, and the file the merge still has for it. */
interface RemovedSuite {
	stem: string;
	path: string;
}

/** A declaration's identity: the group it sat in, and the stem it named. */
function declarationKey(entry: DeclaredSuite): string {
	const owner = entry.owner.kind === "extension" ? `extensions/${entry.owner.key}` : entry.owner.kind;
	return `${owner}:${entry.stem}`;
}

/**
 * The declarations a landing stopped making while the merge still carries their file.
 *
 * A removal is legitimate when the suite left the tree; it is a rewrite when the merge still has it.
 * The unit is the declaration: several groups declare `runtime`, `tools`, `format` and `presence`,
 * so a stem's absence does not say which group lost it — only the file that group's shape spells may
 * refuse. A surviving file, or a manifest this cannot read, still refuses and names what it found.
 */
async function removedSuitesAbove(
	call: (args: string[]) => Promise<Call>,
	base: string,
	merge: string,
	verb: Pick<LandingVerb, "declaredSuites" | "suiteFileOf">,
): Promise<{ kind: "failed"; message: string } | { kind: "checked"; alive: RemovedSuite[] }> {
	const before = await call(["show", `${base}:${SUITE_HOTSPOT}`]);
	if (!before.ok) return { kind: "failed", message: `could not read the base manifest (${firstLine(before.out)})` };
	const after = await call(["show", `${merge}:${SUITE_HOTSPOT}`]);
	if (!after.ok) return { kind: "failed", message: `could not read the merge's manifest (${firstLine(after.out)})` };
	const from = verb.declaredSuites(before.out);
	const to = verb.declaredSuites(after.out);
	if (from === undefined || to === undefined) {
		return { kind: "failed", message: `could not read the groups ${SUITE_HOTSPOT} declares` };
	}
	const kept = new Set(to.map(declarationKey));
	const removed = from.filter((entry) => !kept.has(declarationKey(entry)));
	if (removed.length === 0) return { kind: "checked", alive: [] };
	const tree = await call(["ls-tree", "-r", "--name-only", merge]);
	if (!tree.ok) return { kind: "failed", message: `could not read the merge's files (${firstLine(tree.out)})` };
	const files = new Set(
		tree.out
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== ""),
	);
	const alive: RemovedSuite[] = [];
	for (const entry of removed) {
		const path = verb.suiteFileOf(entry.owner, entry.stem);
		if (files.has(path)) alive.push({ stem: entry.stem, path });
	}
	return { kind: "checked", alive };
}

/**
 * One numstat's rows, in git's order.
 *
 * A binary file reports `-` for both counts; it is read as zero rather than a number, because the
 * count is the thing a reader acts on and "-" is how git says it cannot give one. A rename's
 * `old => new` spelling is kept whole: the path is what a hotspot check needs, and no hotspot is
 * ever renamed by hand.
 */
export function parseNumstat(text: string): LandRow[] {
	const rows: LandRow[] = [];
	for (const line of text.split("\n")) {
		if (line.trim() === "") continue;
		const [added = "", deleted = "", ...rest] = line.split("\t");
		const path = rest.join("\t").trim();
		if (path === "") continue;
		rows.push({ path, added: numstatCount(added), deleted: numstatCount(deleted) });
	}
	return rows;
}

/** `-` is git saying it cannot count; anything else is a count. */
function numstatCount(raw: string): number {
	const value = Number.parseInt(raw, 10);
	return Number.isFinite(value) ? value : 0;
}
