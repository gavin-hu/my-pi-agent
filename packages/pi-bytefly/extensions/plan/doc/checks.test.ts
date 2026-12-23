/**
 * The `## Verification` list: what the close asks, and what it can prove itself.
 *
 * The case worth keeping is the bare item: a claim with no command and no `judged` reads as
 * judged, because the close asks a person either way — and a claim nobody could run must not
 * become a claim nobody has to check.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { sectionProblems } from "./contract.ts";
import {
	checkMarks,
	extractChecks,
	judgedClaimTexts,
	planChecks,
	unprovenClaimTexts,
	unprovenSummary,
} from "./projections.ts";
import { claimDigest } from "./sum.ts";

/** A plan body holding one `## Verification` section. */
function body(list: string): string {
	return `# A plan\n\n## Verification\n\n${list}\n\n## Context\nwhy\n`;
}

describe("the checks a plan lists", () => {
	test("a claim, its command, and a judged item", () => {
		const checks = extractChecks(
			body(
				[
					"- [ ] Ten in a second pass, the eleventh answers 429 — run: `bun test test/limit.test.ts`",
					"- [ ] A person reads the 429 and knows to back off — judged",
				].join("\n"),
			),
		);
		expect(checks).toEqual([
			{
				claim: "Ten in a second pass, the eleventh answers 429",
				run: "bun test test/limit.test.ts",
				proven: false,
				index: 1,
			},
			{ claim: "A person reads the 429 and knows to back off", proven: false, index: 2 },
		]);
	});

	test("a command holding `&&` and a pipe survives whole", () => {
		const checks = extractChecks(body("- [ ] Both suites pass — run: `bun test a && bun test b | tail -3`"));
		expect(checks[0]?.run).toBe("bun test a && bun test b | tail -3");
		expect(checks[0]?.claim).toBe("Both suites pass");
	});

	test("a bare claim is a person's question, not a claim nobody must check", () => {
		const checks = extractChecks(body("- [ ] The page reads well"));
		expect(checks[0]).toEqual({ claim: "The page reads well", proven: false, index: 1 });
	});

	test("a ticked item is one a close already answered", () => {
		const checks = extractChecks(body("- [x] Both suites pass — run: `bun test`"));
		expect(checks[0]?.proven).toBe(true);
	});

	test("a hyphen reads the same as an em dash", () => {
		const checks = extractChecks(body("- [ ] Both suites pass - run: `bun test`"));
		expect(checks[0]?.run).toBe("bun test");
	});
});

describe("what is not a check", () => {
	test("a nested bullet is a note on the claim above it", () => {
		const checks = extractChecks(body("- [ ] Both suites pass — run: `bun test`\n  - the plan suite only, for speed"));
		expect(checks.map((check) => check.claim)).toEqual(["Both suites pass"]);
	});

	test("a list inside a fence is an example", () => {
		const checks = extractChecks(body("```text\n- [ ] not a check\n```\n"));
		expect(checks).toEqual([]);
	});

	test("a plan with no `## Verification` section has no checks", () => {
		expect(extractChecks("# A plan\n\n## Context\nwhy\n")).toEqual([]);
	});

	test("the section is matched by its heading, not by its position", () => {
		const checks = extractChecks("## Verification\n\n- [ ] One — judged\n\n## Risks\n\n- not a check\n");
		expect(checks.map((check) => check.claim)).toEqual(["One"]);
	});

	test("a heading after the list ends it", () => {
		const checks = extractChecks(
			"## Verification\n\n- [ ] One — judged\n## Contracts\n\n— none: no interface moves in this plan\n\n## Not doing\n\n- [ ] not this\n",
		);
		expect(checks.length).toBe(1);
	});
});

