/**
 * A landing end to end, in a real repository: the merge, the written bullet, and the proof.
 *
 * The scripted suites pin the order of the commands; this one pins the thing an order cannot say —
 * that `merge --no-commit`, a written file, `add` and `commit` leave exactly one merge whose
 * `CHANGELOG.md` is the base's with this card's bullet in it, and that the same verb refuses a branch
 * that wrote its own before it merges anything. Real git, so both answers are git's rather than a
 * fake's, which is what the ordering refusal in `land.ts` is worth only if this holds.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "../../lib/board/card.ts";
import { landingGate, landingVerdict } from "../../lib/workflow/landing.ts";
import { landCard } from "../../lib/workflow/land.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { boardCard } from "../../test/helpers/fixtures/board.ts";
import { execP, makeRepoWithRemote, makeTempTracker, runGit } from "../../test/helpers/git.ts";
import { landedChain } from "../../lib/workflow/proof.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** The changelog every card starts from: one window, one section, and no `Changed` for the bullet. */
const CHANGELOG = ["# Clog", "", "## [Unreleased]", "", "### Added", "", "- shipped", ""].join("\n");

/** A changelog with no `[Unreleased]` window: the file a bullet may not be written into (#1084). */
const RELEASED = ["# Clog", "", "## [0.31.0] - 2026-01-01", "", "### Added", "", "- shipped", ""].join("\n");

/** The card every case lands: no type, so its bullet belongs under `Changed`, which the file lacks. */
const CARD: Card = boardCard("7", { title: "board: a card lands with its bullet", paths: ["lib/workflow/land.ts"] });

/** The line the landing is expected to write, spelled here rather than taken from `landBullet`. */
const BULLET = "- `board`: a card lands with its bullet (#7)";

