/**
 * Structure guards for the `init` skill's two references.
 *
 * Both are prose the model reads and follows: `questions.md` is the bank, whose tables decide which
 * questions a repository state asks, and `draft.md` is the content rules a draft is re-read against.
 * Three kinds of drift are mechanical and therefore gated: a set row naming a header the bank does not
 * define, or asking one twice; a prose rule creeping back into the bank; and an option list longer than
 * `question` accepts, or one spending a slot on the free-form escape the tool already adds.
 *
 * The skill's directory is found by walking the tree rather than by spelling `skills/init`, so the same
 * rule reads the skill from whichever package ships it once the tree splits.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The cap `extensions/question/schema.ts` enforces, restated so this fails alike. */
const MAX_OPTIONS = 4;
const MIN_OPTIONS = 2;

/** A label the tool already provides, so offering it costs a real answer. */
const ESCAPE = /^(other|none of these|none|free-form)\b/i;

/** The three effects a modifier row may state, because a fourth is a rule that wants a row of its own. */
const EFFECTS: readonly string[] = ["no call", "no call; assumptions", "drop: Isolation"];

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 90, why: "process only; the facts live in the two references" },
	{ path: "references/questions.md", lines: 120, why: "a bank of tables, read in one pass" },
	{ path: "references/draft.md", lines: 120, why: "twenty rules with one example each" },
];

/** The directory the `init` skill lives in, or nothing when no package ships it. */
function skillDir(tree: Tree): string | undefined {
	const marker = tree.paths().find((path) => path === "skills/init/SKILL.md" || path.endsWith("/skills/init/SKILL.md"));
	return marker?.slice(0, marker.length - "/SKILL.md".length);
}

/** One row's cells, trimmed: the table's own separators leave the count a row declares. */
function cells(line: string): string[] {
	return line.split("|").map((cell) => cell.trim());
}

/** The rows a section's first table holds, or nothing when the section or its table is missing. */
function rowsOf(bank: string, section: string, columns: number): string[][] {
	const start = bank.indexOf(section);
	if (start < 0) return [];
	const body = bank.slice(start + section.length).split("\n## ")[0] ?? "";
	const lines = body.split("\n").filter((line) => line.startsWith("|"));
	const separator = lines.findIndex((line) => /^\|[\s:|-]+\|$/.test(line));
	if (separator < 0) return [];
	return lines
		.slice(separator + 1)
		.map(cells)
		.filter((row) => row.length === columns + 2);
}

