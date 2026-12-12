/**
 * The `/jobs` words: what a row's trailing cell states, the one tag beside it, the order the list is
 * drawn in, and the facts the focus pane prints.
 *
 * The component that renders them is `view/jobs-screen.test.ts`'s; this is the pure half, and it is
 * its own suite so the screen's stays under the size bar. Records come from the shared job fixture,
 * whose default is a peer's job — every case here that is about this session says so.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme, makeRecordingTheme, paintedRoles } from "../../../../test/helpers/fakes.ts";
import { jobRecord } from "../../../../test/helpers/fixtures/job.ts";
import {
	attentionRank,
	byNeed,
	compareJobs,
	elapsedMs,
	formatJobDetail,
	jobRow,
	shortLabel,
	statusGlyphChar,
	unreported,
	verdictOf,
	waitState,
} from "./format.ts";

/** This suite's own row: the shared fixture's, read as this session's job. */
const mine = (overrides: Parameters<typeof jobRecord>[0] = {}) => jobRecord({ sessionId: "me", ...overrides });

describe("the words a job is drawn with", () => {
	test("status glyphs are one terminal column wide", () => {
		for (const status of ["running", "exited", "killed", "failed", "unknown"] as const) {
			expect(visibleWidth(statusGlyphChar(status))).toBe(1);
		}
	});

	test("elapsed stops at finishedAt", () => {
		expect(elapsedMs(jobRecord({ startedAt: 100, finishedAt: 300 }), 9999)).toBe(200);
	});

	test("shortLabel clips wide characters by display column, not code unit", () => {
		const label = "界".repeat(40); // 80 columns
		expect(visibleWidth(shortLabel(jobRecord({ label })))).toBeLessThanOrEqual(48);
	});

	test("waitState names the cap it asked for and the one it used", () => {
		expect(waitState({ timedOut: false, cancelled: false })).toBe("");
		expect(waitState({ timedOut: true, cancelled: false })).toBe("still running after the timeout");
		expect(waitState({ timedOut: false, cancelled: true })).toBe("wait cancelled; the job is still running");
		expect(waitState({ timedOut: true, cancelled: false, capped: { askedMs: 900_000, usedMs: 600_000 } })).toBe(
			"still running; asked 900000 ms, capped at 600000 ms",
		);
	});
});

describe("the row's trailing cell", () => {
	test("states the clock while a job runs, and its outcome once it settled", () => {
		const running = jobRow(mine({ status: "running", pid: 4242 }), fakeTheme, 70);
		// The clock while it runs — not the outcome, and not the pid, which the pane prints instead.
		expect(running).not.toContain("pid");
		expect(running).not.toContain("exit");
		// The defect this card was opened for: a settled row used to print elapsed time, not the exit.
		expect(jobRow(mine({ status: "failed", exitCode: 1, finishedAt: 1 }), fakeTheme, 70)).toContain("exit 1");
		expect(jobRow(mine({ status: "killed", signal: "SIGTERM" }), fakeTheme, 70)).toContain("SIGTERM");
	});

	test("carries one tag, read from the record: held outranks peer outranks unreported", () => {
		const settled = { status: "failed" as const, exitCode: 1, finishedAt: 1 };
		// The tag is the record's now rather than the caller's option: a row cannot be told it is held when
		// the store says otherwise, and the transcript and the screen read one word for one job.
		expect(jobRow(jobRecord({ ...settled, held: true }), fakeTheme, 70, { me: "me" })).toContain("held");
		expect(jobRow(jobRecord(settled), fakeTheme, 70, { me: "me" })).toContain("peer");
		expect(jobRow(mine(settled), fakeTheme, 70, { me: "me" })).toContain("unreported");
		expect(jobRow(jobRecord({ ...settled, held: true }), fakeTheme, 70, { me: "me" })).not.toContain("peer");
		// With no session to read against, ownership cannot be judged and is not guessed.
		expect(jobRow(jobRecord(settled), fakeTheme, 70)).not.toContain("peer");
	});

	test("keeps each part's ink: the tag warns, the outcome judges, neither borrows the other", () => {
		// The defect this card was opened for: one painted cell, so a held success took `exit 0`'s faint
		// and a held failure took the red of its exit code. A tag is a loss, so it warns whatever the
		// exit code decided, and a peer's row is a fact rather than a loss.
		const theme = makeRecordingTheme();
		const gone = { held: true, sessionId: "gone" };
		jobRow(jobRecord({ status: "exited", exitCode: 0, finishedAt: 1, ...gone }), theme, 80, { me: "me" });
		jobRow(jobRecord({ status: "failed", exitCode: 1, finishedAt: 1, ...gone }), theme, 80, { me: "me" });
		expect(paintedRoles(theme, "held")).toEqual(["warning", "warning"]);
		expect(paintedRoles(theme, "exit 0")).toEqual(["dim"]);
		expect(paintedRoles(theme, "exit 1")).toEqual(["error"]);
		jobRow(jobRecord({ status: "running", sessionId: "peer", startedAt: 0, pid: 7 }), theme, 80, { me: "me" });
		expect(paintedRoles(theme, "peer")).toEqual(["muted"]);
	});
});