describe("the command a claim names", () => {
	/** A body whose `## Verification` holds `list`. */
	const body = (list: string): string => `# A plan\n\n## Verification\n\n${list}\n`;

	test("matches a claim's own command, after trimming and backtick-stripping", () => {
		const plan = body("- [ ] The area is green — run: `bun test extensions/plan/`\n- [ ] A person reads it — judged\n");
		expect(checkMarks(plan, "bun test extensions/plan/")).toEqual([1]);
		expect(checkMarks(plan, "  bun   test extensions/plan/ ")).toEqual([1]);
	});

	test("does not match a different command, and never matches a judged claim", () => {
		const plan = body("- [ ] The area is green — run: `bun test extensions/plan/`\n- [ ] Reads well — judged\n");
		expect(checkMarks(plan, "bun test")).toEqual([]);
		expect(checkMarks(plan, "bun run check")).toEqual([]);
		expect(checkMarks(plan, "judged")).toEqual([]);
	});

	test("matches every claim that names the same command", () => {
		expect(checkMarks(body("- [ ] One — run: `bun test`\n- [ ] Two — run: `bun test`\n"), "bun test")).toEqual([1, 2]);
	});

	test("an empty command matches nothing", () => {
		expect(checkMarks(body("- [ ] One — run: `bun test`\n"), "   ")).toEqual([]);
	});
});

describe("the checks in words", () => {
	const VERIFICATION = "- [ ] One — run: `bun test`\n- [ ] Two — judged";
	const planText = (closed?: string[]): string =>
		`# A plan\n\n## Verification\n\n${VERIFICATION}\n\n${renderLedger({
			schema: LEDGER_SCHEMA,
			revision: 1,
			sections: {},
			deviations: [],
			...(closed === undefined ? {} : { closed: { at: "2026-12-05T12:00:00.000Z", unproven: closed } }),
		})}`;

	test("lists the checks and the ones a person judges", () => {
		const content = planText();
		expect(planChecks(content)).toEqual([{ claim: "One", run: "bun test" }, { claim: "Two" }]);
		expect(judgedClaimTexts(content)).toEqual(["Two"]);
	});

	test("names unproven claims from the close's digests", () => {
		expect(unprovenClaimTexts(planText([claimDigest("Two")]))).toEqual(["Two"]);
	});

	test("names unticked claims when no close has run, and an unknown digest as itself", () => {
		expect(unprovenClaimTexts(planText())).toEqual(["One", "Two"]);
		expect(unprovenClaimTexts(planText(["a1b2c3d"]))).toEqual(["a1b2c3d"]);
	});

	test("states the close's unproven checks in their own words, and every check proven when none", () => {
		expect(unprovenSummary([claimDigest("Two")], ["Two"])).toBe('1 check unproven: "Two"');
		expect(unprovenSummary([], [])).toBe("every check proven");
		expect(unprovenSummary(["a1b2c3d", "d4e5f60"], ["Two", "Three"])).toBe('2 checks unproven: "Two"; "Three"');
	});
});

describe("the shape a table cannot take", () => {
	const withSection = (title: string, list: string): string => `# A plan\n\n## Goal\nlands\n\n## ${title}\n\n${list}\n`;

	test("refuses a table where a reader parses items, and names the section", () => {
		// The renderers draw a GFM table; no projection sees one — `extractChecks`, `extractPlanSteps`
		// and `writtenFiles` all read `itemsOf` — so a table closes as "every check proven" over rows
		// nobody read. That asymmetry is the whole reason this rule exists.
		for (const title of ["Verification", "Steps", "Files"]) {
			const problems = sectionProblems(withSection(title, "| one | two |\n| --- | --- |\n| claim | proof |"));
			// The section is named, and the fault's own words follow — a fault that knows its line puts
			// one between them, so the two claims are separate rather than one prefix spelled two ways.
			expect(problems.join("\n")).toContain(`\`## ${title}\``);
			expect(problems.join("\n")).toContain("holds a table");
		}
	});

	test("a fenced row is a sketch, not a table", () => {
		const problems = sectionProblems(withSection("Verification", "- one — judged\n\n```text\n| a | b |\n```"));
		expect(problems.join("\n")).not.toContain("holds a table");
	});

	test("a bullet list is untouched", () => {
		const problems = sectionProblems(withSection("Verification", "- the area is green — run: `bun run check`"));
		expect(problems.join("\n")).not.toContain("holds a table");
	});
});
