/**
 * Which record makes a session the seat, at the one door that used to ask the other one (#1069).
 *
 * `land` gated on `me.seat` — the `lead` branch entry `/lead` writes — while every other read of the
 * role asks `seat.json`, which `team seat take`/`hand`/`drop` and `renew` write. A session that took
 * the role the second way held it everywhere except here. These cases are the door's answer: the
 * lease decides, the mode decides nothing, and each state of the record has one sentence.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { Card } from "../../lib/board/card.ts";
import { SEAT_VERSION, type SeatHolder, type SeatRead } from "../../lib/workflow/seat-lease.ts";
import { signBus } from "../../test/helpers/board-signs.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { boardCard } from "../../test/helpers/fixtures/board.ts";
import { cleanLanding, fakeGit, REVIEWED } from "../../test/helpers/land-git.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { landCardDoor } from "../../lib/workflow/land-door.ts";
import type { LandSeat, LandStore } from "../../lib/workflow/land-door.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000;

/** The card the door lands: in `execute`, with a spot-check that named its branch and commit. */
const SIGNED: Card = boardCard("856", {
	lane: "execute",
	title: "board: land is a reviewed card's verb, not a mode exit",
	paths: ["extensions/board/actions.ts"],
	owner: { label: "jack" },
	review: {
		by: "gavin",
		at: 10,
		verified: { cmd: "true", exit: 0, at: 10, root: "/tree", branch: "worktree-one", sha: REVIEWED },
	},
});

/** A record that names `label`, live until `leaseUntil`. */
function leased(label: string, leaseUntil = NOW + 30 * 60_000): SeatRead {
	return { kind: "lease", lease: { v: SEAT_VERSION, holder: { label }, acquiredAt: 0, renewedAt: 0, leaseUntil } };
}

/** The two fakes the door is handed: the board it reads, and the lease as the store holds it. */
function door(seat: LandSeat, card: Card | undefined = SIGNED) {
	const runtime = {
		store: async (): Promise<LandStore> => ({ read: async () => card, config: () => ({ lead: "gavin" }) }),
	};
	return { runtime, seat: async () => seat };
}

/** The host the door runs against: the scripted landing, and a bus that always takes the notice. */
function host() {
	const git = fakeGit(cleanLanding());
	const pi = createFakePi({
		exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
			const result = await git.run(args, { cwd: options?.cwd ?? "/checkout" });
			return { stdout: result.stdout, stderr: result.stderr, code: result.code };
		},
	}).pi;
	return { pi, notify: signBus({ sent: [], delivered: "jack" }) };
}

const HOLDER: SeatHolder = { label: "tom" };

describe("the seat a landing asks for", () => {
	test("lands for a session the lease names, though the mode was never entered", async () => {
		const { pi, notify } = host();
		// `me` carries no `seat` flag at all: this is the session `team seat take` made the lead, and
		// the door it could not use before. The lease is the whole of its claim.
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased(HOLDER.label), holder: HOLDER, now: NOW }),
			ctx: { cwd: "/checkout" },
			write: () => undefined,
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		expect(answer.kind, answer.kind === "refused" ? answer.error : "").toBe("landed");
	});

	test("refuses a session whose only claim is the mode, because the store names nobody", async () => {
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: { kind: "none" }, holder: HOLDER, now: NOW }),
			ctx: { cwd: "/checkout" },
			write: () => undefined,
			me: { id: "s-tom", label: "tom", seat: true },
			card: "856",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("there is no seat") });
	});

	test("refuses a lapsed lease and an empty record in the words of the door that writes one", async () => {
		const { pi, notify } = host();
		const lapsed = await landCardDoor({
			pi,
			notify,
			...door({ read: leased(HOLDER.label, NOW - 60_000), holder: HOLDER, now: NOW }),
			ctx: { cwd: "/checkout" },
			write: () => undefined,
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		// The record is still somebody else's name, and the term says it is free: the sentence is the
		// holder line, and the door it names is `team seat take`.
		const said = lapsed.kind === "refused" ? lapsed.error : "";
		expect(said).toContain("lapsed");
		expect(said).toContain("`team seat take`");
	});

	test("refuses a live peer's lease by name and term", async () => {
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased("jack"), holder: HOLDER, now: NOW }),
			ctx: { cwd: "/checkout" },
			write: () => undefined,
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		const said = answer.kind === "refused" ? answer.error : "";
		expect(said).toContain("jack holds it, 30m left");
		expect(said).toContain("this session is tom");
	});

	test("refuses a record it cannot read, naming the reason rather than guessing a holder", async () => {
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({
				read: { kind: "unreadable", why: "it is not a seat record this build understands" },
				holder: HOLDER,
				now: NOW,
			}),
			ctx: { cwd: "/checkout" },
			write: () => undefined,
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		expect(answer).toMatchObject({
			kind: "refused",
			error: expect.stringContaining("not a seat record this build understands"),
		});
	});
});