/** A header cell's name, without the emphasis a table may use. */
function questionName(cell: string): string {
	return cell.replace(/[`*]/g, "");
}

/** The labels a select row offers, with the note after ` — ` removed. */
function optionsOf(shape: string): string[] {
	const listed = shape.replace(/^(Single-select|Multi-select):/, "");
	const [options] = listed.split(/\s+—\s+/);
	return (options ?? "")
		.split(";")
		.map((option) => option.trim())
		.filter((option) => option.length > 0);
}

/** The questions a set row names, in order. */
function splitHeaders(cell: string): string[] {
	return cell
		.split(",")
		.map((name) => name.trim())
		.filter((name) => name.length > 0);
}

/** A file's text as the tree holds it, or `""` when the tree holds no such file. */
function textOf(tree: Tree, path: string): string {
	return tree.text(path) ?? "";
}

/** Everything the bank's three tables must satisfy. */
function bankProblems(bank: string): string[] {
	const problems: string[] = [];
	const questions = rowsOf(bank, "## Questions", 4);
	const sets = rowsOf(bank, "## Default sets", 2);
	const modifiers = rowsOf(bank, "## Modifiers", 2);
	if (questions.length <= 10) problems.push(`## Questions holds ${questions.length} rows; the bank is the interview`);
	if (sets.length <= 10) problems.push(`## Default sets holds ${sets.length} rows; a set is a state's four questions`);
	if (modifiers.length <= 1) problems.push(`## Modifiers holds ${modifiers.length} rows`);

	for (const row of questions) {
		if (!/^(Free-form|Single-select:|Multi-select:)/.test(row[2] ?? "")) {
			problems.push(`${questionName(row[1] ?? "")}: shape must start Free-form, Single-select:, or Multi-select:`);
			continue;
		}
		const shape = row[2] ?? "";
		if (shape.startsWith("Free-form")) continue;
		const options = optionsOf(shape);
		if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
			problems.push(`${questionName(row[1] ?? "")}: ${options.length} options, and a select offers 2–4`);
		}
		for (const option of options) {
			if (ESCAPE.test(option)) problems.push(`${questionName(row[1] ?? "")}: ${option} — the tool adds Other`);
		}
		const lowered = options.map((option) => option.toLowerCase());
		for (const option of lowered) {
			if (lowered.indexOf(option) !== lowered.lastIndexOf(option)) {
				problems.push(`${questionName(row[1] ?? "")}: ${option} twice`);
			}
		}
	}

	const defined = new Set(questions.map((row) => questionName(row[1] ?? "")));
	const asked = new Set<string>();
	for (const row of sets) {
		const names = splitHeaders(row[2] ?? "");
		if (names.length < 3 || names.length > 4) {
			problems.push(`${questionName(row[1] ?? "")}: asks ${names.length}, and a set asks three or four`);
		}
		for (const name of names) {
			asked.add(name);
			if (!defined.has(name)) problems.push(`${questionName(row[1] ?? "")}: no question "${name}"`);
			if (names.indexOf(name) !== names.lastIndexOf(name))
				problems.push(`${questionName(row[1] ?? "")}: "${name}" twice`);
		}
	}
	for (const name of defined) {
		if (!asked.has(name)) problems.push(`${name}: no set asks it, so the interview can never reach it`);
	}

	for (const row of modifiers) {
		const effect = row[2] ?? "";
		if (!EFFECTS.includes(effect))
			problems.push(`${questionName(row[1] ?? "")}: ${effect} is not one of ${EFFECTS.join(" / ")}`);
	}

	// The bank is tables and headings only: a prose rule here is a second copy of an owner elsewhere.
	const lines = bank.split("\n");
	const body = lines.slice(lines.findIndex((line) => line.startsWith("## ")));
	for (const line of body) {
		if (line.trim() === "" || line.startsWith("|") || line.startsWith("## ") || line.startsWith("# ")) continue;
		problems.push(`a prose line in the bank: ${line.trim().slice(0, 60)}`);
	}
	return problems;
}

/** Everything `draft.md` and its citation must satisfy. */
function ruleProblems(rules: string, skill: string): string[] {
	const problems: string[] = [];
	const starts = [...rules.matchAll(/^### (D\d+)$/gm)].map((match) => match.index ?? 0);
	const ids = [...rules.matchAll(/^### (D\d+)$/gm)].map((match) => match[1]);
	if (ids.length <= 15) problems.push(`${ids.length} rules; twenty is what the skill was rebuilt to`);
	ids.forEach((id, index) => {
		if (id !== `D${index + 1}`) problems.push(`${id} at position ${index + 1}: the ids run D1..Dn with no gap`);
	});
	if (!skill.includes(`\`D1\`–\`D${ids.length}\``)) {
		problems.push(`SKILL.md never cites \`D1\`–\`D${ids.length}\`, so a rule can be added without the range moving`);
	}
	starts.forEach((start, index) => {
		const end = starts[index + 1] ?? rules.length;
		if (!rules.slice(start, end).includes("- Bad:")) {
			problems.push(`${rules.slice(start, start + 4).split("\n")[0]}: no bad→good pair, which is an opinion`);
		}
	});
	return problems;
}

export const skillBank: Law = {
	id: "skill-bank",
	why: "the init skill's question bank is tables a set can only ask from, its content rules are numbered and cited, and every file holds its measured ceiling",
	check(tree: Tree): string[] {
		const dir = skillDir(tree);
		if (dir === undefined) return ["no skills/init/SKILL.md in the tree; the bank this law guards is gone"];
		const problems = [
			...bankProblems(textOf(tree, `${dir}/references/questions.md`)),
			...ruleProblems(textOf(tree, `${dir}/references/draft.md`), textOf(tree, `${dir}/SKILL.md`)),
		];
		for (const cap of CAPS) {
			const lines = textOf(tree, `${dir}/${cap.path}`).split("\n").length;
			if (lines > cap.lines) problems.push(`${cap.path}: ${lines} > ${cap.lines} (${cap.why})`);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A bank section renamed: every set row then names a question no table defines.
		const dir = skillDir(tree) ?? "skills/init";
		const bank = textOf(tree, `${dir}/references/questions.md`);
		return withFiles(tree, { [`${dir}/references/questions.md`]: bank.replace("## Questions", "## The questions") });
	},
};
