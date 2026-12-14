/**
 * A landing that dies before its card write (#1161): the tree it was handed, and the close that reads it.
 *
 * `land` runs git and, before this card, wrote nothing to the board: the record's `landed` was written by
 * the holder's own `done`, resolved from `card.review.verified.sha`. So a process that died after the
 * merge — or a release that withdrew the sign afterwards — left a card whose reviewed tree no longer
 * existed to sign, and `instruction` was the only door left.
 *
 * The cases below are the moments of that repair: the door records the reviewed tree after the fence
 * and *before* the push, so every refusal before that shared mutation writes nothing while a process
 * that dies after the merge it published still leaves a card the chain can close by the merge it
 * declares — no instruction and no second sign, because after `main` carries the tree there is none
 * to take.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { fileNameFor } from "@gavin-hu/pi-bytefly/lib/record/board/path.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { BoardStore } from "./card/door.ts";
import type { LandSeat } from "./card/land-door.ts";
import { landCardDoor } from "./card/land-door.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { SEAT_VERSION, type SeatNamer, type SeatRead } from "./card/seat-text.ts";
import { bench, claimedWithContract, type Session, seal } from "../../../../test/helpers/board-signs.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";
import { execP, gitOk, makeRepo, makeTempTracker } from "../../../../test/helpers/git.ts";
import { type Answer, BRANCH, CARD, cleanLanding, fakeGit, REVIEWED } from "../../../../test/helpers/land-git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** The leased seat a landing runs under: one session's id, live at the suite's clock. */
const LEASED: SeatRead = {
	kind: "lease",
	lease: { v: SEAT_VERSION, holder: { id: "gavin" }, acquiredAt: 0, renewedAt: 0, leaseUntil: 10_000 },
};

const namer: SeatNamer = shortId;

const HOLDER = { id: "s-peer", label: shortId("s-peer") };

/** The words the fixture card's review signs, so the door's subject gate passes. */
const SUBJECT = "merge(team): land is a reviewed card's verb, not a mode exit (#856)";

/**
 * One board this file owns, with its store: no repository, because the landing's git is scripted.
 *
 * The card is written over the file the board's own `add` made: a review whose tree is a script's
 * constant cannot come from `present`, which reads a real checkout, and what is under test is what
 * the landing does with the record a presentation left.
 */
async function scriptedStore(overrides: Partial<Card>): Promise<{ session: Session; store: BoardStore }> {
	const board = bench();
	await board.peer.call({ action: "add", title: CARD.title });
	const store = await board.peer.board.runtime.store(board.peer.board.ctx.cwd);
	// The fixture card's own id and title, because the scripted landing is the one that subject makes.
	const promise = promiseEvidence({});
	const seeded: Card = {
		...CARD,
		lane: "execute",
		owner: HOLDER,
		// An approval is what keeps the lane `execute` when the file is read back: a review alone is not.
		contract: { goal: "", acceptance: "", scopeOut: "", approved: { by: "gavin", at: 10, evidence: promise } },
		review: {
			by: "gavin",
			at: 10,
			verified: {
				cmd: "true",
				exit: 0,
				at: 10,
				root: "/tree",
				branch: "worktree-one",
				sha: REVIEWED,
				subject: SUBJECT,
			},
			evidence: promise,
		},
		...overrides,
	};
	mkdirSync(join(store.dir, "cards"), { recursive: true });
	writeFileSync(join(store.dir, "cards", fileNameFor(CARD.id)), `${JSON.stringify(seeded, null, "\t")}\n`);
	return { session: board.peer, store };
}

/** The scripted `pi.exec` a landing runs against, from the shared clean-landing script. */
function host(script: Record<string, Answer | Answer[]>) {
	const git = fakeGit(script);
	return {
		git,
		pi: createFakePi({
			exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
				const result = await git.run(args, { cwd: options?.cwd ?? "/checkout" });
				return { stdout: result.stdout, stderr: result.stderr, code: result.code };
			},
		}).pi,
	};
}

