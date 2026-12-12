/**
 * What a record says, on every surface that draws it.
 *
 * The board's rows, the `session` tool's expanded block and the detail pane used to describe one
 * record three ways: the rows dropped the mark the text listing prints, the pane printed three
 * facts, and a claim-less session's pane read `Nothing to show.` beside a record with plenty to
 * say. These cases hold the one owner — `sessionFacts` for the facts, `peerMark` for the mark — and
 * the sentence the whole card turns on: the mark a row prints is the mark `formatStatus` prints.
 *
 * A suite of its own because `view/session-list.test.ts` has to stay under the 400-line bar, and
 * these are about the record rather than about the screen's keys and panes.
 */

import { describe, expect, test } from "bun:test";
import { fakeTheme } from "../../../../../../test/helpers/fakes.ts";
import { busClaim, busSession, busStatus } from "../../../../../../test/helpers/fixtures/session-bus.ts";
import { formatStatus, presenceWord } from "../format.ts";
import { shortId } from "../protocol.ts";
import {
	markOf,
	nextWatchMode,
	sessionDetailBlock,
	sessionFacts,
	sessionRowLine,
	sessionRows,
	watchWords,
} from "../rows.ts";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The board read: this session joined, and one peer beside it. */
function board(peer: ReturnType<typeof busSession>) {
	return busStatus([busSession(), peer], [busClaim({ path: "src/api", owner: peer.id, ownerLabel: peer.label })]);
}

/** The peer's row, which is the one every case here is about. */
function peerRow(peer: ReturnType<typeof busSession>) {
	const row = sessionRows(board(peer)).find((candidate) => !candidate.self);
	if (!row) throw new Error("the peer's row was not drawn");
	return row;
}

describe("the facts a record says", () => {
	test("names its state, its watch, both clocks, what it runs under, and what it holds", () => {
		const peer = busSession({
			label: "backend",
			id: "fedcba654321",
			unread: 3,
			startedAt: NOW - 2 * HOUR,
			lastSeen: NOW - 3 * MINUTE,
			watching: { armed: true, wake: false },
		});
		expect(sessionFacts(peerRow(peer), NOW)).toEqual([
			{ label: "state", value: "live" },
			{ label: "watch", value: "watch on" },
			{ label: "mail", value: "3 unread · 1 claim" },
			{ label: "up", value: "2h" },
			{ label: "last", value: "3m ago" },
			{ label: "mode", value: `tui · ${shortId("fedcba654321")}` },
		]);
	});

	test("says a gone process in the state, and never loses the watch", () => {
		const peer = busSession({ label: "backend", id: "fedcba654321", state: "gone", unread: 2 });
		const facts = sessionFacts(peerRow(peer), NOW);
		// One word for the state the row marks, and `process gone` stays: the pane is where a reader
		// finds out the process is dead and what to do about it.
		expect(facts[0]).toEqual({ label: "state", value: "gone · process gone" });
		// No `watching` on the record is a fact too — an older record, not a session that stopped
		// listening — and the two must not read the same.
		expect(facts[1]).toEqual({ label: "watch", value: "not recorded" });
	});

	test("reads the watch as the four things it can be", () => {
		expect(watchWords(undefined)).toBe("not recorded");
		expect(watchWords({ armed: false, wake: false })).toBe("not listening");
		expect(watchWords({ armed: true, wake: false })).toBe("watch on");
		expect(watchWords({ armed: true, wake: true })).toBe("watch wake");
	});

	test("switches the listen mode off and on, and never into wake", () => {
		// The board's `w` is the one surface that sets this, and it is a switch, not a dial: `wake` is
		// what a join asks for, so a key pressed to go quiet cannot walk into the loudest mode on the
		// next press — and one press always leaves a person quieter than before.
		expect(nextWatchMode(undefined)).toBe("on");
		expect(nextWatchMode({ armed: false, wake: false })).toBe("on");
		expect(nextWatchMode({ armed: true, wake: false })).toBe("off");
		expect(nextWatchMode({ armed: true, wake: true })).toBe("off");
	});
});

