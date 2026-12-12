/**
 * The board's row grammar: the session line, its summary, and the focus block.
 *
 * Split out of `session-list.test.ts` when that suite reached the 400-line bar with the board's
 * fourth tab and its removals: the grammar is what both the board and the `session` tool's
 * transcript block draw, and it is tested without a screen.
 *
 * Peer-authored text reaches both surfaces, so the suite pins the shape a reader sees and that a
 * newline or an escape sequence in a label or a path cannot forge a row or reach the terminal.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../../test/helpers/fakes.ts";
import { busBoard, busSession, busStatus } from "../../../../../../test/helpers/fixtures/session-bus.ts";
import { sessionDetailBlock, sessionRowLine, sessionRows, summaryCells } from "../rows.ts";

describe("session rows", () => {
	test("this session leads, peers follow by label, each with its claims", () => {
		const rows = sessionRows(busBoard());
		expect(rows.map((row) => row.session.label)).toEqual(["frontend", "backend", "verify-billing"]);
		expect(rows[0]?.self).toBe(true);
		expect(rows[1]?.claims.map((item) => item.path)).toEqual(["src/api", "src/api/routes.ts"]);
		expect(sessionRows(undefined)).toEqual([]);
	});

	test("draws the label, the you tag, and the counts in width", () => {
		const rows = sessionRows(busBoard());
		const self = rows[0];
		if (!self) throw new Error("no self row");
		const peer = rows[1];
		if (!peer) throw new Error("no peer row");
		const selfLine = sessionRowLine(self, fakeTheme, 80);
		expect(selfLine).toContain("frontend · you");
		// Nothing to say is said as nothing: a row of healthy peers is not a column of `0 unread`.
		expect(selfLine).not.toContain("unread");
		const peerLine = sessionRowLine(peer, fakeTheme, 80);
		expect(peerLine).toContain("3 unread");
		// The claims are rows under this one, so the row does not count them: a number repeating the
		// line beneath it is the kind of fact the board used to keep in two places.
		expect(peerLine).not.toContain("claims");
		for (const line of [sessionRowLine(self, fakeTheme, 40), sessionRowLine(peer, fakeTheme, 40)]) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(40);
		}
	});

	test("neutralizes a peer label with an escape sequence or a newline", () => {
		const rows = sessionRows(busStatus([busSession({ id: "s1", label: "front\u001b[31m\nend" })]));
		const [row] = rows;
		if (!row) throw new Error("no row");
		const line = sessionRowLine(row, fakeTheme, 80);
		expect(line).not.toContain("\u001b");
		expect(line).not.toContain("\n");
	});

	test("summarizes sessions, this session's unread, claims, and the watch", () => {
		const rows = sessionRows(busBoard());
		expect(summaryCells(fakeTheme, rows, undefined).join(" · ")).toContain("3 sessions");
		expect(summaryCells(fakeTheme, rows, undefined).join(" · ")).toContain("2 claims");
		// The word means this session's inbox — the same mail `team read` marks told — so a peer's
		// three unread are its own row's, not this number's.
		expect(summaryCells(fakeTheme, rows, undefined).join(" · ")).not.toContain("unread");
		const mine = sessionRows(busStatus([busSession({ id: "abcdef123456", label: "frontend", unread: 2 })]));
		expect(summaryCells(fakeTheme, mine, undefined).join(" · ")).toContain("2 unread");
		// One chip, one spelling: the summary and the board's chip print the same words.
		expect(summaryCells(fakeTheme, rows, { armed: true, wake: false }).join(" · ")).toContain("you: watch on");
		expect(summaryCells(fakeTheme, rows, { armed: true, wake: true }).join(" · ")).toContain("you: watch wake");
		const single = sessionRows(busStatus([busSession({ id: "s1", label: "solo" })]));
		expect(summaryCells(fakeTheme, single, undefined).join(" · ")).toBe("1 session");
		// Zero is not a count: a bar of `0 sessions · 0 claims` says nothing the empty state does not.
		expect(summaryCells(fakeTheme, [], undefined)).toEqual([]);
	});

	test("a dead session is counted and rowed as gone, not as a quiet teammate", () => {
		const rows = sessionRows(
			busStatus([
				busSession({ id: "s1", label: "mine" }),
				busSession({ id: "s2", label: "crashed", unread: 0, state: "gone" }),
			]),
		);
		// The summary leads with it: a crash is the one cell a lead must not scan past.
		expect(summaryCells(fakeTheme, rows, undefined).join(" · ")).toContain("1 gone");
		const crashed = rows.find((row) => row.session.id === "s2");
		if (!crashed) throw new Error("no row");
		// The mark sits beside the count rather than in its place: a dead peer's unread mail is still
		// mail this reader has to deal with, and it was invisible while `gone` stood where it goes — and
		// a record with none says nothing rather than `0 unread`.
		const line = sessionRowLine(crashed, fakeTheme, 80);
		expect(line).toContain("gone");
		expect(line).not.toContain("unread");
		expect(sessionDetailBlock(crashed, 12_000).join("\n")).toContain("process gone");
		// No door is named: a name dies with its row since #1099, and the prune takes a dead record's row
		// by itself — so the block states the problem rather than a verb that no longer exists.
		expect(sessionDetailBlock(crashed, 12_000).join("\n")).not.toContain("forget");
	});

	test("the focus block is the cwd and the record's facts, and no claim paths", () => {
		const rows = sessionRows(busBoard());
		const block = sessionDetailBlock(rows[1] as never, 12_000);
		expect(block[0]).toBe("cwd: /repo/frontend");
		expect(block[1]).toContain("mode: tui");
		// An age comes from the one helper, so a two-second-old heartbeat reads in words rather than
		// in a duration: `formatAge` calls anything inside 45 seconds `now`.
		expect(block[1]).toContain("last: just now");
		// The claims are the pane's to list; the facts line says how many there are.
		expect(block[1]).toContain("mail: 3 unread · 2 claims");
		expect(block.join("\n")).not.toContain("src/api");
		expect(block).toHaveLength(2);
	});
});
