/**
 * The island a review page is built from: the outline it lists, and the heading that names the
 * page.
 *
 * These cases read the builder, not a fixture: `reviewPageData` decides which rows a reader gets,
 * so a page test handed an island of its own choosing cannot see a row the builder should not
 * have made. The split keeps that subject in its own suite rather than growing `web-page`'s.
 */

import { describe, expect, test } from "bun:test";
import { v1File } from "../../../../../test/helpers/plan-files.ts";
import { sectionDigests } from "../doc/digest.ts";
import type { ReviewFrame } from "../types.ts";
import { frameIsNews, frameText, pageWords, parseFrame } from "./web-payload.ts";
import { LEDGER_SCHEMA, renderLedger } from "../ledger.ts";
import { REVIEW_CLIENT_JS } from "./web-client.ts";
import { renderReviewPage } from "./web-page.ts";
import { reviewPageData } from "./web-payload.ts";

/** The page one plan's content builds, as the router builds it for an owner. */
function built(content: string, baseline?: readonly ReturnType<typeof sectionDigests>[number][]) {
	const data = reviewPageData({
		base: "",
		path: "~/.pi/agent/plans/probe/plan.md",
		content,
		...(baseline === undefined ? {} : { baseline }),
		caller: { role: "owner" },
		token: "tok",
		canApprove: true,
	});
	return { data, html: renderReviewPage(data) };
}

describe("the page's own words", () => {
	test("are one table, chosen by the session's language", () => {
		expect(pageWords("en").approve).toBe("Approve & run");
		expect(pageWords("zh").approve).toBe("批准并运行");
		expect(pageWords("zh").save).toBe("保存反馈");
	});

	test("reach the island, and the page reads them instead of its own literals", () => {
		// English is the default, so a page served without a language is the page it always was.
		expect(built("# Plan\n").data.words).toBeUndefined();
		expect(built("# Plan\n").html).toContain(">Save feedback</button>");

		const zh = reviewPageData({
			base: "",
			path: "~/.pi/agent/plans/probe/plan.md",
			content: "# Plan\n",
			caller: { role: "owner" },
			token: "tok",
			canApprove: true,
			language: "zh",
		});
		const html = renderReviewPage(zh);
		expect(zh.words?.save).toBe("保存反馈");
		expect(html).toContain("保存反馈");
		expect(html).toContain("批准并运行");
		// The doors are the page's words; the `?` sheet's rows are keymap labels and stay English this wave.
		expect(html).not.toContain('id="save" data-keyshortcut="s">Save feedback</button>');
	});
});

