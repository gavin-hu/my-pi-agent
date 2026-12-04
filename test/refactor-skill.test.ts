/**
 * Structure guards for the `refactor` skill's prompt text.
 *
 * The skill's judgement is prose and cannot be asserted; what the prose *promises* can. Four kinds
 * of drift are mechanical, and each is the failure this skill was rebuilt to stop:
 *
 * - a signal confirming itself, which is what a one-column evidence table made possible — the
 *   promotion table is held to four columns and every row's `confirm by` names a caller, a test or
 *   a commit, so a file can no longer be confirmed by being large;
 * - the report skipping a file the script printed, which is invisible unless the three
 *   dispositions are named and the `--limit` is a budget the report pays;
 * - a page growing past its measured ceiling, which is how a process page starts carrying facts
 *   its references already own;
 * - the steps losing their order or their numbering, which is what let `1, 2, 3, 5, 6, 7` sit here
 *   with no `## 4` for two revisions — the numbering is this document's own step reference.
 *
 * The caps are measured here, not quoted, and they are set at the heights shipped: a skill is
 * prompt text, and a ceiling that only ever rises is a document nobody edited. The script's own
 * numbers are held by `test/refactor-inventory.test.ts`; this file holds the words.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { sectionOf, tablesOf } from "./helpers/docs.ts";
import { posixPath } from "./helpers/files.ts";
import { descriptionOf, positions, skillTextIn } from "./helpers/skill.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "refactor"));

const skill = skillTextIn(skillDir, "SKILL.md");
const signals = skillTextIn(skillDir, "references/signals.md");
const handoff = skillTextIn(skillDir, "references/handoff.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 117, why: "the dispatch, five steps, the gate and the stop conditions" },
	{ path: "references/signals.md", lines: 54, why: "one promotion table and its limits, read once at §3" },
	{ path: "references/handoff.md", lines: 44, why: "the rules that keep the promise, read once before the first edit" },
];

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/** The steps, in the order an audit runs them: the promotion cannot come after the report. */
const STEPS = [
	"## 1. Resolve the scope",
	"## 2. Read the project's instruments before writing one",
	"## 3. Promote a signal — or drop it",
	"## 4. Rank",
	"## 5. Report",
	"## 6. From audit to execution",
];

/** The four routes the dispatch settles before any of the steps: the first move differs. */
const ROUTES = ["An audit", "One refactor already named", "rewrite", "A bug"];

/** What a confirmation may cite. The measurement is deliberately not among them. */
const CONFIRM_SOURCES = ["caller", "test", "commit"];

/** Every outlier the script printed gets one of these, or the report skipped a file. */
const DISPOSITIONS = ["promoted", "rejected", "not read"];

/** The skills this one hands to, so no two claim the same job. */
const NEIGHBOURS = ["`board-triage`", "`design`", "`plan`", "`next`"];

/** The promotion table's columns, in the order the argument runs. */
const COLUMNS = [
	"Signal",
	"Look for (the measurement)",
	"Confirm by (the read that would be false)",
	"Artifact",
];

describe("the refactor skill's ceilings", () => {
	test("every file stays under its cap", () => {
		const offenders = CAPS.map((cap) => ({ cap, lines: skillTextIn(skillDir, cap.path).split("\n").length }))
			.filter(({ cap, lines }) => lines > cap.lines)
			.map(({ cap, lines }) => `${cap.path}: ${lines} > ${cap.lines} (${cap.why})`);
		expect(offenders, "split the file, or move a fact between them; never raise the number").toEqual([]);
	});

	test("the description stays short, because it is paid on every request", () => {
		const description = descriptionOf(skill);
		expect(description.length).toBeGreaterThan(0);
		expect(description.length, "the description is always-on prompt text").toBeLessThanOrEqual(DESCRIPTION_LIMIT);
	});
});

describe("the refactor skill's references", () => {
	const references = readdirSync(join(skillDir, "references")).filter((file) => file.endsWith(".md"));

	test("finds the references", () => {
		expect(references, "a scan that stopped matching would make every case below vacuous").not.toEqual([]);
	});

	test("links every reference, and every link resolves", () => {
		const linked = [...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1]);
		expect([...new Set(linked)].sort(), "a fact nobody links is a fact no audit reads").toEqual([...references].sort());
		for (const file of references) {
			expect(existsSync(join(skillDir, "references", file)), `${file} is linked and missing`).toBe(true);
		}
	});
});

