/**
 * The Team tab as a mission control: what the snapshot gives it, and what it must never say.
 *
 * Two halves, because the tab is built in two places. The snapshot's four new facts — a
 * waiting queue with each recipient's state, a derived activity rail, a turn, and the
 * configured lead — are decided server-side in `lib/record/workflow/view.ts`, and `buildView` is what
 * these cases call. The tab itself is a string of client source no compiler sees, so its
 * contracts are held against `BOARD_CLIENT_JS` and `BOARD_CSS` the way `pages.test.ts` holds
 * the document: a fact the design promises has a line that draws it, and a fact it refuses
 * has none.
 *
 * The browser suite proves what a reader can *do*; this proves what the page is allowed to
 * say, which is where a dashboard usually goes wrong — a percentage nobody measured, a state
 * carried by a colour alone, a row a pointer is needed to understand.
 */

import { describe, expect, test } from "bun:test";
import { MAIL_LIMIT } from "../card/view.ts";
import { WEB_COMPONENTS_CSS } from "@gavin-hu/pi-bytefly/lib/surface/web/components.ts";
import { buildView } from "../card/view.ts";
import { ownRules, boardDocument as pageOf } from "../../../../../test/helpers/board-document.ts";
import { boardCard as cardFixture } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { named } from "../../../../../test/helpers/team-names.ts";
import { BOARD_CLIENT_JS } from "./client.ts";
import { BOARD_CLASS } from "./names.ts";
import { BOARD_CSS } from "./styles.ts";

const NOW = 5_000;
const WHERE = "~/.pi/agent/board/8872d3adda0e";
const REPO = "my-pi-agent";
const ROOT = "/Users/someone/my-pi-agent";

/** The snapshot as the page gets it, with only the facts a case is about changed. */
function view(over: Partial<Parameters<typeof buildView>[0]> = {}) {
	return buildView({ cards: [], now: NOW, bytes: 0, where: WHERE, repo: REPO, root: ROOT, ...over });
}

