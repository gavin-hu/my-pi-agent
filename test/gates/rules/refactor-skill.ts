/**
 * Structure guards for the `refactor` skill's prompt text.
 *
 * The skill's judgement is prose and cannot be asserted; what the prose *promises* can. Four kinds
 * of drift are mechanical, and each is the failure this skill was rebuilt to stop:
 *
 * - a signal confirming itself, which is what a one-column evidence table made possible — the
 *   promotion table is held to four columns and every row's `confirm by` names a caller, a test or a
 *   commit, so a file can no longer be confirmed by being large;
 * - the report skipping a file the script printed, which is invisible unless the three dispositions
 *   are named and the `--limit` is a budget the report pays;
 * - a page growing past its measured ceiling;
 * - the steps losing their order or their numbering, which is what let `1, 2, 3, 5, 6, 7` sit here
 *   with no `## 4` for two revisions.
 *
 * The caps are measured, not quoted. The script's own numbers are the `refactor-inventory`
 * contract's; this law holds the words.
 */

import { sectionOf, tablesOf } from "../../helpers/docs.ts";
import { drifted, type Row } from "../../helpers/ratchet.ts";
import { descriptionOf, positions } from "../../helpers/skill.ts";
import { skillDir } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The skill this law is about. */
const NAME = "refactor";

/** The skill's own directory, in whichever package ships it. */
function dirOf(tree: Tree): string {
	return skillDir(tree, NAME) ?? `skills/${NAME}`;
}

/** A measured ceiling, which may only fall. */
const CAPS: readonly Row[] = [
	{ key: "SKILL.md", height: 117, why: "the dispatch, five steps, the gate and the stop conditions" },
	{ key: "references/signals.md", height: 54, why: "one promotion table and its limits, read once at §3" },
	{ key: "references/handoff.md", height: 44, why: "the rules that keep the promise, read once before the first edit" },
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
const NEIGHBOURS = ["`board-triage`", "`plan`", "`next`"];

/** The promotion table's columns, in the order the argument runs. */
const COLUMNS = ["Signal", "Look for (the measurement)", "Confirm by (the read that would be false)", "Artifact"];

/** A page of the skill, as the tree spells it. */
function page(tree: Tree, path: string): string {
	return `${dirOf(tree)}/${path}`;
}

/** Every Markdown file under the skill's references. */
function referenceFiles(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith(`${dirOf(tree)}/references/`) && path.endsWith(".md"))
		.map((path) => path.slice(`${dirOf(tree)}/references/`.length))
		.sort();
}

/** The promotion table's problems: the four columns, and a confirmation per row that is not the measurement. */
function tableProblems(tree: Tree, signals: string): string[] {
	const [table = []] = tablesOf(signals);
	const [header = [], ...rows] = table;
	const problems: string[] = [];
	if ((header ?? []).join("|") !== COLUMNS.join("|")) {
		problems.push(
			`${page(tree, "references/signals.md")}: the promotion table's columns are the argument's four, in order`,
		);
	}
	if (rows.length < 9)
		problems.push(`${page(tree, "references/signals.md")}: a signal the audit cannot promote is one it cannot report`);
	const noConfirmation = rows.filter((cells) => (cells[2] ?? "").trim() === "").map((cells) => cells[0] ?? "");
	if (noConfirmation.length > 0) {
		problems.push(
			`${page(tree, "references/signals.md")}: a row with no confirmation promotes itself (${noConfirmation.join(", ")})`,
		);
	}
	const uncited = rows
		.filter((cells) => !CONFIRM_SOURCES.some((source) => (cells[2] ?? "").includes(source)))
		.map((cells) => `${cells[0] ?? ""}: ${cells[2] ?? ""}`);
	if (uncited.length > 0) {
		problems.push(
			`${page(tree, "references/signals.md")}: a confirmation that cites none of the three is the measurement restated (${uncited.join("; ")})`,
		);
	}
	const repeated = rows
		.filter((cells) => cells[1] !== undefined && cells[1] === cells[2])
		.map((cells) => cells[0] ?? "");
	if (repeated.length > 0) {
		problems.push(
			`${page(tree, "references/signals.md")}: the look-for cell repeated as the confirmation (${repeated.join(", ")})`,
		);
	}
	return problems;
}