describe("the promotion table", () => {
	const [table = []] = tablesOf(signals);
	const [header = [], ...rows] = table;

	test("is one table with four columns, in the order the argument runs", () => {
		expect(header, "the measurement and the confirmation are two different columns").toEqual(COLUMNS);
		expect(rows.length, "a signal the audit cannot promote is one it cannot report").toBeGreaterThanOrEqual(9);
	});

	test("keeps the measurement out of the confirmation", () => {
		// The defect this rebuild answers: for `size` the old table named "the measured size" as its
		// own confirmation, so a large file was confirmed by being large.
		const offenders = rows
			.filter((cells) => cells[2] === undefined || cells[2].trim() === "")
			.map((cells) => `${cells[0]}: no confirm by`);
		expect(offenders, "a row with no confirmation promotes itself").toEqual([]);
	});

	test("names a caller, a test or a commit in every confirmation", () => {
		// Three words, present rather than absent: the set is what a session can *open*, which is
		// the whole difference between this column and the one beside it.
		const offenders = rows
			.filter((cells) => !CONFIRM_SOURCES.some((source) => (cells[2] ?? "").includes(source)))
			.map((cells) => `${cells[0]}: ${cells[2]}`);
		expect(offenders, "a confirmation that cites none of the three is the measurement restated").toEqual([]);
	});

	test("never repeats the look for cell as the confirmation", () => {
		const offenders = rows
			.filter((cells) => cells[1] !== undefined && cells[1] === cells[2])
			.map((cells) => `${cells[0]}: the same cell twice`);
		expect(offenders).toEqual([]);
	});
});

describe("the refactor skill's process", () => {
	test("runs its six steps in order, with no gap in the numbering", () => {
		const at = positions(skill, STEPS);
		expect(at, "a step is missing").not.toContain(-1);
		expect(at, "the process is about to be reordered").toEqual([...at].sort((left, right) => left - right));
		// The defect this rebuild answers: the page numbered 1, 2, 3, 5, 6, 7 — there was no `## 4`.
		expect(skill, "a seventh step means the list above was not updated").not.toContain("## 7.");
	});

	test("dispatches on the request before the first step", () => {
		const dispatch = skill.indexOf("## First:");
		expect(dispatch, "the dispatch is how a session knows which job this is").toBeGreaterThan(-1);
		expect(dispatch, "a session asked for one refactor must not read the audit first").toBeLessThan(
			skill.indexOf(STEPS[0]),
		);
		const missing = ROUTES.filter((route) => !skill.includes(route));
		expect(missing, "a route the dispatch cannot name").toEqual([]);
	});

	test("hands to its neighbours, so no two skills claim the same job", () => {
		const missing = NEIGHBOURS.filter((name) => !skill.includes(name));
		expect(missing, "a neighbour this skill never mentions").toEqual([]);
	});

	test("reads the project's own instruments before writing one", () => {
		// A linter, a dead-code checker or a coverage report is better evidence than a regex, and
		// the order matters: the instruments come before the search, not after it.
		expect(skill, "the instruction the old page never carried").toContain("Never install a tool");
		expect(skill.indexOf("instruments it already runs")).toBeLessThan(skill.indexOf(STEPS[2]));
	});

	test("carries no numeric score", () => {
		expect(skill, "a score outsources the judgement the reference cannot reach").toContain("no numeric score");
	});
});

describe("the report's obligations", () => {
	test("names all three dispositions a file can get", () => {
		// The other half of the fix: a file read and found cohesive must be distinguishable from one
		// never opened. The count to reconcile against is the script's own `--limit`, so the budget
		// is named here and printed there, and neither can shrink quietly.
		const missing = DISPOSITIONS.filter((word) => !skill.includes(word));
		expect(missing, "an outlier with no disposition is a file nobody answered for").toEqual([]);
		expect(skill, "the ledger pays the script's own budget").toContain("--limit");
	});

	test("reads the surface back at the end, and says what that proves", () => {
		expect(handoff, "the surface read is the only proof a green suite cannot fake").toContain("git diff -U0");
		expect(handoff, "a check that ran is not a claim that held").toContain("no exported declaration line changed");
		expect(handoff, "the limit of a diff read, stated rather than discovered").toContain("not caught here");
	});

	test("refuses to carry a behaviour change through", () => {
		expect(handoff, "the one rule that makes the promise keepable").toContain("behaviour change");
		expect(sectionOf(skill, "Quality gate"), "no bug or behaviour change in the refactor list").toContain("no bug");
	});
});
