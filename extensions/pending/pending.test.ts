/**
 * The merged pending notice: counts to the model, rows to the drawer.
 *
 * The subject is the one decision four extensions used to make separately — what
 * a turn boundary is told — so every case here is about a rule that used to differ
 * per source: what reaches the model, in which order, and how much.
 */

import { describe, expect, test } from "bun:test";
import { type PendingBurst } from "../../lib/kernel/host/events.ts";
import { PENDING_CONTEXT_MARKER, pendingDetails, pendingNotice, pendingText } from "./pending.ts";

/** One burst, with only the fields a case cares about spelled out. */
function burst(overrides: Partial<PendingBurst> = {}): PendingBurst {
	return {
		source: "job",
		count: 1,
		headline: "1 background job finished",
		expand: "`job logs <id>`",
		ids: ["j1"],
		rows: [{ label: "j1 build", detail: "exit 0", severity: "ok" }],
		at: 1,
		...overrides,
	};
}

describe("pendingText", () => {
	test("a burst without bodies gives the model one count line and no rows", () => {
		const content = pendingText([burst()]);
		expect(content).toBe([PENDING_CONTEXT_MARKER, "- job: 1 background job finished — `job logs <id>`"].join("\n"));
	});

	test("a body is shown only where a source gave one, after every count line", () => {
		const content = pendingText([
			burst({ source: "watch", headline: "1 watched line matched", expand: "`watch matches w3`", at: 0 }),
			burst({ source: "session-bus", headline: "1 handoff", expand: "`session read`", bodies: ["#1176 is yours"] }),
		]);
		expect(content?.split("\n")).toEqual([
			PENDING_CONTEXT_MARKER,
			"- watch: 1 watched line matched — `watch matches w3`",
			"- session-bus: 1 handoff — `session read`",
			"> #1176 is yours",
		]);
	});

	test("one line per source, oldest burst first", () => {
		const content = pendingText([
			burst({ source: "job", at: 30 }),
			burst({ source: "session-bus", at: 10 }),
			burst({ source: "watch", at: 20 }),
		]);
		expect(content?.split("\n").slice(1)).toEqual([
			"- session-bus: 1 background job finished — `job logs <id>`",
			"- watch: 1 background job finished — `job logs <id>`",
			"- job: 1 background job finished — `job logs <id>`",
		]);
	});

	test("the source cap names how many it left out", () => {
		const many = Array.from({ length: 8 }, (_, index) => burst({ source: `s${index}`, at: index }));
		const lines = pendingText(many)?.split("\n") ?? [];
		expect(lines).toHaveLength(1 + 6 + 1);
		expect(lines.at(-1)).toBe("… 2 more sources");
	});

	test("one source may not take every body: each source's first is spent before any second", () => {
		const long = "x".repeat(300);
		const content = pendingText([
			burst({ bodies: [long, "second"] }),
			burst({ source: "session-bus", at: 2, bodies: ["third", "fourth"] }),
		]);
		const bodies = (content ?? "").split("\n").filter((line) => line.startsWith("> "));
		expect(bodies).toHaveLength(3);
		expect(bodies[0]).toBe(`> ${"x".repeat(199)}…`);
		expect(bodies[1]).toBe("> third");
		expect(bodies[2]).toBe("> second");
	});

	test("the budget passes back to a source only when no source is left with a first body", () => {
		const content = pendingText([
			burst({ source: "job", bodies: ["a", "b", "c"] }),
			burst({ source: "session-bus", at: 2, bodies: ["d"] }),
			burst({ source: "watch", at: 3 }),
		]);
		const bodies = (content ?? "").split("\n").filter((line) => line.startsWith("> "));
		expect(bodies).toEqual(["> a", "> d", "> b"]);
	});

	test("a source that could not report comes first and costs nobody else their line", () => {
		const content = pendingText([
			burst({ source: "job", count: 3, headline: "3 background jobs finished" }),
			burst({
				source: "session-bus",
				count: 0,
				headline: "could not report what it owes",
				expand: "`session read`",
				ids: [],
				rows: [{ label: "reporting failed", severity: "bad" }],
				at: 9,
			}),
		]);
		expect(content?.split("\n")).toEqual([
			PENDING_CONTEXT_MARKER,
			"- session-bus: could not report what it owes — `session read`",
			"- job: 3 background jobs finished — `job logs <id>`",
		]);
	});

	test("every field is sanitized, so a peer's text cannot break the line", () => {
		const content = pendingText([
			burst({
				source: "session-bus",
				headline: "2 new\nmessages\u0007",
				expand: "`session read`",
				bodies: ["a handoff\twith\ttabs"],
			}),
		]);
		expect(content?.split("\n")).toEqual([
			PENDING_CONTEXT_MARKER,
			"- session-bus: 2 new messages — `session read`",
			"> a handoff with tabs",
		]);
	});

	test("nothing owed is nothing to inject", () => {
		expect(pendingText([])).toBeUndefined();
	});
});

describe("pendingDetails", () => {
	test("the rows carry their source and the title counts what is owed, not what is drawn", () => {
		const details = pendingDetails([
			burst({ source: "job", count: 24, at: 2, rows: [{ label: "j1 build", severity: "ok" }] }),
			burst({ source: "watch", count: 4, at: 1, rows: [{ label: "w3 (build): ok" }] }),
		]);
		expect(details?.source).toBe("pending");
		expect(details?.title).toBe("2 sources, 28 pending");
		expect(details?.items?.map((item) => item.label)).toEqual(["watch: w3 (build): ok", "job: j1 build"]);
		// A row's own severity is left to the drawer, which paints by it.
		expect(details?.items?.at(-1)?.severity).toBe("ok");
	});

	test("the renderer's cap is not pre-applied, so its `… N more` counts the truth", () => {
		const rows = Array.from({ length: 24 }, (_, index) => ({ label: `j${index}` }));
		const details = pendingDetails([burst({ count: 24, rows })]);
		expect(details?.items).toHaveLength(24);
	});

	test("a status leads the rows, so the drawer cannot cap the broken source out of sight", () => {
		const rows = Array.from({ length: 8 }, (_, index) => ({ label: `j${index}` }));
		const details = pendingDetails([
			burst({ source: "job", count: 8, rows }),
			burst({ source: "watch", count: 0, at: 9, rows: [{ label: "reporting failed", severity: "bad" }] }),
		]);
		expect(details?.items?.[0]).toEqual({ label: "watch: reporting failed", severity: "bad" });
	});

	test("nothing owed has no details either", () => {
		expect(pendingDetails([])).toBeUndefined();
	});
});

describe("pendingNotice", () => {
	test("one object for both audiences, and nothing at all when nothing is owed", () => {
		const notice = pendingNotice([burst({ bodies: ["do it"] })]);
		expect(notice?.customType).toBe("my-pi-agent/notice");
		expect(notice?.display).toBe(true);
		expect(notice?.content).toContain(PENDING_CONTEXT_MARKER);
		expect(notice?.details.items).toHaveLength(1);
		expect(pendingNotice([])).toBeUndefined();
	});
});