describe("the verdict every surface reads", () => {
	test("a row has one cell and a pane has a line: one build, two rooms", () => {
		const job = mine({ status: "failed", exitCode: 1, startedAt: 0, finishedAt: 47_000, held: true });
		const verdict = verdictOf(job, 47_000, "me");
		expect(verdict.mark).toEqual({ text: "✗", role: "bad" });
		expect(verdict.row.map((part) => part.text)).toEqual(["exit 1", "held"]);
		expect(verdict.lead.map((part) => part.text)).toEqual(["exit 1", "47.0s", "held"]);
		// A running job's cell is the clock, and its lead names the pid the row has no column for.
		const running = verdictOf(mine({ status: "running", pid: 4242, startedAt: 0 }), 12_000, "me");
		expect(running.row.map((part) => part.text)).toEqual(["12.0s"]);
		expect(running.lead.map((part) => part.text)).toEqual(["pid 4242", "12.0s"]);
	});
});

describe("what a row is owed: unreported and the order", () => {
	test("a running job is never unreported, and neither is one that was seen", () => {
		expect(unreported(mine({ status: "running" }), "me")).toBe(false);
		expect(unreported(mine({ status: "failed", seen: true }), "me")).toBe(false);
	});

	test("a settled job is unreported when this session owns it or nobody does", () => {
		expect(unreported(mine({ status: "failed", seen: false }), "me")).toBe(true);
		expect(unreported(jobRecord({ status: "failed", seen: false, held: true }), "me")).toBe(true);
		// A peer's own outcome is that session's to be told: it is marked `peer`, not `unreported`.
		expect(unreported(jobRecord({ status: "failed", seen: false, sessionId: "peer" }), "me")).toBe(false);
	});

	test("the order is what needs a person first, then the clock", () => {
		const untold = mine({ id: "u", status: "failed", exitCode: 1, seen: false, startedAt: 1 });
		const failed = mine({ id: "f", status: "failed", exitCode: 1, seen: true, startedAt: 2 });
		const running = mine({ id: "r", status: "running", startedAt: 3 });
		const killed = mine({ id: "k", status: "killed", seen: true, startedAt: 4 });
		const done = mine({ id: "d", status: "exited", exitCode: 0, seen: true, startedAt: 5 });
		const ids = [done, killed, running, failed, untold].sort(compareJobs).map((job) => job.id);
		expect(ids).toEqual(["u", "f", "r", "k", "d"]);
		// Newest first inside a rank, and a peer's settled row ranks on its status rather than as
		// this session's debt.
		expect(
			byNeed(
				[
					mine({ id: "old", status: "failed", seen: true, startedAt: 1 }),
					mine({ id: "new", status: "failed", seen: true, startedAt: 9 }),
				],
				"me",
			).map((job) => job.id),
		).toEqual(["new", "old"]);
		expect(attentionRank(jobRecord({ status: "failed", seen: false, sessionId: "peer" }), "me")).toBe(1);
	});
});

describe("the focus pane's facts", () => {
	test("builds command and cwd, then the last line — the outcome is the row's, not the pane's", () => {
		const detail = formatJobDetail(mine({ startedAt: 1000, finishedAt: 3200, lastLine: "compiled", pid: 1234 }));
		expect(detail[0]).toBe("command: sleep 99");
		expect(detail[1]).toBe("cwd: /repo");
		expect(detail[2]).toBe("last: compiled");
	});

	test("omits the last line when empty, and strips what a program wrote into it", () => {
		expect(formatJobDetail(mine({ lastLine: "" }))).toHaveLength(2);
		const detail = formatJobDetail(mine({ lastLine: "\u001b[31mowned\u001b[0m" }));
		expect(detail[2]).toBe("last: owned");
		expect(detail[2]).not.toContain("\u001b");
	});

	test("names another session's ownership, and the flags the job was started with", () => {
		expect(formatJobDetail(jobRecord({ sessionId: "peer" }), "me").join("\n")).toContain("owner: another session");
		expect(formatJobDetail(mine(), "me").join("\n")).not.toContain("owner:");
		const flagged = formatJobDetail(mine({ stdin: true, wake: true, detached: true })).join("\n");
		expect(flagged).toContain("flags: stdin · wake · detached");
	});

	test("says what taking a held job over, or dropping an untold one, costs", () => {
		expect(formatJobDetail(jobRecord({ held: true }), "me").join("\n")).toContain(
			"held: its session is gone, so any session may take it",
		);
		expect(formatJobDetail(mine({ status: "failed", seen: false }), "me").join("\n")).toContain(
			"unreported: no turn was told, so dropping it discards it",
		);
		expect(formatJobDetail(mine({ status: "failed", seen: true }), "me").join("\n")).not.toContain("unreported:");
	});
});