describe("the snapshot the mission control reads", () => {
	test("marks the lead from the lease's holder, not from the seat a session holds", () => {
		const rows = [
			{ id: "s-core", label: "billing-core", mode: "tui" as const, lastSeen: NOW, mail: 0 },
			{ id: "s-lead", label: "team-lead", mode: "tui" as const, lastSeen: NOW, mail: 0 },
		];
		const marked = view({ seat: "s-lead", roster: rows.map((row) => ({ ...row, details: named(row.label) })) });
		expect(marked.teammates?.map((mate) => [mate.label, mate.lead === true])).toEqual([
			["billing-core", false],
			["team-lead", true],
		]);
		// A board nobody holds marks nobody: guessing the serving seat would point the tab at a row
		// the gates would refuse after a handover.
		expect(view({ roster: [] }).teammates).toEqual([]);
	});

	test("says a session is working only while its turn's stamp has a fresh heartbeat", () => {
		const working = view({
			roster: [
				{ id: "s-a", label: "a-live-turn", mode: "tui", lastSeen: NOW, mail: 0, turnAt: NOW },
				{ id: "s-b", label: "b-live-idle", mode: "tui", lastSeen: NOW, mail: 0 },
				// A crash mid-run leaves the stamp behind; the heartbeat is what decides.
				{
					id: "s-c",
					label: "c-quiet-turn",
					mode: "tui",
					lastSeen: NOW - 20 * 60_000,
					mail: 0,
					turnAt: NOW - 20 * 60_000,
				},
			],
		});
		expect(working.teammates?.map((mate) => [mate.label, mate.state, mate.working === true])).toEqual([
			["a-live-turn", "live", true],
			["b-live-idle", "live", false],
			["c-quiet-turn", "quiet", false],
		]);
	});

	test("carries the mail, each end resolved against the same roster", () => {
		const core = { id: "s-core", label: "billing-core" };
		const old = { id: "s-old", label: "ops-helper" };
		const mail = (id: string, kind: "handoff" | "event" | "ask", to: Array<{ id: string; label: string }>) => ({
			id,
			from: "s-lead",
			fromLabel: "team-lead",
			kind,
			to,
			text: "take it",
			at: NOW,
		});
		const waiting = [
			mail("m-1", "handoff", [core]),
			mail("m-2", "event", [core, old]),
			mail("m-3", "ask", [core, old]),
		];
		const roster = [
			{ ...core, mode: "tui", lastSeen: NOW, mail: 2 },
			{ ...old, mode: "tui", lastSeen: NOW - 20 * 60_000, mail: 1 },
		];
		const desk = view({ queue: { messages: waiting, replies: new Set<string>() }, roster });
		// The desk lists what arrived, newest first: news is a row here, and what it owes is a chip on it.
		expect(desk.mail.items.map((message) => [message.id, message.owed])).toEqual([
			["m-3", "answer"],
			["m-2", "read"],
			["m-1", "start"],
		]);
		expect(desk.mail.items[0]?.to).toEqual([
			{ id: "s-core", label: "billing-core", state: "live" },
			{ id: "s-old", label: "ops-helper", state: "quiet" },
		]);
		// The sender is a row of its own, so a desk can say whether the asker is still here.
		expect(desk.mail.items[0]?.from).toEqual({ id: "s-lead", label: "team-lead", state: "absent" });
	});

	test("counts what its cap left out, and calls mail nobody answers for nobody's", () => {
		// A handoff to an id the roster does not know is nobody's to take, so the row is a clearing job.
		const pruned = [{ id: "s-pruned", label: "ops-helper" }];
		const debts = Array.from({ length: MAIL_LIMIT + 9 }, (_, index) => ({
			id: `m-${String(index).padStart(3, "0")}`,
			from: "s-lead",
			fromLabel: "team-lead",
			kind: "handoff" as const,
			to: pruned,
			text: "take it",
			at: NOW - index,
		}));
		const roster = [{ id: "s-core", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 0 }];
		const capped = view({ queue: { messages: debts, replies: new Set<string>() }, roster });
		expect(capped.mail.items).toHaveLength(MAIL_LIMIT);
		expect(capped.mail.remaining).toBe(9);
		// Newest first: the row the cap kept is the one that just landed, and every one of them owes nobody.
		expect(capped.mail.items[0]?.id).toBe(`m-${String(debts.length - 1).padStart(3, "0")}`);
		expect(capped.mail.items[0]?.owed).toBe("nobody");
	});

	test("a recipient's id decides its state, so a label a later session took does not answer for it", () => {
		// The bug exactly: this mail sits in the inbox of a record the bus pruned, while a live
		// session now wears the same name. Answering by label lends the dead inbox the live peer.
		const orphan = {
			id: "m-orphan",
			from: "s-lead",
			fromLabel: "team-lead",
			kind: "handoff" as const,
			to: [{ id: "s-gone", label: "billing-core" }],
			text: "take it",
			at: NOW,
		};
		const reused = view({
			queue: { messages: [orphan], replies: new Set<string>() },
			roster: [{ id: "s-new", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 0 }],
		});
		expect(reused.mail.items[0]?.to).toEqual([{ id: "s-gone", label: "billing-core", state: "absent" }]);
		// The id that does have a record still answers, so the fix is the lookup and not a silence.
		const held = view({
			queue: { messages: [{ ...orphan, to: [{ id: "s-new", label: "billing-core" }] }], replies: new Set<string>() },
			roster: [{ id: "s-new", label: "billing-core", mode: "tui", lastSeen: NOW, mail: 1 }],
		});
		expect(held.mail.items[0]?.to).toEqual([{ id: "s-new", label: "billing-core", state: "live" }]);
	});

	test("a debt landing or being answered moves the frame, because no card did", () => {
		const handoff = {
			id: "m-1",
			from: "s",
			fromLabel: "s",
			kind: "handoff" as const,
			to: [{ id: "s-me", label: "me" }],
			text: "take it",
			at: NOW,
		};
		const ask = { ...handoff, id: "m-2", kind: "ask" as const, key: "a1", text: "which lane?" };
		const roster = [{ id: "s-me", label: "me", mode: "tui", lastSeen: NOW, mail: 0 }];
		const none = view({ roster });
		expect(none.mail).toEqual({ items: [], remaining: 0, unheld: 0 });
		expect(view({ queue: { messages: [handoff], replies: new Set<string>() }, roster }).sig).not.toBe(none.sig);
		// A reply naming the ask settles it, so what the row owes leaves — and the message itself stays a row.
		const answered = view({ queue: { messages: [ask], replies: new Set(["a1"]) }, roster });
		expect(view({ queue: { messages: [ask], replies: new Set<string>() }, roster }).sig).not.toBe(answered.sig);
		expect(answered.mail.items[0]?.owed).toBe("read");
	});

	test("reads the recent rail off the cards it already drew, capped and counted", () => {
		const notes = Array.from({ length: 12 }, (_, index) => ({ by: "team-lead", at: NOW - index, text: `n${index}` }));
		const rail = view({ cards: [cardFixture("7", { title: "seven", createdAt: NOW, updatedAt: NOW, notes })] });
		expect(rail.activity.events).toHaveLength(10);
		expect(rail.activity.dropped).toBe(2);
		expect(rail.activity.events[0]?.card).toBe("7");
	});
});