/** `git` in `cwd`, for the setup a case needs before the verb runs. */
async function git(args: string[], cwd: string): Promise<string> {
	const result = await execP("git", args, { cwd });
	if (result.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
	return result.stdout;
}

/**
 * A repository on `main`, level with its remote, and a branch the review could have named.
 *
 * The branch carries `branchChangelog`'s body, which is how a case gives it a changelog of its own: the
 * point of the card is that a landing, not a branch, is what writes that file. `baseChangelog` is the
 * file `main` is cut with, for the case where the base itself has no window to write into.
 */
async function readyRepo(
	branchChangelog?: string,
	baseChangelog = CHANGELOG,
): Promise<{ repo: string; sha: string; branch: string }> {
	const { repo } = await makeRepoWithRemote("pi-land-changelog-");
	writeFileSync(join(repo, "CHANGELOG.md"), baseChangelog);
	await git(["add", "CHANGELOG.md"], repo);
	await git(["commit", "-qm", "the changelog every card edits"], repo);
	await git(["push", "-q", "origin", "main"], repo);
	await git(["checkout", "-q", "-b", "worktree-seven"], repo);
	writeFileSync(join(repo, "own.ts"), "export const own = 1;\n");
	await git(["add", "own.ts"], repo);
	if (branchChangelog !== undefined) {
		writeFileSync(join(repo, "CHANGELOG.md"), branchChangelog);
		await git(["add", "CHANGELOG.md"], repo);
	}
	await git(["commit", "-qm", "the card's own work"], repo);
	const sha = (await git(["rev-parse", "HEAD"], repo)).trim();
	await git(["checkout", "-q", "main"], repo);
	return { repo, sha, branch: "worktree-seven" };
}

/** Land {@link CARD} in `repo`, as the seat does: the review's own evidence, and the production seam. */
function land(repo: string, sha: string, branch: string) {
	return landCard({ card: CARD, cwd: repo, reviewed: { sha, branch }, run: runGit });
}

/** The bullet a moved module leaves dangling: the shape #1125 had to land by hand. */
const MOVED_LINK = "- shipped [the schema](./lib/tool-schema.ts)";

/** The changelog a move starts from: one bullet that links a module the branch will move. */
const MOVED_CHANGELOG = ["# Clog", "", "## [Unreleased]", "", "### Added", "", MOVED_LINK, ""].join("\n");

/**
 * A repository whose branch moved `lib/tool-schema.ts` to `lib/host/tool-schema.ts`.
 *
 * `bullet` is the line the branch's changelog carries in place of {@link MOVED_LINK} — the move's own
 * repair for the case that lands, a restyle or a dead end for the two that do not. `keepOld` leaves the
 * old path in the tree, which is what a rewrite of a live link looks like.
 */
async function movedRepo(bullet: string, keepOld = false): Promise<{ repo: string; sha: string; branch: string }> {
	const { repo } = await makeRepoWithRemote("pi-land-moved-");
	mkdirSync(join(repo, "lib"), { recursive: true });
	writeFileSync(join(repo, "lib/tool-schema.ts"), "export const schema = 1;\n");
	writeFileSync(join(repo, "CHANGELOG.md"), MOVED_CHANGELOG);
	await git(["add", "CHANGELOG.md", "lib/tool-schema.ts"], repo);
	await git(["commit", "-qm", "a changelog and the module it links"], repo);
	await git(["push", "-q", "origin", "main"], repo);
	await git(["checkout", "-q", "-b", "worktree-seven"], repo);
	mkdirSync(join(repo, "lib/host"), { recursive: true });
	writeFileSync(join(repo, "lib/host/tool-schema.ts"), "export const schema = 1;\n");
	writeFileSync(join(repo, "own.ts"), "export const own = 1;\n");
	writeFileSync(join(repo, "CHANGELOG.md"), MOVED_CHANGELOG.replace(MOVED_LINK, bullet));
	if (!keepOld) await git(["rm", "-q", "lib/tool-schema.ts"], repo);
	await git(["add", "own.ts", "CHANGELOG.md", "lib/host/tool-schema.ts"], repo);
	await git(["commit", "-qm", "the card's own work"], repo);
	const sha = (await git(["rev-parse", "HEAD"], repo)).trim();
	await git(["checkout", "-q", "main"], repo);
	return { repo, sha, branch: "worktree-seven" };
}

describe("a landing in a real repository", () => {
	test("one merge whose changelog is the base's with this card's bullet, pushed as a named ref", async () => {
		const { repo, sha, branch } = await readyRepo();
		const answer = await land(repo, sha, branch);
		if ("error" in answer) throw new Error(answer.error);

		// The merge carries the signed tree, and the bullet is the whole of what this verb added.
		expect((await git(["merge-base", "--is-ancestor", sha, answer.merge], repo)).trim()).toBe("");
		// Four lines, because the section is created as well as filled: the heading, its space, the
		// bullet, and the blank line a window keeps above nothing.
		expect(answer.rows).toEqual([
			{ path: "CHANGELOG.md", added: 4, deleted: 0 },
			{ path: "own.ts", added: 1, deleted: 0 },
		]);
		const landed = await git(["show", `${answer.merge}:CHANGELOG.md`], repo);
		expect(landed).toBe(`${CHANGELOG.slice(0, -1)}\n\n### Changed\n\n${BULLET}\n`);
		// The subject names the card, and the branch is pushed under its own name rather than to HEAD.
		expect(answer.subject).toBe("merge(board): a card lands with its bullet (#7)");
		expect(answer.pushed).toBe("origin main");
		expect((await git(["rev-parse", "origin/main"], repo)).trim()).toBe(answer.merge);
	});

	test("a second landing of the same card writes no second bullet, and says so", async () => {
		// #1150's shape: the card landed, then the branch moved and the card landed again. The base
		// already carries the line, so the second landing is a no-op for the changelog and says it.
		const { repo, sha, branch } = await readyRepo();
		const first = await land(repo, sha, branch);
		if ("error" in first) throw new Error(first.error);
		await git(["checkout", "-q", branch], repo);
		writeFileSync(join(repo, "more.ts"), "export const more = 1;\n");
		await git(["add", "more.ts"], repo);
		await git(["commit", "-qm", "a follow-up after the first landing"], repo);
		const moved = (await git(["rev-parse", "HEAD"], repo)).trim();
		await git(["checkout", "-q", "main"], repo);

		const second = await land(repo, moved, branch);
		if ("error" in second) throw new Error(second.error);
		expect(second.stated).toBe(true);
		const landedText = await git(["show", `${second.merge}:CHANGELOG.md`], repo);
		expect(landedText.split("\n").filter((line) => line === BULLET)).toHaveLength(1);
		// The line the first landing wrote is the whole changelog change; the second added none.
		expect(landedText).toBe(await git(["show", `${first.merge}:CHANGELOG.md`], repo));
	});

	test("refuses a branch that wrote its own bullet, before it merges anything", async () => {
		// The contention the card removes, caught at its cheapest point: the checkout still holds the
		// branch's commit and nothing else, so the author can drop the line and land again.
		const { repo, sha, branch } = await readyRepo(`${CHANGELOG}- a bullet the branch typed itself\n`);
		const before = (await git(["rev-parse", "HEAD"], repo)).trim();
		const answer = await land(repo, sha, branch);
		if (!("error" in answer)) throw new Error("expected the landing to be refused");
		expect(answer.error).toContain("the branch edits CHANGELOG.md");
		expect(answer.error).toContain(BULLET);
		// Nothing was merged, written or pushed: the checkout is where it was.
		expect((await git(["rev-parse", "HEAD"], repo)).trim()).toBe(before);
		expect((await git(["status", "--porcelain"], repo)).trim()).toBe("");
		expect((await git(["rev-parse", "origin/main"], repo)).trim()).toBe(before);
		// And the branch's own copy is untouched: nothing was written to it, and nothing landed from it.
		expect(await git(["show", `${sha}:CHANGELOG.md`], repo)).toContain("a bullet the branch typed itself");
	});

	test("refuses a base whose changelog has no Unreleased window, before it merges anything", async () => {
		// #1084's shape: a windowless file is what a lost bullet leaves behind, so the verb refuses it
		// by name rather than appending into a release or into nothing.
		const { repo, sha, branch } = await readyRepo(undefined, RELEASED);
		const before = (await git(["rev-parse", "HEAD"], repo)).trim();
		const answer = await land(repo, sha, branch);
		if (!("error" in answer)) throw new Error("expected the landing to be refused");
		expect(answer.error).toContain("has no `## [Unreleased]` window");
		// Nothing was merged, written or pushed, and the base's own copy is untouched.
		expect((await git(["rev-parse", "HEAD"], repo)).trim()).toBe(before);
		expect((await git(["rev-parse", "origin/main"], repo)).trim()).toBe(before);
		expect((await git(["status", "--porcelain"], repo)).trim()).toBe("");
		expect(await git(["show", `${before}:CHANGELOG.md`], repo)).toBe(RELEASED);
	});

	test("lands a branch that moved a module, and carries the repaired link into the merge", async () => {
		// #1125's shape: the branch rewrote a historical bullet because the module it named moved, and
		// `doc-links` requires the rewrite. The landing tolerates it because the old path left the tree
		// and the new one is in it, and the merge carries the repair — not the dead link — because the
		// merge takes main's copy of the file.
		const { repo, sha, branch } = await movedRepo("- shipped [the schema](./lib/host/tool-schema.ts)");
		const answer = await land(repo, sha, branch);
		if ("error" in answer) throw new Error(answer.error);
		const landed = await git(["show", `${answer.merge}:CHANGELOG.md`], repo);
		expect(landed).toContain("[the schema](./lib/host/tool-schema.ts)");
		expect(landed).not.toContain("[the schema](./lib/tool-schema.ts)");
		expect(landed).toContain(BULLET);
	});

	test("refuses a branch that rewrote a link whose old target is still in the tree", async () => {
		// A restyle the branch made for its own reasons, not a move: the file it stopped naming is still
		// there, so nothing forced the edit and the bullet rule still governs the file.
		const { repo, sha, branch } = await movedRepo("- shipped [the schema](./own.ts)", true);
		const before = (await git(["rev-parse", "HEAD"], repo)).trim();
		const answer = await land(repo, sha, branch);
		if (!("error" in answer)) throw new Error("expected the landing to be refused");
		expect(answer.error).toContain("is still in this tree");
		expect(answer.error).toContain("lib/tool-schema.ts");
		// Nothing was merged, written or pushed.
		expect((await git(["rev-parse", "HEAD"], repo)).trim()).toBe(before);
		expect((await git(["rev-parse", "origin/main"], repo)).trim()).toBe(before);
		expect((await git(["status", "--porcelain"], repo)).trim()).toBe("");
	});

	test("refuses a rewrite whose new target is in no file the branch has", async () => {
		// The old path is gone and the new one is invented: a move the tree does not confirm is a dead
		// end, and a landing would write a link nobody can follow.
		const { repo, sha, branch } = await movedRepo("- shipped [the schema](./lib/host/nothing.ts)");
		const before = (await git(["rev-parse", "HEAD"], repo)).trim();
		const answer = await land(repo, sha, branch);
		if (!("error" in answer)) throw new Error("expected the landing to be refused");
		expect(answer.error).toContain("this tree carries no");
		expect(answer.error).toContain("lib/host/nothing.ts");
		expect((await git(["rev-parse", "HEAD"], repo)).trim()).toBe(before);
	});

	test("closes in the same turn, naming a merge its own bullet did not move (#1070)", async () => {
		const { repo, sha, branch } = await readyRepo();
		const answer = await land(repo, sha, branch);
		if ("error" in answer) throw new Error(answer.error);
		// The card as it stood when the landing ran: a spot-check of the branch tip, in the branch's tree.
		const signed: Card = {
			...CARD,
			lane: "execute",
			log: [{ lane: "execute", at: 0, by: "a-peer" }],
			review: {
				by: "gavin",
				at: 0,
				verified: { cmd: "bun run check", exit: 0, at: 0, root: repo, branch, sha },
			},
		};
		// A host whose git calls are real, so the close reads the repository the landing wrote.
		const host = createFakePi({ exec: (command, args, options) => execP(command, args, options) }).pi;
		const proof = await landedChain({ read: async () => signed, root: () => repo }, signed.id, host);
		// The one line a landing writes is not the review's change, so the merge still carries it whole.
		expect(proof?.moved).toBeUndefined();
		expect(landingGate(signed.id, sha, proof)).toBeUndefined();
		expect(proof === undefined ? undefined : landingVerdict(proof, sha, signed.id)).toEqual({
			landing: { sha: answer.merge },
		});
	});
});
