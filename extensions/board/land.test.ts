/**
 * The landing verb: the argv it writes, the proof it refuses on, and the undo it leaves behind.
 *
 * The seam is a fake `RunGit`, so every case is a script of git's answers rather than a
 * repository: what is pinned here is the order the commands run in, the exact argv of the two that
 * can destroy work (`reset --keep`, never `--hard`; `push <remote> <branch>:<branch>`, never bare),
 * and that a failure after the merge says the merge was undone.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "../../lib/board/card.ts";
import { shortId } from "../../lib/session/who.ts";
import { type LandRow, parseNumstat } from "../../lib/workflow/land.ts";
import type { LandSeat, LandStore } from "../../lib/workflow/land-door.ts";
import { landCardDoor } from "../../lib/workflow/land-door.ts";
import { SEAT_VERSION, type SeatNamer, type SeatRead } from "../../lib/workflow/seat-lease.ts";
import { type Sent, signBus } from "../../test/helpers/board-signs.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { boardCard } from "../../test/helpers/fixtures/board.ts";
import {
	Answer,
	BASE,
	BRANCH,
	CHANGELOG,
	cleanLanding,
	fakeGit,
	LANDED,
	landingWith,
	MERGE,
	REVIEWED,
} from "../../test/helpers/land-git.ts";

describe("landCard — every refusal, and what it leaves behind", () => {
	test("refuses a fetch it could not make, before anything is read", async () => {
		const { git, answer } = landingWith(
			cleanLanding({ fetch: { code: 128, stderr: "Permission denied (publickey)" } }),
		);
		expect(await answer).toEqual({
			error: "could not fetch origin (Permission denied (publickey)) — `/lead take` and land by hand.",
		});
		expect(git.calls.map((args) => args[0])).toEqual(["fetch"]);
	});

	test("refuses a checkout that is not on the branch", async () => {
		const { answer } = landingWith(cleanLanding({ "rev-parse --abbrev-ref": { stdout: "worktree-one\n" } }));
		expect(await answer).toMatchObject({
			error: expect.stringContaining("this checkout is on `worktree-one`, not `main`"),
		});
	});

	test("refuses a dirty tree", async () => {
		const { answer } = landingWith(cleanLanding({ status: { stdout: " M lib/workflow/lead.ts\n" } }));
		expect(await answer).toMatchObject({ error: expect.stringContaining("uncommitted changes") });
	});

	test("refuses when main is not the remote's tip", async () => {
		const { answer } = landingWith(cleanLanding({ "rev-parse origin/main": { stdout: `${REVIEWED}\n` } }));
		expect(await answer).toMatchObject({ error: expect.stringContaining("reconcile it first") });
	});

	test("refuses a branch that moved past the sign, before any merge", async () => {
		const { git, answer } = landingWith(cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } }));
		// Read before any matcher touches it: `toMatchObject` rewrites the plain value it matched, so a
		// second assertion on a re-awaited answer would be reading the first expectation's matcher.
		const said = await answer;
		const text = typeof said === "object" && said !== null && "error" in said ? String(said.error) : "";
		expect(text).toContain("the branch moved past the sign — review it again");
		// The door, not just the fact: the review is dropped by a lane round trip that keeps the contract
		// and the approval, and a presentation then signs the tip (card #1073).
		expect(text).toContain("`plan` then back to `execute`");
		expect(text).toContain("drops the review");
		// The signed tree is the branch, not merely an ancestor of it: nothing is merged.
		expect(git.argv("merge")).toEqual([]);
	});

	test("aborts a conflicting merge and says the branch is untouched", async () => {
		const { git, answer } = landingWith(
			cleanLanding({ merge: { code: 1, stdout: "CONFLICT (content): CHANGELOG.md" } }),
		);
		expect(await answer).toMatchObject({ error: expect.stringContaining("the branch is untouched") });
		expect(git.calls).toContainEqual(["merge", "--abort"]);
		expect(git.argv("reset")).toEqual([]);
	});

	test("undoes a merge whose sha it cannot read, and never with --hard", async () => {
		const { git, answer } = landingWith(
			cleanLanding({ "rev-parse HEAD": [{ stdout: `${BASE}\n` }, { code: 128, stderr: "bad revision" }] }),
		);
		expect(await answer).toMatchObject({ error: expect.stringContaining("the merge was undone") });
		expect(git.argv("reset").at(0)).toEqual(["reset", "--keep", BASE]);
		expect(git.calls.some((args) => args.includes("--hard"))).toBe(false);
	});

	test("undoes a merge that does not carry the signed tree", async () => {
		const { git, answer } = landingWith(cleanLanding({ "merge-base --is-ancestor": { code: 1 } }));
		expect(await answer).toMatchObject({ error: expect.stringContaining("does not carry the signed tree") });
		expect(git.argv("reset").at(0)).toEqual(["reset", "--keep", BASE]);
	});

	test("undoes the merge when the push is refused, and says the remote moved", async () => {
		const { git, answer } = landingWith(
			cleanLanding({ push: { code: 1, stderr: "! [rejected] main -> main (fetch first)" } }),
		);
		expect(await answer).toMatchObject({ error: expect.stringContaining("the remote moved") });
		expect(git.argv("reset").at(0)).toEqual(["reset", "--keep", BASE]);
	});
});

describe("parseNumstat", () => {
	test("reads a binary file's dashes as zero rather than a count", () => {
		const rows: LandRow[] = parseNumstat("-\t-\tassets/logo.png\n3\t1\tlib/a.ts\n");
		expect(rows).toEqual([
			{ path: "assets/logo.png", added: 0, deleted: 0 },
			{ path: "lib/a.ts", added: 3, deleted: 1 },
		]);
	});
});

describe("landCardDoor — the seat's questions, before any git", () => {
	// A door case names no repository, and a landing writes one file: the recorder keeps the suite
	// honest about the write without inventing a checkout for it.
	const NO_WRITE = () => {};
	const EXECUTED: Card = boardCard("856", {
		lane: "execute",
		title: "board: land is a reviewed card's verb, not a mode exit",
		paths: ["extensions/board/actions.ts"],
		owner: { label: "jack" },
		review: {
			by: "gavin",
			at: 10,
			verified: { cmd: "true", exit: 0, at: 10, root: "/tree", branch: "worktree-one", sha: REVIEWED },
		},
	} as Partial<Card>);

	const namer: SeatNamer = shortId;

	/** A lease that names `id`, live at the suite's clock. */
	function leased(id: string): SeatRead {
		return {
			kind: "lease",
			lease: { v: SEAT_VERSION, holder: { id }, acquiredAt: 0, renewedAt: 0, leaseUntil: 10_000 },
		};
	}

	/**
	 * The two fakes the door is handed: the board it reads, and the lease the store holds — whose holder is
	 * `me`'s id, which the door mints from the actor (#1069). Ids this short read as their tails.
	 */
	function seated(
		card: Card | undefined,
		read: SeatRead = leased("gavin"),
	): { runtime: { store: () => Promise<LandStore> }; seat: () => Promise<LandSeat> } {
		return {
			// The landing's one board write: a case about the seat reads the answer, not the record.
			runtime: {
				store: async () => ({
					read: async () => card,
					mutate: async () =>
						card === undefined
							? { ok: false, error: "no card" }
							: { ok: true, card, changed: true, dropped: false, archived: false },
				}),
			},
			seat: async () => ({ read, now: 0, namer }),
		};
	}

	/** `pi.exec` as the door's seam, answering from the same script the unit cases use. */
	function host(script: Record<string, Answer | Answer[]>, bus: { fail?: string; delivered?: string } = {}) {
		const git = fakeGit(script);
		const sent: Sent[] = [];
		return {
			git,
			sent,
			// `createFakePi` hands back the double and its recorders; the host is the `.pi` half.
			pi: createFakePi({
				exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
					const result = await git.run(args, { cwd: options?.cwd ?? "/checkout" });
					return { stdout: result.stdout, stderr: result.stderr, code: result.code };
				},
			}).pi,
			notify: signBus({ sent, delivered: "jack", ...bus }),
		};
	}

	test("refuses a session the lease does not name, naming the word that takes it", async () => {
		const { pi, notify } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("`/lead steal`") });
	});

	test("refuses a card that is not in execute, and hands the card back", async () => {
		const card = boardCard("1");
		const { pi, notify } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(card),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "gavin", label: "gavin" },
			card: "1",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("runs in `execute`"), card });
	});

	test("refuses a card whose spot-check records no tree", async () => {
		const { pi, notify } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(boardCard("1", { lane: "execute" })),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "gavin", label: "gavin" },
			card: "1",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("has no spot-check") });
	});

	test("lands through the door: the line names the merge, the proof and the push", async () => {
		const { pi, git, notify } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer).toMatchObject({
			kind: "landed",
			text: "Landed: merge 44444444 — merge(board): land is a reviewed card's verb, not a mode exit (#856)\nproof: CHANGELOG.md 2/0 · extensions/board/lead-gate.test.ts 59/0 · pushed origin main\n  told jack",
		});
		expect(git.calls.at(-1)).toEqual(["push", "origin", "main:main"]);
	});

	test("lands a card the section already names, and says already stated", async () => {
		// The base is the first landing's file: it already carries this card's line, while the branch
		// forked before it and never edited the changelog. The landing writes nothing and says so.
		const { pi, notify } = host(
			cleanLanding({
				[`show ${BASE}:CHANGELOG.md`]: { stdout: LANDED },
				[`merge-base ${BASE}`]: { stdout: REVIEWED },
				[`show ${REVIEWED}:CHANGELOG.md`]: { stdout: CHANGELOG },
				[`show ${MERGE}:CHANGELOG.md`]: { stdout: LANDED },
				"diff --numstat": { stdout: "0\t0\tCHANGELOG.md\n1\t0\town.ts\n" },
			}),
		);
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer).toMatchObject({
			kind: "landed",
			text: expect.stringContaining(
				"already stated — the section already names this card, so no second bullet was written.",
			),
		});
	});

	test("tells the holder the merge is theirs to close, once, as the event the close hangs off", async () => {
		// The last step of the loop had no message: the seat merged and the holder found out by
		// polling `origin/main`. The sha is in the sentence because `done` resolves against it.
		const { pi, notify, sent } = host(cleanLanding());
		await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ kind: "event", to: "jack", about: "856" });
		expect(sent[0]?.text).toContain("merge 44444444 on main");
		expect(sent[0]?.text).toContain('lane "done"');
	});

	test("a refused send costs a clause, and the landing stands", async () => {
		// The merge is pushed before the message is composed, so a bus that refuses can never undo
		// it: the seat reads who was not told, and the card is landed all the same.
		const { pi, git, notify } = host(cleanLanding(), { fail: "the session bus is not loaded" });
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			write: NO_WRITE,
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer.kind).toBe("landed");
		expect(answer.kind === "landed" ? answer.text : "").toContain("jack was not told (the session bus is not loaded)");
		expect(git.calls.at(-1)).toEqual(["push", "origin", "main:main"]);
	});
});