describe("the mission control's contracts", () => {
	test("pins the lead first, in the column's own order", () => {
		// The lead outranks the sort whatever its state: a `gone` lead is the row the gates still
		// answer, and a column that let a working peer outrank it points away from that row.
		expect(BOARD_CLIENT_JS).toContain("if (agent.lead) return -1;");
		for (const state of ["live", "gone", "quiet"]) {
			expect(BOARD_CLIENT_JS).toContain(`if (agent.state === "${state}") return`);
		}
		// A lead's card counts the queue, so the eye that starts top-left lands on the reason to
		// look right.
		expect(BOARD_CLIENT_JS).toContain("agent.lead && needs > 0");
		expect(BOARD_CLIENT_JS).toContain('needs + " needs you"');
	});

	test("counts each column itself, a zero included, and never a share of a filtered total", () => {
		expect(BOARD_CLIENT_JS).toContain('board.captionOf("Agents"');
		expect(BOARD_CLIENT_JS).toContain('board.captionOf("Agents"');
		// The asks' head is the reader's: the seat's session reads "Needs you", every other "Waiting".
		expect(BOARD_CLIENT_JS).toContain('mine ? "Needs you" : "Waiting"');
		expect(BOARD_CLIENT_JS).toContain('paneHead("mails", shown.length, scope.id === ALL ? items.length + remaining');
		// A caption is a count, not a share — except a filtered column, whose head names what it
		// hid ("0 of 6 asks") because the rows it would have counted are the ones missing.
		expect(BOARD_CLIENT_JS).toContain("board.captionOf = function (text, count, noun, total)");
		expect(BOARD_CLIENT_JS).toContain('filtered ? count + "/" + total : String(count)');
		// A zero is drawn: an empty lane, an empty pane, and an empty column all say 0.
		expect(BOARD_CLIENT_JS).toContain('slot.appendChild(el("p", N.teamEmpty');
	});

	test("gives every state a word beside its dot, never a colour alone", () => {
		expect(BOARD_CLIENT_JS).toContain('live: "free"');
		expect(BOARD_CLIENT_JS).toContain('absent: "no record"');
		expect(BOARD_CLIENT_JS).toContain("if (row.working)");
		// A quiet session's pill carries the age a lead needs to decide whether to reclaim — the group
		expect(BOARD_CLIENT_JS).toContain("board.stamp(said.at, undefined, true)");
		expect(BOARD_CLIENT_JS).toContain('setAttribute("data-at-label", said.wording)');
		expect(BOARD_CLIENT_JS).toContain('wording: "quiet {age}"');
		expect(BOARD_CLIENT_JS).toContain("board.speak(pill)");
		// The dot is coloured by the state, and a state with no record is a hollow ring.
		for (const state of ["live", "quiet", "gone"]) {
			expect(BOARD_CSS).toContain(`.board-dot[data-state="${state}"]{background:var(`);
		}
		expect(BOARD_CSS).toContain('.board-dot[data-state="absent"],.board-dot[data-state="unknown"]');
	});

	test("draws every ask in one list, and folds a long one", () => {
		// A mission is the board's own card, so it opens the record the way the board's face does.
		expect(BOARD_CLIENT_JS).toContain("return board.cardNode(card);");
		// Membership is a capability rule: the four moves nobody else can finish, and no band to file
		// them under — the five kinds that owe an owner are the lanes' facts, not the seat's queue.
		expect(BOARD_CLIENT_JS).not.toContain("var BANDS =");
		expect(BOARD_CLIENT_JS).not.toContain("BANDS.of[");
		for (const kind of ['"gone"', '"untold"', '"approval"', '"untouched"']) {
			expect(BOARD_CLIENT_JS).toContain(kind);
		}
		for (const gone of ['"blocked"', '"unplanned"', '"unassigned"']) {
			expect(BOARD_CLIENT_JS).not.toContain(gone + ");");
		}
		// The one judgement the page makes for itself is gated on the holder's own state: silence is
		// not enough while the bus can say the holder is inside a turn.
		expect(BOARD_CLIENT_JS).toContain("round.untouched.filter(function (card) { return !holderBusy(view, card); })");
		expect(BOARD_CLIENT_JS).toContain("row.working === true");
		// The list is folded, never cut: five rows, and one control that draws the rest.
		expect(BOARD_CLIENT_JS).toContain("var shown = folded ? entries.slice(0, board.foldAt.queue) : entries;");
		expect(BOARD_CLIENT_JS).toContain('more.setAttribute("data-fold", ASKS);');
		expect(BOARD_CLIENT_JS).toContain("board.toggleFold(ASKS);");
		// A disclosure owes both halves: whether the rows are open, and which list it opens.
		expect(BOARD_CLIENT_JS).toContain('more.setAttribute("aria-expanded", String(!folded));');
		expect(BOARD_CLIENT_JS).toContain('more.setAttribute("aria-controls", ASKS_ID);');
		expect(BOARD_CLIENT_JS).toContain("list.id = ASKS_ID;");
		// The fold is the page's one map, and the signature knows it: a fold the frame missed would
		// open without a repaint and close the same way.
		expect(BOARD_CLIENT_JS).toContain('folded ? "folded" : "open"');
		// No head under the column's: the caption counts the list, and the pill says which move.
		expect(BOARD_CLIENT_JS).not.toContain('var head = el("h4", "bf-lane__head");');
		// The rows are the kit's list, so the column has one way of holding rows together.
		expect(BOARD_CLIENT_JS).toContain('var list = el("ol", N.laneList);');
		// The reason is printed on every row rather than left to a hover, and the control that opens
		// the card is described by that row's own sentence: no band head carries it, so no row
		// points at one.
		expect(BOARD_CLIENT_JS).toContain("meta.appendChild(document.createTextNode(why));");
		expect(BOARD_CLIENT_JS).toContain('title.setAttribute("aria-describedby", meta.id);');
		expect(BOARD_CLIENT_JS).not.toContain('"team-said-");');
		// The caption is a count alone: the tab strip is the way to the whole board, so the
		// column carries no second door for a heading to be a control.
		expect(BOARD_CLIENT_JS).not.toContain("board-team__door");
	});

	test("counts the board's half from the lanes it draws, and keeps a big pool to one line", () => {
		// The board's half is the lanes themselves now: the asks' column stopped drawing a second copy of
		// the cards (#1689), so what is left to count here is the pool's own limit.
		expect(BOARD_CLIENT_JS).toContain('var LANES = ["blocked", "execute", "plan", "backlog"];');
		// Past the pool's limit the lane is a head, a count and a door: four arbitrary cards out of
		// two hundred would be noise dressed as information.
		expect(BOARD_CLIENT_JS).toContain("var POOL = 12;");
		expect(BOARD_CLIENT_JS).toContain('lane.key === "backlog" && cards.length > POOL');
		// An empty lane keeps its head and drops its sentence while another lane has cards.
		expect(BOARD_CLIENT_JS).toContain("if (sayEmpty) section.appendChild(");
	});

	test("says an empty lane, an empty list, and an empty board in words", () => {
		expect(BOARD_CLIENT_JS).toContain('section.appendChild(el("p", "bf-lane__empty", lane.empty))');
		// One sentence for the desk, when the bus has nothing on it at all: no rows and no count to read.
		expect(BOARD_CLIENT_JS).toContain("no mail yet: nothing is waiting, and nothing has been said");
		expect(BOARD_CLIENT_JS).toContain('el("p", N.teamEmpty');
	});

	test("names a mail row's recipient, and draws a broadcast once", () => {
		// The row is read by the team's word and the address rides on the hover, because the inbox holds
		// the address a peer sends to; the sender is resolved the same way.
		expect(BOARD_CLIENT_JS).toContain("names.push(board.addressed(view, to[i]));");
		expect(BOARD_CLIENT_JS).toContain("board.nameOf(view, person)");
		expect(BOARD_CLIENT_JS).toContain('el("span", N.mailName, "all (" + to.length + ")")');
		// The worst state among the recipients is the one the row wears, and its name is on the hover.
		expect(BOARD_CLIENT_JS).toContain("STATE_RANK[state] &lt; STATE_RANK[worst]".replace("&lt;", "<"));
		// A row says what is owed, in the clause the kind used to spell, and a message that owes nothing
		// wears no chip at all.
		expect(BOARD_CLIENT_JS).toContain('chipNode({ label: DEBT_WORD[message.owed] || message.owed, tone: "muted" })');
		expect(BOARD_CLIENT_JS).toContain('if (message.owed !== "read")');
		expect(BOARD_CLIENT_JS).toContain('nobody: "nobody to read"');
	});

	test("names the unit each mail number counts, so the cards cannot be added up into the queue", () => {
		// A chip counts the files one inbox holds — the count `team status` prints — while the
		// queue counts one row per send, however many inboxes it reached. Neither number moves; the
		// words name their unit, because the arithmetic a reader does across the cards is the one
		// thing this page never draws.
		expect(BOARD_CLIENT_JS).toContain('plural(agent.mail, "unread file") + " in its inbox"');
		expect(BOARD_CLIENT_JS).not.toContain('plural(agent.mail, "message")');
		// The desk's caption names its own unit and the count it left out, and the list's hover says one
		// row is one send — the arithmetic a reader does across the cards is the one thing never drawn.
		expect(BOARD_CLIENT_JS).toContain('paneHead("mails", shown.length, scope.id === ALL ? items.length + remaining');
		expect(BOARD_CLIENT_JS).toContain('plural(remaining, "older message")');
		// The chip itself keeps the column's own word: the unit is the hover, not a second label.
		expect(BOARD_CLIENT_JS).toContain('plural(agent.mail, "mail")');
	});

	test("draws no percentage, because the record measures no progress", () => {
		// A bar is identity and a count is a count: the tab has no meter for the board's work.
		// The Board tab's done meter is the header's own (#422), and this tab adds none.
		expect(BOARD_CSS).not.toContain("board-team__progress");
		expect(BOARD_CSS).not.toContain("board-team__meter");
		expect(BOARD_CLIENT_JS).not.toContain("team-progress");
	});

	test("names the filter's one subject, because it narrows cards", () => {
		// A query empties the lanes of cards that match nothing, so the box says what it reads: the band's
		// asks and the mail queue stand still.
		expect(pageOf("works")).toContain('placeholder="a title, a note, an owner, or #12"');
		expect(pageOf("works")).toContain('id="board-filter-title">Filter the cards, or jump to one');
		expect(BOARD_CLIENT_JS).not.toContain("function mailMatches");
		expect(BOARD_CLIENT_JS).not.toContain("agent.label.toLowerCase()");
	});

	test("walks the cards with j/k, and leaves an ask row out of the walk", () => {
		// One selector for everything the walk counts, so `j` and the dialog's "n of m" agree about
		// what a card on this page is — and an ask row is not one: it is a line about a card, which
		// the lanes already draw, so counting it made one card two stops.
		expect(BOARD_CLIENT_JS).toContain('var nodes = document.querySelectorAll(".board-row");');
		expect(BOARD_CLIENT_JS).not.toContain('querySelectorAll(".board-row, .board-queue__row")');
		// What a click opens is still whichever of the two the reader hit, and both carry the title
		// control the walk lands on.
		expect(BOARD_CLIENT_JS).toContain('here.closest(".board-row, .board-queue__row")');
		expect(BOARD_CLIENT_JS).toContain('.querySelector(".bf-row__title")');
	});

	test("draws three hosts on one page scroll, and no grid to lay them out", () => {
		// The members' column, the asks and the mail were one grid inside one tab until #1689; they are
		// three hosts now, each in the place it belongs, so the grid is gone and nothing re-declares it.
		expect(BOARD_CSS).not.toContain(".board-team__grid{");
		// The hosts wear the team's own scope, because the caption, the row and the paper rules are written
		// once against `.board-team` and a host outside it loses the head's rule and takes the kit's.
		for (const host of [".board-band", "#board-fleet"]) expect(BOARD_CSS, host).toContain(host);
		// The kit's class vocabulary is still the only one it wears, and every name it declares is drawn.
		for (const name of Object.values(BOARD_CLASS).filter((value) => value.startsWith("board-team"))) {
			expect(BOARD_CSS, name).toContain(`.${name}`);
		}
		// A caption sticks; a lane's head does not, because the page has one scroll box and the
		// column captions are its only landmarks.
		expect(ownRules()).toMatch(/\.board-team \.bf-section__cap\{[^}]*position:sticky/);
	});

	test("draws the counting pill in tabular figures, so two columns' numbers line up", () => {
		// One rule, in the kit: every section cap counts in tabular figures.
		expect(WEB_COMPONENTS_CSS).toMatch(/\.bf-section__count\{[^}]*font-variant-numeric:tabular-nums/);
	});

	test("caps the desk at the snapshot's own limit, so the two cannot disagree", () => {
		// The page draws what it was given: the cap is MAIL_LIMIT in the reader, and the desk never
		// slices again — a second slice would hide a row the signature still counted.
		expect(MAIL_LIMIT).toBe(40);
		expect(BOARD_CLIENT_JS).not.toContain("view.mail.items.slice");
		// What the cap left out is drawn, not dropped: a deep inbox says 40/52 rather than reading like
		// a quiet desk.
		expect(BOARD_CLIENT_JS).toContain("items.length + remaining");
	});

	test("says a mission line's lane in its word, not in a bar before it", () => {
		// The lane word sits beside the number, so a 2px rule in the lane's colour said one fact
		// twice — and inside a card the paper is what carries the lane.
		expect(BOARD_CLIENT_JS).not.toContain("missionBar");
		expect(BOARD_CLIENT_JS).not.toContain("board-team__bar");
		expect(Object.values(BOARD_CLASS)).not.toContain("board-team__bar");
		expect(BOARD_CSS).not.toContain(".board-team__bar");
		// The empty line stands where a mission line's number stands: with no bar to clear, its
		// own text edge is the alignment, so nothing reserves the bar's width any more.
		expect(ownRules()).not.toMatch(/\.board-team__none\{[^}]*padding-left/);
		// And the three facts a mission line draws are still drawn, in order.
		expect(BOARD_CLIENT_JS).toContain('el("span", N.missionRef, "#" + card.id)');
		expect(BOARD_CLIENT_JS).toContain("N.missionLane, laneWord(card.lane)");
	});
});
