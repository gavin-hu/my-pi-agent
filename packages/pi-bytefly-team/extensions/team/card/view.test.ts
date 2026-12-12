/**
 * The snapshot the page renders: lanes, the total, and the rollup.
 *
 * The point of these cases is that the page cannot invent a state: every lane holds
 * exactly its own cards and carries its own words and limit, and `total` is the cards the
 * lanes carry rather than a count of its own. What decides whether a frame is pushed at all
 * is `signature.test.ts` — the signature is a second question about the same record.
 */

import { describe, expect, test } from "bun:test";
import { boardCard as cardFixture } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { namedRow } from "../../../../../test/helpers/team-names.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { buildView } from "./view.ts";

const NOW = 5_000;

/** A card in one lane. */
function card(id: string, overrides: Partial<Card> = {}): Card {
	return cardFixture(id, { updatedAt: NOW, ...overrides });
}

const WHERE = "~/.pi/agent/board/8872d3adda0e";
const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";

describe("buildView", () => {
	test("puts every card in its own lane, in lane order", () => {
		const view = buildView({
			cards: [
				card("1"),
				card("2", { lane: "execute", owner: { label: "billing-core" } }),
				card("3", { lane: "blocked", owner: { label: "billing-core" } }),
				card("4", { lane: "done", owner: { label: "billing-core" } }),
			],
			now: NOW,
			bytes: 2_048,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.lanes.map((lane) => lane.key)).toEqual(["backlog", "plan", "execute", "blocked", "done"]);
		expect(view.lanes.map((lane) => lane.cards.map((entry) => entry.id))).toEqual([["1"], [], ["2"], ["3"], ["4"]]);
		// The words, the colour, and the limit come with the lane: the page holds no table.
		expect(view.lanes[1]).toMatchObject({
			label: "Plan",
			empty: "nothing being planned",
			role: "warn",
			limit: 3,
			count: 0,
		});
		expect(view.lanes[0]?.label).toBe("Backlog");
		expect(view.lanes[0]?.limit).toBeUndefined();
		expect(view.total).toBe(4);
	});

	test("gives a card the moment it entered its lane, and nothing when its history is silent", () => {
		const view = buildView({
			cards: [
				card("1", { log: [{ lane: "backlog", at: 4_000, by: "billing-lead" }] }),
				// A card written before the log existed.
				card("2"),
				// A log whose last entry is another lane cannot say when this one began.
				card("3", {
					lane: "execute",
					owner: { label: "billing-core" },
					log: [{ lane: "backlog", at: 1_000, by: "billing-lead" }],
				}),
			],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		const cards = view.lanes.flatMap((lane) => lane.cards);
		expect(cards.find((entry) => entry.id === "1")?.since).toBe(4_000);
		expect(cards.find((entry) => entry.id === "2")).not.toHaveProperty("since");
		expect(cards.find((entry) => entry.id === "3")).not.toHaveProperty("since");
	});

	test("gives each card the priority it acts on, ordinary unless it says otherwise", () => {
		const view = buildView({
			cards: [card("1"), card("2", { priority: "high" })],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.lanes[0]?.cards.map((entry) => entry.priority)).toEqual(["normal", "high"]);
	});

	test("names what a card is blocked by, title and all, and nothing once that dependency is done", () => {
		// The page prints this line, so it names the card as well as its lane: an id alone
		// would send a reader into the dialog to find out which card it is. The tool prints
		// its own sentence, which names finished links too — both read the same graph, so
		// neither can invent a blocker.
		const blocked = buildView({
			cards: [card("2", { lane: "execute", title: "Patch the gateway" }), card("4", { dependsOn: ["2"] })],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(blocked.lanes[0]?.cards[0]?.waits).toBe("#2 (execute) Patch the gateway");

		const cleared = buildView({
			cards: [card("2", { lane: "done", owner: { label: "x" } }), card("4", { dependsOn: ["2"] })],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(cleared.lanes[0]?.cards[0]?.waits).toBeUndefined();
	});

	test("names what a card is holding up, and forgets a dependent that finished", () => {
		// The mirror line: the page draws it from the card it is handed, so a view that
		// dropped the field would leave the dialog saying a blocker's own cost is nothing.
		const view = buildView({
			cards: [
				card("2", { lane: "execute" }),
				card("4", { dependsOn: ["2"] }),
				card("5", { lane: "done", dependsOn: ["2"], owner: { label: "x" } }),
			],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		const blocker = view.lanes.flatMap((lane) => lane.cards).find((entry) => entry.id === "2");
		expect(blocker?.dependents).toBe("#4 (backlog) Card 4");
		// A card nothing waits on carries no field at all: absence is the fact.
		const dependent = view.lanes.flatMap((lane) => lane.cards).find((entry) => entry.id === "4");
		expect(dependent?.dependents).toBeUndefined();
	});

	test("carries the offer's age through, so the page can say how long it has stood", () => {
		// The page prints the age from this number; a view that dropped it would leave an
		// offered card reading like one nobody had looked at.
		const view = buildView({
			cards: [card("2", { offeredAt: NOW - 60_000 }), card("3")],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.lanes[0]?.cards[0]?.offeredAt).toBe(NOW - 60_000);
		expect(view.lanes[0]?.cards[1]?.offeredAt).toBeUndefined();
	});

	test("carries a block's reason through to the lanes", () => {
		// The page draws it from the card it is handed, so a field the view dropped would be a
		// blank line where the reason belongs.
		const view = buildView({
			cards: [
				card("3", {
					lane: "blocked",
					owner: { label: "billing-core" },
					waiting: { why: "legal has to sign", by: "billing-core", at: NOW },
				}),
				card("5", { lane: "done", owner: { label: "billing-core" } }),
			],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		const blocked = view.lanes.find((lane) => lane.key === "blocked")?.cards[0];
		const done = view.lanes.find((lane) => lane.key === "done")?.cards[0];
		expect(blocked?.waiting?.why).toBe("legal has to sign");
		expect(done?.review).toBeUndefined();
	});

	test("hands the rollup's groups the same card the lanes carry", () => {
		// The Team tab's queue is built from the rollup, not from the lanes: a card there
		// without `waits` reads as "nobody holds it" and loses the reason it is queued.
		const view = buildView({
			cards: [card("2", { lane: "execute", owner: { label: "x" } }), card("4", { dependsOn: ["2"] })],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.round.unassigned.map((entry) => entry.waits)).toEqual(["#2 (execute) Card 2"]);
		expect(view.round.owners[0]?.cards[0]?.priority).toBe("normal");
	});

	test("never writes a derived field onto the card it was handed", () => {
		// The cards are the store's; a field added to one would outlive the read.
		const one = card("1");
		buildView({ cards: [one], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT });
		expect(Object.keys(one).sort()).toEqual([
			"by",
			"createdAt",
			"id",
			"lane",
			"notes",
			"notesDropped",
			"paths",
			"rev",
			"title",
			"updatedAt",
			"v",
		]);
	});

	test("counts each lane, and the total is their sum", () => {
		const view = buildView({
			cards: [card("1"), card("2"), card("3", { lane: "done", owner: { label: "x" } })],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.total).toBe(3);
		expect(view.lanes.map((lane) => [lane.key, lane.count])).toEqual([
			["backlog", 2],
			["plan", 0],
			["execute", 0],
			["blocked", 0],
			["done", 1],
		]);
	});

	test("carries the rollup of the same cards", () => {
		const view = buildView({
			cards: [card("1", { lane: "execute", owner: { label: "billing-core" } })],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.round.owners.map((group) => group.label)).toEqual(["billing-core"]);
		// The card is executing and nothing has touched it since `updatedAt`, which is the
		// rollup's one question a lane cannot answer.
		expect(view.round.untouched.map((entry) => entry.id)).toEqual([]);
		expect(view.round.owners[0]?.cards.map((entry) => entry.id)).toEqual(["1"]);
	});

	test("carries the repository, and no page actor of its own", () => {
		// The page is a view, not an actor: the snapshot names the board's subject, and the one
		// identity it carries beside that is the lease's holder, marked on its own row.
		const view = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(view.repo).toBe(REPO);
		expect(view.root).toBe(ROOT);
		expect(view).not.toHaveProperty("me");
		expect(view).not.toHaveProperty("actor");
	});

	test("carries the files it could not read, so the footer can name them", () => {
		const skips = [
			{ file: "0042.json", why: "bad JSON" },
			{ file: "0051.json", why: "version 3" },
		];
		expect(buildView({ cards: [], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT }).skipped).toEqual([]);
		expect(
			buildView({ cards: [], now: NOW, bytes: 0, skipped: skips, where: WHERE, repo: REPO, root: ROOT }).skipped,
		).toEqual(skips);
		// The files and their reasons are in the signature too: a different file refusing to
		// read leaves the count alone and changes what the footer says, and a frame that is
		// never pushed leaves the page naming the old one.
		const plain = buildView({ cards: [], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT });
		const withSkips = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			skipped: skips,
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(withSkips.sig).not.toBe(plain.sig);
		const swapped = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			skipped: [{ file: "0077.json", why: "bad JSON" }],
			where: WHERE,
			repo: REPO,
			root: ROOT,
		});
		expect(swapped.sig).not.toBe(withSkips.sig);
	});

	test("carries the size and the directory, so an unpruned board says so", () => {
		const view = buildView({ cards: [], now: NOW, bytes: 6_144, where: WHERE, repo: REPO, root: ROOT });
		expect(view.bytes).toBe(6_144);
		expect(view.where).toBe(WHERE);
	});

	test("carries the bus's sessions, marks the serving one, and states each liveness", () => {
		const view = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
			roster: [
				namedRow("s-core", "billing-core", NOW - 1_000, 2),
				namedRow("s-lead", "billing-lead", NOW, 0),
				namedRow("s-old", "ops-helper", NOW - 20 * 60_000, 0, "print"),
			],
		});
		// `working` and `lead` are asserted where they are decided; this row holds who, how, and what they carry.
		expect(view.teammates?.map((mate) => [mate.label, mate.state, mate.mail])).toEqual([
			["billing-core", "live", 2],
			["billing-lead", "live", 0],
			["ops-helper", "quiet", 0],
		]);
	});

	test("carries whether a teammate is listening, and leaves it out when the record does not say", () => {
		const view = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
			roster: [
				{
					id: "s-core",
					label: "billing-core",
					mode: "tui",
					lastSeen: NOW,
					mail: 0,
					watching: { armed: true, wake: false },
				},
				{
					id: "s-web",
					label: "billing-web",
					mode: "tui",
					lastSeen: NOW,
					mail: 0,
					watching: { armed: false, wake: false },
				},
				namedRow("s-old", "ops-helper", NOW, 0),
			],
		});
		expect(view.teammates?.map((mate) => mate.listening)).toEqual([true, false, undefined]);
	});

	test("marks the seat's row from the lease's holder id, never from a name a session wears", () => {
		// The mark follows the role: an id is what a lease records, so a rename or a handover moves
		// the mark with no write, and a session wearing the holder's name is not the holder.
		const view = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
			seat: "s-lead",
			roster: [namedRow("s-lead", "team-lead", NOW, 0), namedRow("s-other", "team-lead", NOW, 0)],
		});
		expect(view.teammates?.map((mate) => [mate.label, mate.id, mate.lead])).toEqual([
			["team-lead", "s-lead", true],
			["team-lead", "s-other", undefined],
		]);
	});

	test("marks no row when nobody holds the seat", () => {
		const view = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
			roster: [namedRow("s-lead", "team-lead", NOW, 0)],
		});
		expect(view.teammates?.map((mate) => mate.lead)).toEqual([undefined]);
	});

	test("leaves the roster out when there is no bus, which is not the same as an empty one", () => {
		const absent = buildView({ cards: [], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT });
		expect(absent.teammates).toBeUndefined();
		const empty = buildView({
			cards: [],
			now: NOW,
			bytes: 0,
			where: WHERE,
			repo: REPO,
			root: ROOT,
			roster: [],
		});
		expect(empty.teammates).toEqual([]);
		// A bus appearing is news, so the two must not share a signature and leave the page unframed.
		expect(absent.sig).not.toBe(empty.sig);
	});

	test("an empty board is five empty lanes", () => {
		const view = buildView({ cards: [], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT });
		expect([view.lanes.map((lane) => lane.cards), view.total]).toEqual([[[], [], [], [], []], 0]);
	});
});
