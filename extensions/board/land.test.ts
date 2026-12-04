/**
 * The landing verb: the argv it writes, the proof it refuses on, and the undo it leaves behind.
 *
 * The seam is a fake `RunGit`, so every case is a script of git's answers rather than a
 * repository: what is pinned here is the order the commands run in, the exact argv of the two that
 * touch work (`merge --no-ff`, never a `commit`; `reset --keep`, never `--hard`), and that a failure
 * after the merge says the merge was undone. The verb pushes nothing: a landing leaves `main` ahead
 * of `origin/main` and the answer names the push a person owes.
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
import { promiseEvidence } from "../../lib/board/sign.ts";
import {
	Answer,
	BASE,
	BRANCH,
	cleanLanding,
	fakeGit,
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
		const { git, answer } = landingWith(cleanLanding({ merge: { code: 1, stdout: "CONFLICT (content): own.ts" } }));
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

	test("lands the merge and owes the push, running no push of its own", async () => {
		// The verb's last act is the proof: publishing is the person's, so the answer names the ref
		// that is now behind the merge rather than moving it — and no argv ever spells `push`.
		const { git, answer } = landingWith(cleanLanding());
		const landed = await answer;
		if ("error" in landed) throw new Error(landed.error);
		expect(landed).toMatchObject({ merge: MERGE, owed: "origin main" });
		expect(git.argv("push")).toEqual([]);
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
	const EXECUTED: Card = boardCard("856", {
		lane: "execute",
		title: "board: land is a reviewed card's verb, not a mode exit",
		paths: ["extensions/board/actions.ts"],
		owner: { label: "jack" },
		review: {
			by: "gavin",
			at: 10,
			verified: { cmd: "true", exit: 0, at: 10, root: "/tree", branch: "worktree-one", sha: REVIEWED },
			evidence: promiseEvidence({}),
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
	): { runtime: { store: () => Promise<LandStore>; cross: () => Promise<undefined> }; seat: () => Promise<LandSeat> } {
		return {
			// The landing's one board write: a case about the seat reads the answer, not the record.
			runtime: {
				cross: async () => undefined,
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

	/**
	 * The store the close cases need: it applies the two landing shapes the way the real store does,
	 * so `read` answers the card after the write. The rules are `lib/workflow/steps.test.ts`'s; this
	 * double only records what the door asked for.
	 */
	function recording(start: Card): LandStore & { card(): Card; ops: Array<Parameters<LandStore["mutate"]>[1]> } {
		let card = start;
		const ops: Array<Parameters<LandStore["mutate"]>[1]> = [];
		return {
			ops,
			card: () => card,
			read: async () => card,
			mutate: async (_id, op, _actor, now) => {
				ops.push(op);
				const previous = card;
				if (op.kind === "landing") {
					card =
						op.merge === undefined
							? ({ ...card, landing: { sha: op.sha, branch: op.branch, at: now } } as Card)
							: ({ ...card, lane: "done", landed: { sha: op.merge, at: now } } as Card);
				}
				// `previous` as the real store answers it: the card this pass read, which is what a
				// crossing reads to tell which lane the write left.
				return { ok: true, card, changed: true, dropped: false, archived: false, previous };
			},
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
			me: { id: "gavin", label: "gavin" },
			card: "1",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("has no spot-check") });
	});

	test("lands through the door: the line names the merge, the proof and the push it owes", async () => {
		const { pi, git, notify } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer).toMatchObject({
			kind: "landed",
			text: "Landed: merge 44444444 — merge(board): land is a reviewed card's verb, not a mode exit (#856)\nproof: extensions/board/lead-gate.test.ts 59/0\npublish: git push origin main\nclosed: #856 is done\n  told jack",
		});
		// The last thing the door runs is the proof; the push is the person's, printed rather than made.
		expect(git.calls.at(-1)).toEqual(["diff", "--numstat", BASE, MERGE]);
		expect(git.argv("push")).toEqual([]);
	});

	test("closes the card it lands, so the holder's advance has nothing to do", async () => {
		// The card's defect: the landing wrote the reviewed tree and left the lane in `execute`, so the
		// holder's `advance` was the only close and the rollup counted landed work as in flight.
		const { pi, notify } = host(cleanLanding());
		const board = recording(EXECUTED);
		const door = {
			pi,
			notify,
			runtime: { store: async () => board, cross: async () => undefined },
			seat: async () => ({ read: leased("gavin"), now: 0, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		};
		const answer = await landCardDoor(door);
		expect(answer.kind).toBe("landed");
		expect(board.card().lane).toBe("done");
		expect(board.card().landed?.sha).toBe(MERGE);
		// One close, not a write per retry: the door asked for the record and the close.
		expect(board.ops.map((op) => (op.kind === "landing" ? op.merge : undefined))).toEqual([undefined, MERGE]);
		// The second land is refused by the lane, which is the check that a half-applied close cannot hide.
		const again = await landCardDoor(door);
		expect(again).toMatchObject({ kind: "refused", error: expect.stringContaining("is in done") });
	});

	test("a refused close leaves the merge and says so, so the holder's advance is named", async () => {
		// The merge is on main and cannot be undone; a close the board refuses is a clause, not a lost landing.
		const card = EXECUTED;
		const { pi, notify } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			runtime: {
				store: async () => ({
					read: async () => card,
					mutate: async (_id, op) =>
						op.kind === "landing" && op.merge !== undefined
							? { ok: false, error: "#856 is in execute; a landing runs in `execute`." }
							: { ok: true, card, changed: true, dropped: false, archived: false },
				}),
				// A refused close crosses nothing: this case's card never got the chance.
				cross: async () => {
					throw new Error("a refused close must not cross");
				},
			},
			seat: async () => ({ read: leased("gavin"), now: 0, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer.kind).toBe("landed");
		expect(answer.kind === "landed" ? answer.text : "").toContain("close refused: #856 is in execute");
		// The merge is still the answer's, so a holder can close by hand against it.
		expect(answer.kind === "landed" ? answer.text : "").toContain("Landed: merge 44444444");
	});

	test("crosses the close, so a landed card stops claiming its paths", async () => {
		// The half the door never did: `land` mutated the store itself, so the `execute`→`done` crossing
		// never reached `holdPaths` and the paths it held stayed another session's to work around.
		const { pi, notify } = host(cleanLanding());
		const board = recording(EXECUTED);
		const crossed: unknown[] = [];
		const answer = await landCardDoor({
			pi,
			notify,
			runtime: {
				store: async () => board,
				cross: async (_ctx, result) => {
					crossed.push(result);
					return "released 1 path";
				},
			},
			seat: async () => ({ read: leased("gavin"), now: 0, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer.kind).toBe("landed");
		// The close, and only the close: the record written before the merge leaves the lane alone, so a
		// crossing of it would be a call that answers nothing.
		expect(crossed).toHaveLength(1);
		const closed = crossed[0] as { previous?: Card; card?: Card };
		expect(closed.previous?.lane).toBe("execute");
		expect(closed.card?.lane).toBe("done");
		expect(answer.kind === "landed" ? answer.text : "").toContain("\nclaims: released 1 path");
	});

	test("crosses nothing when the close was refused, because the card still claims", async () => {
		const card = EXECUTED;
		const { pi, notify } = host(cleanLanding());
		const crossed: unknown[] = [];
		const answer = await landCardDoor({
			pi,
			notify,
			runtime: {
				store: async () => ({
					read: async () => card,
					mutate: async (_id, op) =>
						op.kind === "landing" && op.merge !== undefined
							? { ok: false, error: "#856 is in execute; a landing runs in `execute`." }
							: { ok: true, card, changed: true, dropped: false, archived: false },
				}),
				cross: async (_ctx, result) => {
					crossed.push(result);
					return undefined;
				},
			},
			seat: async () => ({ read: leased("gavin"), now: 0, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer.kind).toBe("landed");
		expect(crossed).toEqual([]);
		expect(answer.kind === "landed" ? answer.text : "").not.toContain("claims:");
	});

	test("tells the holder the merge and its close, once, as the event the close hangs off", async () => {
		// The last step of the loop had no message: the seat merged and the holder found out by
		// polling `origin/main`. The sha is in the sentence because a refused close still resolves it.
		const { pi, notify, sent } = host(cleanLanding());
		await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ kind: "event", to: "jack", about: "856" });
		expect(sent[0]?.text).toContain("merge 44444444 on main");
		expect(sent[0]?.text).toContain("Closed: the card is done");
	});

	test("a refused send costs a clause, and the landing stands", async () => {
		// The merge is on `main` before the message is composed, so a bus that refuses can never undo
		// it: the seat reads who was not told, and the card is landed all the same.
		const { pi, git, notify } = host(cleanLanding(), { fail: "the session bus is not loaded" });
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(EXECUTED),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer.kind).toBe("landed");
		expect(answer.kind === "landed" ? answer.text : "").toContain("jack was not told (the session bus is not loaded)");
		expect(git.argv("push")).toEqual([]);
	});
});
