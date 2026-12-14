/**
 * Which record makes a session the seat, at the one door that used to ask the other one (#1069).
 *
 * `land` gated on `me.seat` — the `lead` branch entry a mode once wrote — while every other read of the
 * role asks `seat.json`, which `/lead take`, `hand` and `drop` write. A session that took the role the
 * second way held it everywhere except here. These cases are the door's answer: the lease decides, the
 * mode decides nothing, and each state of the record has one sentence.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { LandSeat, LandStore } from "./card/land-door.ts";
import { landCardDoor } from "./card/land-door.ts";
import { LEASE_MS, SEAT_VERSION, type SeatHolder, type SeatNamer, type SeatRead } from "./card/seat-text.ts";
import { signBus } from "../../../../test/helpers/board-signs.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { boardCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { personActor, promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { cleanLanding, fakeGit, REVIEWED } from "../../../../test/helpers/land-git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000;

/** The card the door lands: in `execute`, with a spot-check that named its branch and commit. */
const SIGNED: Card = boardCard("856", {
	lane: "execute",
	title: "team: land is a reviewed card's verb, not a mode exit",
	paths: ["extensions/team/actions.ts"],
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
			subject: "merge(team): land is a reviewed card's verb, not a mode exit (#856)",
		},
		evidence: promiseEvidence({}),
	},
});

/**
 * The word a surface prints for a holder: this fixture's roster, and the id's tail for anything else.
 *
 * The lease records an id, so the sentence a refusal prints is resolved here — the same read the door
 * pays with the roster a real call hands it.
 */
const namer: SeatNamer = (id) => (id === "s-tom" ? "tom" : id === "s-jack" ? "jack" : id.slice(-6));

/** A record that names `id`, live until `leaseUntil`. */
function leased(id: string, leaseUntil = NOW + LEASE_MS): SeatRead {
	return { kind: "lease", lease: { v: SEAT_VERSION, holder: { id }, acquiredAt: 0, renewedAt: 0, leaseUntil } };
}