describe("the promise a built page carries", () => {
	test("a plan a previous build wrote carries no promise it cannot read", () => {
		const { data } = built(v1File("# Title\n\n## Steps\n- [ ] one\n"));

		// A schema-1 block is refused rather than migrated, so the page draws the file's own text and
		// bands nothing: a promise read out of a dialect this build does not parse would be invented.
		expect(data.promise).toEqual([]);
		expect(data.blocks.some((block) => block.lines.some((line) => line.includes("plan: 1")))).toBe(true);
	});

	test("a plan written before the block has no bands, and still renders", () => {
		const { data } = built("# Title\n\n## Steps\n- [ ] one\n");
		expect(data.promise).toEqual([]);
	});

	test("hands the page each block's primitive, and the cells a row already spells", () => {
		// The page parses no plan text: the drawing and the cells travel with the data, computed once
		// from the section the block sits under. A claim is the one shape that proves both halves —
		// its section's primitive and its own two cells.
		const { data } = built(
			"# Plan\n\n## Verification\n\n- the hatch names only cancel — run: `bun test policy.test.ts`\n",
		);
		const row = data.blocks.find((block) => block.lines.some((line) => line.includes("the hatch")));
		expect(row?.primitive).toBe("claim-rows");
		expect(row?.rowCells).toEqual(["the hatch names only cancel", "`bun test policy.test.ts`"]);
		// The page lays the cells out and parses nothing: the drawer reads the block it was handed, so a
		// block of two lines can never arrive as a row and no comment anchor moves. The walk is the
		// kit's now (`lib/surface/page/markdown-view.ts`), so the row it draws is the row its policy
		// named — the same cells, one wrapper further out.
		expect(REVIEW_CLIENT_JS).toContain("renderRow(wrap, row)");
		expect(REVIEW_CLIENT_JS).toContain('el("span", index === 0 ? "bf-row__cell bf-row__cell--lead"');
	});

	test("a schema-2 plan hands the page its gaps, not a second copy of its sections", () => {
		const body = [
			"# Title",
			"",
			"## Goal",
			"The store reaps in one pass.",
			"",
			"## Context",
			"Why now.",
			"",
			"## Contracts",
			"",
			"— none: no interface moves in this plan",
			"",
			"",
			"- Nothing",
			"",
			"## Changes",
			"",
			"### Store",
			"— list: the change is a list of edits",
			"",
			"",
			"- the sweep removes what it names and keeps the rest",
			"",
			"## Risks",
			"",
			"- A plan at the boundary is kept — the prune suite names it",
			"",
			"## Verification",
			"",
			"- [ ] It holds — judged",
			"",
			"## Steps",
			"",
			"- [ ] One",
			"",
			"## Files",
			"",
			"- ~ `extensions/plan/prune.ts` — one pass instead of a loop",
		].join("\n");
		const plan = `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;

		const { data } = built(plan);

		expect(data.promise.map((line) => line.kind)).toEqual([]);
		expect(data.promise).toEqual([]);
	});

	test("carries the delta an opener declares, for the band the page draws", () => {
		// The one row a schema-2 plan puts above the document: both surfaces read it from `bandRows`, so
		// a page that lost it would draw a plan whose before-and-after a reader never sees.
		const body = [
			"# A plan",
			"",
			"## Goal",
			"It lands.",
			"",
			"## Context",
			"Why now.",
			"",
			"## Contracts",
			"— none: no interface moves",
			"",
			"## Risks",
			"— none: nothing to break",
			"",
			"## Verification",
			"",
			"— keeps: a → b",
			"",
			"- [ ] It holds — judged",
			"",
			"## Steps",
			"- One move — gate: judged",
			"",
			"## Files",
			"- ~ `a.ts`",
		].join("\n");
		const plan = `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
		const { data } = built(plan);
		expect(data.promise.map((line) => line.kind)).toEqual(["readings"]);
		expect(data.promise[0]?.text).toBe("keeps: a → b");
	});

	/**
	 * The fact's plan: every section a schema-2 body owes, with the two sections the count reads handed
	 * in — so one case changes the checks and another the gates without a copy of the document each.
	 */
	function proofPlan(verification: readonly string[], steps: readonly string[]): string {
		const body = [
			"# Proof",
			"",
			"## Goal",
			"It lands.",
			"",
			"— not-doing: nothing else",
			"",
			"## Context",
			"Why now.",
			"",
			"## Contracts",
			"— none: no interface moves",
			"",
			"## Risks",
			"- A count drifts — this suite names it",
			"",
			"## Verification",
			...verification,
			"",
			"## Steps",
			...steps,
			"",
			"## Files",
			"- ~ `a.ts`",
		].join("\n");
		return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
	}

	test("counts the checks the Verification rows name, not the steps' gates", () => {
		// The fact a reader compares with the page: three claims a command proves and one a person
		// judges. The steps carry four gates of their own, so a count read off them would answer a
		// different question — `4 run · 1 judged` — which is the defect this pins.
		const { data, html } = built(
			proofPlan(
				[
					"— keeps: it reads the checks → it still reads the checks",
					"",
					"- [ ] One — run: `bun test one`",
					"- [ ] Two — run: `bun test two`",
					"- [ ] Three — run: `bun test three`",
					"- [ ] Four — judged",
				],
				[
					"1. One — gate: `bun test one`",
					"2. Two — gate: `bun test two`",
					"3. Three — gate: judged",
					"4. Four — gate: `bun test four`",
				],
			),
		);
		expect(data.proof).toEqual({ run: 3, judged: 1 });
		// The server's first paint words the same field: no island, no second count.
		expect(html).toContain("3 run \u00b7 1 judged");
	});

	test("falls back to the steps' gates when the plan names no check", () => {
		// A plan whose Verification says there is nothing to prove still names its proof on the step
		// lines; the fallback is the fact, not a lie about a check it does not have.
		const { data } = built(
			proofPlan(
				["— none: no check to run"],
				[
					"1. One — gate: `bun test one`",
					"2. Two — gate: `bun test two`",
					"3. Three — gate: `bun test three`",
					"4. Four — gate: `bun test four`",
					"5. Five — gate: judged",
				],
			),
		);
		expect(data.proof).toEqual({ run: 4, judged: 1 });
	});

	test("counts nothing when the plan declares neither a check nor a gate", () => {
		const { data, html } = built(proofPlan(["— none: no check to run"], ["1. One"]));
		expect(data.proof).toEqual({ run: 0, judged: 0 });
		expect(html).toContain('id="fact-proof">none<');
	});
});

