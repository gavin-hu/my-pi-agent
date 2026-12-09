/**
 * The landing door: the seat's gates, the record before the merge, the close after the push.
 *
 * Split from `land.test.ts` when the resume cases arrived: the verb suite owns the argv and the
 * arena, and this one owns the board's questions — who may land, what the card must say, what the
 * close writes, and what a crash leaves to be resumed. The seam is the same fake `RunGit`, with the
 * board's store doubled only where a case reads the write back.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "../../lib/shared/board/card.ts";
import { shortId } from "../../lib/shared/session/who.ts";
import type { LandSeat, LandStore } from "./domain/land-door.ts";
import { landCardDoor } from "./domain/land-door.ts";
import { SEAT_VERSION, type SeatNamer, type SeatRead } from "./domain/seat-lease.ts";
import { type Sent, signBus } from "../../test/helpers/board-signs.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { boardCard } from "../../test/helpers/fixtures/board-cards.ts";
import { promiseEvidence } from "../../lib/shared/board/sign.ts";
import { type Answer, BASE, cleanLanding, fakeGit, MERGE, REVIEWED, SUBJECT } from "../../test/helpers/land-git.ts";

describe("landCardDoor — the seat's questions, before any git", () => {
	const EXECUTED: Card = boardCard("856", {
		lane: "execute",
		title: "board: land is a reviewed card's verb, not a mode exit",
		paths: ["extensions/board/actions.ts"],
		owner: { label: "jack" },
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
	 * so `read` answers the card after the write. The rules are `lib/shared/workflow/steps.test.ts`'s; this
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
							? ({ ...card, landing: { sha: op.sha, branch: op.branch, subject: op.subject, at: now } } as Card)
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

	test("refuses a spot-check that signed no subject, with the re-present it needs", async () => {
		const unsigned: Card = boardCard("856", {
			lane: "execute",
			title: EXECUTED.title,
			paths: EXECUTED.paths,
			owner: { label: "jack" },
			review: {
				by: "gavin",
				at: 10,
				verified: { cmd: "true", exit: 0, at: 10, root: "/tree", branch: "worktree-one", sha: REVIEWED },
				evidence: promiseEvidence({}),
			},
		} as Partial<Card>);
		const { pi, notify, git } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(unsigned),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("records no merge subject") });
		expect(git.calls).toEqual([]);
	});

	test("refuses a subject the card has outgrown, naming both halves", async () => {
		const moved: Card = {
			...EXECUTED,
			review: {
				...EXECUTED.review,
				verified: { ...EXECUTED.review?.verified, subject: "merge(old): a title nobody has now (#856)" },
			} as Card["review"],
		};
		const { pi, notify, git } = host(cleanLanding());
		const answer = await landCardDoor({
			pi,
			notify,
			...seated(moved),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("merge subject moved") });
		expect(git.calls).toEqual([]);
	});

	test("lands through the door: the line names the merge, the proof and the published ref", async () => {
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
			text: `Landed: merge 44444444 — ${SUBJECT}\nproof: extensions/board/lead-gate.test.ts 59/0\npublished: origin main\nclosed: #856 is done\n  told jack`,
		});
		// The push is the landing's last shared act; the arena is removed after it, and the tree it removes
		// is the one it made: the door names no token, so the attempt's arena is the one the verb made.
		expect(git.argv("push")).toEqual([["push", "origin", "HEAD:main"]]);
		const arena = git.argv("worktree").find((args) => args[1] === "add")?.[3] ?? "";
		expect(arena).toMatch(/^\/repo\/\.pi\/landing\/[^/]+$/);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", arena]);
	});

	test("resumes a crash after the push: the chain names the merge, and the close is the retry", async () => {
		// The record the dead process left, and the merge the trunk carries: no arena, no second merge,
		// no second push — the retry is the close the first call never reached.
		const crashed: Card = {
			...EXECUTED,
			landing: { sha: REVIEWED, branch: "worktree-one", subject: SUBJECT, at: 10 },
		};
		const { pi, git, notify } = host(
			cleanLanding({
				"log --first-parent": {
					// A moment after the fixture card began, so the chain can name this card's merge.
					stdout: `${MERGE} 9999999999 ${BASE} ${REVIEWED}\x00merge(board): land is a reviewed card's verb, not a mode exit (#856)\n`,
				},
				// The first parent is the line the merge landed on; the second is the branch it carried.
				"merge-base --is-ancestor": [{ code: 1 }, { code: 0 }],
				[`merge-base ${REVIEWED}`]: { stdout: `${BASE}\n` },
				"-c core.quotePath=false": { stdout: "" },
			}),
		);
		const board = recording(crashed);
		const answer = await landCardDoor({
			pi,
			notify,
			runtime: { store: async () => board, cross: async () => undefined },
			seat: async () => ({ read: leased("gavin"), now: 0, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "gavin", label: "gavin" },
			card: "856",
		});
		expect(answer.kind).toBe("landed");
		expect(answer.kind === "landed" ? answer.text : "").toContain("Resumed: merge 44444444");
		expect(board.card().lane).toBe("done");
		expect(board.card().landed?.sha).toBe(MERGE);
		// Nothing was merged again and nothing was published again: the trunk already had the merge.
		expect(git.argv("worktree")).toEqual([]);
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

	test("a refused close leaves the published merge and says so, so the holder's advance is named", async () => {
		// The merge is on the remote but the board refused the close: a clause, not a lost landing.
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
		// The merge is published before the message is composed, so a bus that refuses can never undo
		// it: the seat reads who was not told, and the card is landed all the same.
		const { pi, notify } = host(cleanLanding(), { fail: "the session bus is not loaded" });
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
	});
});