/** Land card 1 through the door, with the seat faked and the store real. */
async function land(store: BoardStore, script: Record<string, Answer | Answer[]>) {
	const { pi, git } = host(script);
	const seat = async (): Promise<LandSeat> => ({ read: LEASED, now: 0, namer, renew: async () => undefined });
	const answer = await landCardDoor({
		pi,
		runtime: { store: async () => store, cross: async () => undefined },
		seat,
		ctx: { cwd: "/checkout" },
		me: { id: "gavin", label: "gavin" },
		card: CARD.id,
	});
	return { answer, git };
}

describe("the tree a landing was handed, recorded before the push", () => {
	test("is on the card when the close never lands", async () => {
		const { store } = await scriptedStore({});
		// The process died between the push and the close: the record is what survives, and the answer
		// says the close was refused so the holder knows the advance is still theirs.
		const crashed: BoardStore = {
			...store,
			mutate: async (id, op, actor, now) =>
				op.kind === "landing" && op.merge !== undefined
					? { ok: false, error: "the process died before the close" }
					: store.mutate(id, op, actor, now),
		};
		const { answer } = await land(crashed, cleanLanding());
		expect(answer.kind).toBe("landed");
		expect(answer.kind === "landed" ? answer.text : "").toContain("close refused");
		const card = await store.read(CARD.id);
		expect(card?.landing).toEqual({
			sha: REVIEWED,
			branch: "worktree-one",
			subject: SUBJECT,
			at: expect.any(Number),
		});
		expect(card?.landed).toBeUndefined();
	});

	test("is not written by a merge that conflicts, so a refusal leaves the card as it was", async () => {
		const { store } = await scriptedStore({});
		const { answer } = await land(store, cleanLanding({ merge: { code: 1, stdout: "CONFLICT" } }));
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("the branch is untouched") });
		// The record is a claim about a landing, so it is written at the first moment it cannot be taken
		// back: the merge is behind it and the push — the one mutation anybody shares — is ahead. A merge
		// that never happened leaves no claim, which is what an unsigned card's `review` need relies on.
		expect((await store.read(CARD.id))?.landing).toBeUndefined();
	});

	test("is not written by a refusal that comes before it", async () => {
		const { store } = await scriptedStore({});
		const { answer, git } = await land(store, cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } }));
		expect(answer).toMatchObject({
			kind: "refused",
			error: expect.stringContaining("the branch moved past the sign"),
		});
		expect(git.argv("merge")).toEqual([]);
		expect((await store.read(CARD.id))?.landing).toBeUndefined();
	});
});

describe("the landing record's own boundary", () => {
	test("is refused outside `execute`, where no landing runs", async () => {
		const { session, store } = await scriptedStore({});
		expect(
			(await store.mutate(CARD.id, { kind: "landing", sha: REVIEWED, branch: "worktree-one" }, HOLDER, 10)).ok,
		).toBe(true);
		await session.callCard({ action: "release", id: CARD.id });
		const refused = await store.mutate(CARD.id, { kind: "landing", sha: REVIEWED, branch: "worktree-one" }, HOLDER, 11);
		expect(refused.ok).toBe(false);
		expect(refused.ok ? "" : refused.error).toContain("runs in `execute`");
	});

	test("stands behind a presentation: a card nobody presented is refused", async () => {
		const { store } = await scriptedStore({ review: undefined });
		const unpresented = await store.mutate(
			CARD.id,
			{ kind: "landing", sha: REVIEWED, branch: "worktree-one" },
			HOLDER,
			10,
		);
		expect(unpresented.ok).toBe(false);
		expect(unpresented.ok ? "" : unpresented.error).toContain("no spot-check");
	});

	test("is a no-op when it names the tree the card already carries", async () => {
		const { store } = await scriptedStore({});
		const first = await store.mutate(CARD.id, { kind: "landing", sha: REVIEWED, branch: "worktree-one" }, HOLDER, 10);
		expect(first.ok && first.changed).toBe(true);
		// The retry a refused merge makes: the record already names this tree, so nothing moves.
		const again = await store.mutate(CARD.id, { kind: "landing", sha: REVIEWED, branch: "worktree-one" }, HOLDER, 11);
		expect(again.ok && again.changed).toBe(false);
	});
});