describe("the outline a built page is framed with", () => {
	test("lists the plan's sections and not the heading that names the page", () => {
		const { data } = built("# Title\n\n## Goal\n\nBody\n\n## Steps\n- [ ] one\n");
		expect(data.title).toBe("Title");
		expect(data.outline.map((item) => item.text)).toEqual(["Goal", "Steps"]);
	});

	test("keeps a first-level heading that is a section of its own", () => {
		// The rule is the title's own mark, not its level, so a plan written in parts keeps them.
		const { data } = built("# Title\n\n# Part\n\n## Goal\n\nBody\n");
		expect(data.outline.map((item) => item.text)).toEqual(["Part", "Goal"]);
	});

	test("leaves a plan that is only its title without a rail to draw", () => {
		const { data, html } = built("# Title\n\nProse only.\n");
		expect(data.outline).toEqual([]);
		expect(html).toContain("bf-app__body--single");
		expect(html).not.toContain('id="outline-list"');
	});

	test("states how many blocks a section shrank by, as the model marks it", () => {
		// The shrinkage is the model's, not a second scan's: `ReviewSection.removed` is the only
		// source of this badge, so a page whose outline carries one is a page the model fed.
		const before = "# Title\n\n## Goal\n\nOne\n\nTwo\n\n## Steps\n- [ ] one\n";
		const after = "# Title\n\n## Goal\n\nOne\n\n## Steps\n- [ ] one\n";
		const { data } = built(after, sectionDigests(before));
		expect(data.outline.find((item) => item.text === "Goal")?.removed).toBe(1);
		expect(data.outline.find((item) => item.text === "Steps")?.removed).toBeUndefined();
	});
});

describe("the old half a page carries", () => {
	const before = "# Title\n\n## Goal\n\nShip the old thing.\n";
	const after = "# Title\n\n## Goal\n\nShip the new thing.\n";

	test("carries the words a moved block replaced, as blocks", () => {
		const data = reviewPageData({
			base: "",
			path: "~/.pi/agent/plans/probe/plan.md",
			content: after,
			baseline: sectionDigests(before),
			baselineText: before,
			caller: { role: "owner" },
			token: "tok",
			canApprove: true,
		});
		const moved = data.blocks.find((block) => block.lines.some((line) => line.includes("Ship the new thing")));

		expect(moved?.before?.map((block) => block.lines.join("\n"))).toEqual(["Ship the old thing."]);
		// The unchanged heading says nothing: only the block that moved carries an old half.
		expect(data.blocks.find((block) => block.kind === "heading")?.before).toBeUndefined();
	});

	test("carries none when the baseline holds only digests", () => {
		// A baseline an earlier build wrote, and a plan past the entry's bound: both mark and neither
		// invents a diff, which is the page's existing "cannot compare at that depth" answer.
		const { data } = built(after, sectionDigests(before));
		const moved = data.blocks.find((block) => block.lines.some((line) => line.includes("new thing")));

		expect(data.changed).toContain(moved?.start);
		expect(data.blocks.every((block) => block.before === undefined)).toBe(true);
	});
});