describe("the mark a record earns", () => {
	test("is the roster's, and the row and the text listing print the same one", () => {
		const cases = [
			{ name: "listening" as const, peer: busSession({ label: "backend", id: "fedcba654321" }) },
			{
				name: "not listening" as const,
				peer: busSession({ label: "backend", id: "fedcba654321", watching: { armed: false, wake: false } }),
			},
			{ name: "gone" as const, peer: busSession({ label: "backend", id: "fedcba654321", state: "gone", unread: 2 }) },
		];
		for (const { name, peer } of cases) {
			const row = peerRow(peer);
			const rowLine = sessionRowLine(row, fakeTheme, 80);
			const listing = formatStatus(board(peer), NOW)
				.split("\n")
				.filter((line) => line.includes("backend"))
				.join("\n");
			const mark = markOf(row.session);
			expect(mark, name).toBe(name === "listening" ? undefined : name);
			if (mark === undefined) {
				// Nothing to print: a healthy peer draws no mark on either surface.
				expect(rowLine, name).not.toContain("not listening");
				expect(listing, name).not.toContain("not listening");
				continue;
			}
			expect(rowLine, name).toContain(mark);
			expect(listing, name).toContain(mark);
		}
	});

	test("says working in the slot the marks use, and only beside a fresh heartbeat", () => {
		const working = busSession({ label: "backend", id: "fedcba654321", turnAt: NOW - 1_000 });
		expect(markOf(peerRow(working).session)).toBe("working");
		// Both surfaces say it, and the row says nothing else about a peer that is simply there.
		expect(sessionRowLine(peerRow(working), fakeTheme, 80)).toContain("working");
		expect(formatStatus(board(working), NOW)).toContain("backend");
		expect(
			formatStatus(board(working), NOW)
				.split("\n")
				.filter((line) => line.includes("backend"))
				.join("\n"),
		).toContain("working");
		// The stamp a crashed session left behind is not a turn anyone is in.
		const quiet = busSession({ label: "backend", id: "fedcba654321", state: "quiet", turnAt: NOW - 1_000 });
		expect(markOf(peerRow(quiet).session)).toBeUndefined();
	});

	test("counts the answers a peer owes beside the mail it is owed", () => {
		const peer = busSession({ label: "backend", id: "fedcba654321", unread: 2 });
		const line = sessionRowLine(peerRow({ ...peer, owed: 2 }), fakeTheme, 80);
		// The two directions of one debt, in the cell that already counts them.
		expect(line).toContain("2 unread");
		expect(line).toContain("2 ask");
		expect(line).not.toContain("1 ask");
		const listing = formatStatus(board({ ...peer, owed: 1 }), NOW)
			.split("\n")
			.filter((entry) => entry.includes("backend"))
			.join("\n");
		expect(listing).toContain("1 ask owed");
	});

	test("sits beside the unread count rather than replacing it", () => {
		const peer = busSession({ label: "backend", id: "fedcba654321", state: "gone", unread: 2 });
		const line = sessionRowLine(peerRow(peer), fakeTheme, 80);
		// The defect the card was opened for: `gone` used to stand where the count belongs, so a dead
		// peer's unread mail was invisible on the board.
		expect(line).toContain("gone");
		expect(line).toContain("2 unread");
		// The claim is a row under the session's own, so the row does not count it: the slot the count
		// used to hold is the unread's, and the mark sits beside both.
		expect(line).not.toContain("claim");
	});
});

describe("the focus block", () => {
	test("is the cwd and the record's facts in one line", () => {
		const peer = busSession({
			label: "backend",
			id: "fedcba654321",
			unread: 3,
			startedAt: NOW - 2 * HOUR,
			lastSeen: NOW - 3 * MINUTE,
		});
		const block = sessionDetailBlock(peerRow(peer), NOW);
		expect(block[0]).toBe("cwd: /repo/frontend");
		expect(block[1]).toContain("state: live");
		expect(block[1]).toContain("last: 3m ago");
		expect(block[1]).toContain("mail: 3 unread · 1 claim");
		// The paths are the pane's: the row counts the claims and this line says how many, which is
		// what keeps the block a line shorter than the row it made room for.
		expect(block.join("\n")).not.toContain("src/api");
		expect(block).toHaveLength(2);
	});

	test("names the stopped process and no door, because a name dies with its row", () => {
		const peer = busSession({ label: "backend", id: "fedcba654321", state: "gone" });
		const block = sessionDetailBlock(peerRow(peer), NOW);
		expect(block[1]).toContain("state: gone · process gone");
		// The prune takes the row and the name with it (#1099), so no verb is offered for a name.
		expect(block).toHaveLength(2);
	});
});

describe("the word a row prints", () => {
	test("says working for a live record inside a turn", () => {
		expect(presenceWord({ state: "live", turnAt: 900 })).toBe("working");
		expect(presenceWord({ state: "live", listening: true, turnAt: 900 })).toBe("working");
	});

	test("reads the stamp only beside a fresh heartbeat, and only when no mark outranks it", () => {
		// A crashed session leaves its stamp behind: a quiet record is not at work, and a dead one is
		// `gone` first. A live peer whose mail waits says that before it says what it is doing.
		expect(presenceWord({ state: "quiet", turnAt: 900 })).toBeUndefined();
		expect(presenceWord({ state: "gone", turnAt: 900 })).toBe("gone");
		expect(presenceWord({ state: "live", listening: false, turnAt: 900 })).toBe("not listening");
	});

	test("says nothing for a record that is simply there, or one that does not say", () => {
		expect(presenceWord({ state: "live" })).toBeUndefined();
		expect(presenceWord({ state: "quiet" })).toBeUndefined();
	});
});