/** The two fakes the door is handed: the board it reads, and the lease as the store holds it. */
function door(
	seat: Omit<LandSeat, "renew">,
	card: Card | undefined = SIGNED,
	// The renewal the door makes when it lands — a no-op unless a case counts it (#1750).
	renew: (holder: SeatHolder) => Promise<void> = async () => undefined,
) {
	// The record a landing writes is one mutate: this fake answers it with the card it read, which is
	// the shape `land`'s door acts on and all a seat case needs to know about the write.
	const runtime = {
		// No lane crossing in a seat case: the close's release is `land.test.ts`'s subject.
		cross: async (): Promise<undefined> => undefined,
		store: async (): Promise<LandStore> => ({
			read: async () => card,
			mutate: async () =>
				card === undefined
					? { ok: false, error: "no card" }
					: { ok: true, card, changed: true, dropped: false, archived: false },
		}),
	};
	return { runtime, seat: async () => ({ ...seat, renew }) };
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

const HOLDER: SeatHolder = { id: "s-tom" };

describe("the seat a landing asks for", () => {
	test("lands for a session the lease names, though the mode was never entered", async () => {
		const { pi, notify } = host();
		// `me` carries no `seat` flag at all: this is the session `/lead take` made the lead, and
		// the door it could not use before. The lease is the whole of its claim.
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased(HOLDER.id), now: NOW, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		expect(answer.kind, answer.kind === "refused" ? answer.error : "").toBe("landed");
	});

	test("lands for the person at a keyboard while a peer holds the seat", async () => {
		const { pi, notify } = host();
		// #1734's state exactly: the office is a live peer's, the card is in `execute`, and the caller is the
		// keyboard that signed it. Publishing a judgement is not making one, so no lease is asked for.
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased("s-gavin"), now: NOW, namer }),
			ctx: { cwd: "/checkout" },
			me: personActor(),
			card: "856",
		});
		expect(answer.kind, answer.kind === "refused" ? answer.error : "").toBe("landed");
	});

	test("lands for the keyboard on a board whose seat nobody holds", async () => {
		const { pi, notify } = host();
		// No record at all is a board nobody seated, not one the keyboard may not publish on: the two hands
		// are independent, and a person who has signed is not waiting for an office to appear.
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: { kind: "none" }, now: NOW, namer }),
			ctx: { cwd: "/checkout" },
			me: personActor(),
			card: "856",
		});
		expect(answer.kind, answer.kind === "refused" ? answer.error : "").toBe("landed");
	});

	test("refuses a session whose only claim is the mode, because the store names nobody", async () => {
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: { kind: "none" }, now: NOW, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom", seat: "held" },
			card: "856",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("there is no seat") });
	});

	test("lands a lapsed lease that still names the caller, renewing the office as it spends it", async () => {
		const { pi, notify } = host();
		const renewed: string[] = [];
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased(HOLDER.id, NOW - 60_000), now: NOW, namer }, SIGNED, async (holder) => {
				renewed.push(holder.id);
			}),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		// Nobody took the office, so the term running out does not hand the signature to the crowd: the
		// door that spends the lease keeps it, and the merge publishes the sign it was spent on.
		expect(answer.kind, answer.kind === "refused" ? answer.error : "").toBe("landed");
		expect(renewed).toEqual([HOLDER.id]);
	});

	test("refuses a lapsed peer's lease in the words of the door that takes it", async () => {
		const { pi, notify } = host();
		const lapsed = await landCardDoor({
			pi,
			notify,
			...door({ read: leased("s-jack", NOW - 60_000), now: NOW, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		// The record names somebody else and its term says it is free: the sentence is the holder line,
		// and the door it names is the word that takes a lapsed seat.
		const said = lapsed.kind === "refused" ? lapsed.error : "";
		expect(said).toContain("jack");
		expect(said).toContain("lapsed");
		expect(said).toContain("`/lead take`");
	});

	test("refuses a live peer's lease by name and term", async () => {
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased("s-jack"), now: NOW, namer }),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		const said = answer.kind === "refused" ? answer.error : "";
		expect(said).toContain("jack holds it, 10m left");
		expect(said).toContain("this session is tom");
		// A live holder is displaced by the person's own word, so the door this sentence names is `steal` —
		// and beside it the keyboard's, because the session refused here is most often the one that cannot
		// take the seat at all: it holds a card in `execute`, which the office may not work (#1734).
		expect(said).toContain("`/lead steal` takes it over");
		expect(said).toContain("`/board land <id>` at a keyboard");
		expect(said).toContain("a session holding a card in `execute` cannot take the seat");
	});

	test("hands the holder of a signed card to the seat by name, instead of refusing blind", async () => {
		// #1746/#1747: the four-eyes rule is right and stays — no session lands a card it holds — but a
		// refusal that says only "not you" is a dead end. The one session that may never land the card is
		// handed to the one that can, and both doors are named so nothing is left to guess.
		const held: Card = { ...SIGNED, owner: { id: "s-tom", label: "tom" } };
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased("s-jack"), now: NOW, namer }, held),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		expect(answer).toMatchObject({
			kind: "refused",
			error:
				"#856 is signed and in `execute`; jack holds the seat — ask jack to land it (`/board land #856` at that keyboard, or `card land #856` from that session). This session cannot land its own card.",
		});
	});

	test("keeps the plain seat sentence for a holder whose card is not signed yet", async () => {
		// The handoff names a landing, so it is only true of a card one can land: an unsigned execution keeps
		// the seat sentence, which already names the keyboard. One predicate decides it (`landOwed`).
		const unsigned: Card = { ...SIGNED, owner: { id: "s-tom", label: "tom" }, review: undefined };
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({ read: leased("s-jack"), now: NOW, namer }, unsigned),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		const said = answer.kind === "refused" ? answer.error : "";
		expect(said).toContain("A card is landed by the seat or the keyboard");
		expect(said).not.toContain("cannot land its own card");
	});

	test("reads the card before the seat, so a missing id is the sentence a stranger meets", async () => {
		// #1749's order: the handoff names the card, which a refusal cannot do unread. So the card is read
		// first, and a caller that holds nothing asking for an id nobody has gets the sharper sentence — a
		// card id is no secret on a shared board, and the seat sentence is what it meets once the id is real.
		const { pi, notify } = host();
		// A board holding no such card: the door's own store, because `door()`'s default is the card it lands.
		const missing: LandStore = {
			read: async () => undefined,
			mutate: async () => ({ ok: false, error: "no card" }),
		};
		const answer = await landCardDoor({
			pi,
			notify,
			runtime: { cross: async () => undefined, store: async () => missing },
			seat: async () => ({ read: leased("s-jack"), now: NOW, namer, renew: async () => undefined }),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "999",
		});
		expect(answer).toMatchObject({ kind: "refused", error: expect.stringContaining("#999 does not exist") });
	});

	test("refuses a record it cannot read, naming the reason rather than guessing a holder", async () => {
		const { pi, notify } = host();
		const answer = await landCardDoor({
			pi,
			notify,
			...door({
				read: { kind: "unreadable", why: "it is not a seat record this build understands" },
				now: NOW,
				namer,
			}),
			ctx: { cwd: "/checkout" },
			me: { id: "s-tom", label: "tom" },
			card: "856",
		});
		expect(answer).toMatchObject({
			kind: "refused",
			error: expect.stringContaining("not a seat record this build understands"),
		});
	});
});