describe("the frame codec", () => {
	test("writes one line, whatever the frame carries", () => {
		// An event payload is one `data:` line, so a payload that wrapped would be read as two
		// events. Every field here is a kind, a hex revision or a number, and none of them wraps.
		const frames: ReviewFrame[] = [
			{ kind: "plan", rev: "a1b2c3d4e5f6" },
			{ kind: "comment", count: 3 },
			{ kind: "plan", rev: "a1b2c3d4e5f6", round: 2 },
			{ kind: "closed" },
		];
		for (const frame of frames) {
			const text = frameText(frame);
			expect(text.includes("\n"), text).toBe(false);
			expect(parseFrame(text)).toEqual(frame);
		}
	});

	test("reads the bare kind an older server sent, so a stale page still refetches", () => {
		// A page outlives its server in a cached response: the old payload must mean what it
		// meant, because a page that cannot read its stream simply stops updating.
		expect(parseFrame("plan")).toEqual({ kind: "plan" });
		expect(parseFrame(" comment\n")).toEqual({ kind: "comment" });
		expect(parseFrame("closed")).toEqual({ kind: "closed" });
	});

	test("answers nothing for a payload this build cannot act on", () => {
		for (const payload of ["   ", '{"kind":"other"}', "not a frame", "{}", '["plan"]']) {
			expect(parseFrame(payload), payload).toBeUndefined();
		}
		// The event's own data, which is not a string on every stream.
		expect(parseFrame(undefined)).toBeUndefined();
		expect(parseFrame(42 as unknown as string)).toBeUndefined();
	});

	test("drops a field it cannot trust rather than passing it on", () => {
		// The page compares these values, so a revision that is not a string or a count that is
		// not a number is dropped: the frame then says "something changed" without a claim.
		expect(parseFrame('{"kind":"plan","rev":""}')).toEqual({ kind: "plan" });
		expect(parseFrame('{"kind":"plan","rev":5}')).toEqual({ kind: "plan" });
		expect(parseFrame('{"kind":"comment","count":-1}')).toEqual({ kind: "comment" });
		// A round is a count too: the page compares it with its own, so a negative or non-numeric one
		// is dropped and the frame falls back to the revision it does carry.
		expect(parseFrame('{"kind":"plan","round":-1}')).toEqual({ kind: "plan" });
		expect(parseFrame('{"kind":"plan","round":"2"}')).toEqual({ kind: "plan" });
		expect(parseFrame('{"kind":"comment","count":2.5,"rev":"ab"}')).toEqual({
			kind: "comment",
			count: 2.5,
			rev: "ab",
		});
	});

	test("a malformed payload whose first byte looks like JSON is nothing, not a throw", () => {
		expect(parseFrame('{"kind":"plan"')).toBeUndefined();
	});
});

describe("what a frame tells a page that already holds something", () => {
	const held = { rev: "a1b2c3d4e5f6", count: 2 };

	test("a plan frame is news unless the page renders that revision", () => {
		expect(frameIsNews({ kind: "plan", rev: held.rev }, held)).toBe(false);
		expect(frameIsNews({ kind: "plan", rev: "ffffffffffff" }, held)).toBe(true);
		// A frame with no revision cannot say the page is current, so it is news.
		expect(frameIsNews({ kind: "plan" }, held)).toBe(true);
	});

	test("a comment frame is news unless the page already lists that many", () => {
		expect(frameIsNews({ kind: "comment", count: held.count }, held)).toBe(false);
		expect(frameIsNews({ kind: "comment", count: 3 }, held)).toBe(true);
		expect(frameIsNews({ kind: "comment" }, held)).toBe(true);
	});

	test("a close is always news, because it is the page's last frame", () => {
		expect(frameIsNews({ kind: "closed" }, held)).toBe(true);
		expect(frameIsNews({ kind: "closed" }, { rev: "", count: 0 })).toBe(true);
	});

	test("a later round is news however little the document moved", () => {
		// The bug this replaces: a save's write lands in the plan's ledger, which does not move the
		// revision — so a round that answered the notes announced the revision the page already
		// rendered, the page never un-parked, and the terminal waited on a round nobody could press.
		const inRound = { ...held, round: 1 };
		expect(frameIsNews({ kind: "plan", rev: held.rev, round: 2 }, inRound)).toBe(true);
		// Inside the round this page holds, the document is still the question: a plan about to be
		// rendered from a different revision is news however the round reads.
		expect(frameIsNews({ kind: "plan", rev: "ffffffffffff", round: 1 }, inRound)).toBe(true);
		expect(frameIsNews({ kind: "plan", rev: held.rev, round: 1 }, inRound)).toBe(false);
		// A frame from before the round existed falls back to the revision, so an older page still
		// refetches — and an island that holds no round reads every round as later than its own.
		expect(frameIsNews({ kind: "plan", rev: held.rev }, inRound)).toBe(false);
		expect(frameIsNews({ kind: "plan", rev: held.rev, round: 1 }, held)).toBe(true);
	});
});