export const refactorSkill: Law = {
	id: "refactor-skill",
	why: "the `refactor` skill's pages stay under their caps, its promotion table confirms with a read rather than a measurement, and its steps keep their order",
	check(tree: Tree): string[] {
		if (skillDir(tree, NAME) === undefined) return [`no ${NAME} skill in the tree; the law it guards is gone`];
		const skill = tree.text(page(tree, "SKILL.md")) ?? "";
		const signals = tree.text(page(tree, "references/signals.md")) ?? "";
		const handoff = tree.text(page(tree, "references/handoff.md")) ?? "";
		const problems: string[] = [];

		const measured = new Map(CAPS.map((row) => [row.key, (tree.text(page(tree, row.key)) ?? "").split("\n").length]));
		for (const key of drifted(CAPS, measured, "atMost")) {
			const row = CAPS.find((cap) => cap.key === key);
			problems.push(`${page(tree, key)}: ${measured.get(key) ?? 0} > ${row?.height ?? 0} (${row?.why ?? ""})`);
		}

		const description = descriptionOf(skill);
		if (description.length === 0) problems.push(`${page(tree, "SKILL.md")}: the frontmatter states a description`);
		if (description.length > DESCRIPTION_LIMIT) {
			problems.push(
				`${page(tree, "SKILL.md")}: the description is ${description.length} chars, the cap is ${DESCRIPTION_LIMIT}`,
			);
		}

		const carried = referenceFiles(tree);
		if (carried.length === 0)
			problems.push(`${dirOf(tree)}: the skill carries no reference, so every claim below is vacuous`);
		const linked = [
			...new Set([...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1] ?? "")),
		].sort();
		if (linked.join(",") !== carried.join(",")) {
			problems.push(
				`${page(tree, "SKILL.md")}: links ${linked.join(", ") || "no reference"}, the skill carries ${carried.join(", ")}`,
			);
		}

		problems.push(...tableProblems(tree, signals));

		const steps = positions(skill, STEPS);
		if (steps.includes(-1)) problems.push(`${page(tree, "SKILL.md")}: a step is missing`);
		else if (steps.some((position, index) => index > 0 && position < (steps[index - 1] ?? 0)))
			problems.push(`${page(tree, "SKILL.md")}: the process is about to be reordered`);
		if (skill.includes("## 7."))
			problems.push(`${page(tree, "SKILL.md")}: a seventh step means the list above was not updated`);

		const dispatch = skill.indexOf("## First:");
		const first = skill.indexOf(STEPS[0] ?? "");
		if (dispatch === -1)
			problems.push(`${page(tree, "SKILL.md")}: the dispatch is how a session knows which job this is`);
		else if (dispatch > first)
			problems.push(`${page(tree, "SKILL.md")}: a session asked for one refactor must not read the audit first`);
		const unrouted = ROUTES.filter((route) => !skill.includes(route));
		if (unrouted.length > 0)
			problems.push(`${page(tree, "SKILL.md")}: a route the dispatch cannot name (${unrouted.join(", ")})`);

		const unmentioned = NEIGHBOURS.filter((name) => !skill.includes(name));
		if (unmentioned.length > 0)
			problems.push(`${page(tree, "SKILL.md")}: a neighbour this skill never mentions (${unmentioned.join(", ")})`);

		if (!skill.includes("Never install a tool"))
			problems.push(`${page(tree, "SKILL.md")}: the instruction the old page never carried`);
		if (
			!(
				skill.indexOf("instruments it already runs") >= 0 &&
				skill.indexOf("instruments it already runs") < skill.indexOf(STEPS[2] ?? "")
			)
		) {
			problems.push(`${page(tree, "SKILL.md")}: the project's instruments come before the search, not after it`);
		}
		if (!skill.includes("no numeric score"))
			problems.push(`${page(tree, "SKILL.md")}: a score outsources the judgement the reference cannot reach`);

		const undisposed = DISPOSITIONS.filter((word) => !skill.includes(word));
		if (undisposed.length > 0)
			problems.push(`${page(tree, "SKILL.md")}: an outlier with no disposition (${undisposed.join(", ")})`);
		if (!skill.includes("--limit")) problems.push(`${page(tree, "SKILL.md")}: the ledger pays the script's own budget`);

		for (const [needle, why] of [
			["git diff -U0", "the surface read is the only proof a green suite cannot fake"],
			["no exported declaration line changed", "a check that ran is not a claim that held"],
			["not caught here", "the limit of a diff read, stated rather than discovered"],
			["behaviour change", "the one rule that makes the promise keepable"],
		] as const) {
			if (!handoff.includes(needle)) problems.push(`${page(tree, "references/handoff.md")}: ${why}`);
		}
		if (!sectionOf(skill, "Quality gate").includes("no bug"))
			problems.push(`${page(tree, "SKILL.md")}: no bug or behaviour change in the refactor list`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// A promotion row whose confirmation is empty: a signal that confirms itself.
		const signals = tree.text(page(tree, "references/signals.md")) ?? "";
		return withFiles(tree, {
			[page(tree, "references/signals.md")]: `${signals}\n| A file nobody read | its size |  | a note |\n`,
		});
	},
};