/**
 * A repository with the card's branch ahead of `main`, its spot-check signed, and the card in
 * `execute` — the state a landing starts from, before any merge exists.
 */
async function presented(): Promise<{ repo: string; session: Session; sha: string }> {
	const repo = temps.track(await makeRepo("pi-land-death-"));
	await gitOk(["checkout", "-q", "-b", "worktree-one"], repo);
	writeFileSync(join(repo, "own.ts"), "export const own = 1;\n");
	await gitOk(["add", "own.ts"], repo);
	await gitOk(["commit", "-qm", "the card's own work"], repo);
	// `main` goes back in the checkout first: the branch a worktree adds must not be the one it holds.
	await gitOk(["checkout", "-q", "main"], repo);
	const tree = temps.track(`${repo}-tree`);
	await gitOk(["worktree", "add", "-q", tree, "worktree-one"], repo);
	const board = bench({}, { cwd: repo, exec: (command, args, options) => execP(command, args, options) });
	await claimedWithContract(board);
	await board.peer.callCard({ action: "present", id: "1" });
	await seal(board.peer);
	await board.peer.callCard({ action: "advance", id: "1" });
	await board.peer.callCard({ action: "present", id: "1", root: tree });
	await seal(board.peer, "1", "review");
	return { repo, session: board.peer, sha: await gitOk(["rev-parse", "worktree-one"], repo) };
}

/** The merge a landing makes, by hand: what a dead process left on `main` and nothing else. */
async function mergeTheirs(repo: string): Promise<string> {
	await gitOk(
		["merge", "--no-ff", "-q", "-m", "merge(team): the record survives the process (#1)", "worktree-one"],
		repo,
	);
	return gitOk(["rev-parse", "main"], repo);
}

describe("a card whose landing died, and whose sign a release withdrew", () => {
	test("closes by the merge the chain declares, with no instruction and no second sign", async () => {
		const { repo, session, sha } = await presented();
		const store = await session.board.runtime.store(session.board.ctx.cwd);
		// The record the dead landing made, and the sign it was handed — which the holder's own release
		// then withdraws, exactly as #1156's record lost its review.
		expect((await store.mutate("1", { kind: "landing", sha, branch: "worktree-one" }, HOLDER, 20)).ok).toBe(true);
		const merge = await mergeTheirs(repo);
		await session.callCard({ action: "release", id: "1" });
		expect((await store.read("1"))?.review).toBeUndefined();
		await session.callCard({ action: "take", id: "1" });
		const closed = await session.callCard({ action: "advance", id: "1" });
		expect(closed.isError).toBeFalsy();
		const card: Card | undefined = closed.details.card;
		expect(card?.lane).toBe("done");
		expect(card?.landed?.sha).toBe(merge);
		// Not a close by instruction: no note was written, because no `instruction` was needed.
		expect(card?.notes.some((note) => note.text.startsWith("closed by instruction"))).toBe(false);
	});

	test("is refused with the instruction door's sentence when the record was never written", async () => {
		const { repo, session } = await presented();
		const store = await session.board.runtime.store(session.board.ctx.cwd);
		await mergeTheirs(repo);
		await session.callCard({ action: "release", id: "1" });
		expect((await store.read("1"))?.landing).toBeUndefined();
		await session.callCard({ action: "take", id: "1" });
		await session.callCard({ action: "advance", id: "1" });
		const refused = await session.callCard({ action: "advance", id: "1" });
		// Today's shape, kept as the negative: with no record and no sign there is nothing to resolve.
		expect(boardResultText(refused)).toContain("records no spot-check");
		expect(boardResultText(refused)).toContain("`instruction`");
	});
});
