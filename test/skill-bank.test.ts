/**
 * Structure guards for the `init` skill's two references.
 *
 * Both are prose the model reads and follows: `questions.md` is the bank, whose tables
 * decide which questions a repository state asks, and `draft.md` is the content rules a
 * draft is re-read against. Three kinds of drift are mechanical and therefore gated:
 *
 * - a set row naming a header the bank does not define, or the same header twice, which
 *   asks a question nobody wrote or asks one twice inside a four-question call;
 * - a prose rule creeping back into the bank, which is the duplication this skill was
 *   rebuilt to remove — the set is a lookup, so every "when" belongs to a table row;
 * - an option list longer than `question` accepts, or one spending a slot on the
 *   free-form escape the tool already adds, which refuses the call mid-interview.
 *
 * The caps are measured here, not quoted: a skill is prompt text, and a ceiling that
 * only ever rises is a document nobody edited.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";

const root = join(import.meta.dir, "..");
const skillDir = join(root, "skills", "init");

function read(path: string): string {
	return readFileSync(join(skillDir, path), "utf-8");
}

const bank = read("references/questions.md");
const rules = read("references/draft.md");
const skill = read("SKILL.md");

/** The cap `extensions/question/schema.ts` enforces, restated so this fails alike. */
const MAX_OPTIONS = 4;
const MIN_OPTIONS = 2;

/** A label the tool already provides, so offering it costs a real answer. */
const ESCAPE = /^(other|none of these|none|free-form)\b/i;

/** The three effects a modifier row may state, because a fourth is a rule that wants a row of its own. */
const EFFECTS = ["no call", "no call; assumptions", "drop: Isolation"];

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

/** The rows a section's first table holds, as trimmed cells: n columns split into n + 2. */
function rowsOf(section: string, columns: number): string[][] {
	const start = bank.indexOf(section);
	if (start < 0) throw new Error(`no section "${section}"`);
	const body = bank.slice(start + section.length).split("\n## ")[0] ?? "";
	const lines = body.split("\n").filter((line) => line.startsWith("|"));
	const separator = lines.findIndex((line) => /^\|[\s:|-]+\|$/.test(line));
	if (separator < 0) throw new Error(`no table under "${section}"`);
	return lines
		.slice(separator + 1)
		.map((line) => line.split("|").map((cell) => cell.trim()))
		.filter((cells) => cells.length === columns + 2);
}

/** A header cell's name, without the emphasis a table may use. */
function questionName(cell: string): string {
	return cell.replace(/[`*]/g, "");
}

describe("the init question bank", () => {
	const questions = rowsOf("## Questions", 4);
	const sets = rowsOf("## Default sets", 2);
	const modifiers = rowsOf("## Modifiers", 2);

	test("finds the three tables", () => {
		expect(questions.length).toBeGreaterThan(10);
		expect(sets.length).toBeGreaterThan(10);
		expect(modifiers.length).toBeGreaterThan(1);
	});

	test("every question declares a shape this file can read", () => {
		const offenders = questions
			.filter((row) => !/^(Free-form|Single-select:|Multi-select:)/.test(row[2] ?? ""))
			.map((row) => `${questionName(row[1] ?? "")}: ${row[2]}`);
		expect(offenders, "shape must start Free-form, Single-select:, or Multi-select:").toEqual([]);
	});

	test("every select question offers two to four options", () => {
		const offenders: string[] = [];
		for (const row of questions) {
			const shape = row[2] ?? "";
			if (shape.startsWith("Free-form")) continue;
			const count = optionsOf(shape).length;
			if (count < MIN_OPTIONS || count > MAX_OPTIONS) {
				offenders.push(`${questionName(row[1] ?? "")}: ${count} options`);
			}
		}
		expect(offenders, `a select question offers ${MIN_OPTIONS}–${MAX_OPTIONS} options`).toEqual([]);
	});

	test("no select question spends an option on the free-form escape", () => {
		const offenders = questions
			.filter((row) => !(row[2] ?? "").startsWith("Free-form"))
			.flatMap((row) => optionsOf(row[2] ?? "").map((option) => ({ row, option })))
			.filter(({ option }) => ESCAPE.test(option))
			.map(({ row, option }) => `${questionName(row[1] ?? "")}: ${option}`);
		expect(offenders, "the tool adds Other; never list it as an option").toEqual([]);
	});

	test("no select question repeats a label", () => {
		const offenders: string[] = [];
		for (const row of questions) {
			const options = optionsOf(row[2] ?? "").map((option) => option.toLowerCase());
			for (const option of options) {
				if (options.indexOf(option) !== options.lastIndexOf(option)) {
					offenders.push(`${questionName(row[1] ?? "")}: ${option}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("every set names three or four defined questions, none twice", () => {
		const defined = new Set(questions.map((row) => questionName(row[1] ?? "")));
		const offenders: string[] = [];
		for (const row of sets) {
			const asked = splitHeaders(row[2] ?? "");
			if (asked.length < 3 || asked.length > 4) {
				offenders.push(`${questionName(row[1] ?? "")}: asks ${asked.length}`);
			}
			for (const name of asked) {
				if (!defined.has(name)) offenders.push(`${questionName(row[1] ?? "")}: no question "${name}"`);
				if (asked.indexOf(name) !== asked.lastIndexOf(name)) {
					offenders.push(`${questionName(row[1] ?? "")}: "${name}" twice`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("every question is reachable from a set", () => {
		const asked = new Set(sets.flatMap((row) => splitHeaders(row[2] ?? "")));
		const orphans = questions.map((row) => questionName(row[1] ?? "")).filter((name) => !asked.has(name));
		expect(orphans, "a question no set asks is a question the interview can never reach").toEqual([]);
	});

	test("a modifier states one of the three effects, in its own words", () => {
		const offenders = modifiers.map((row) => row[2] ?? "").filter((effect) => !EFFECTS.includes(effect));
		expect(offenders, `effect is one of ${EFFECTS.join(" / ")}`).toEqual([]);
	});

	test("carries no prose after the intro paragraph", () => {
		// The bank is tables and headings only: a prose rule in it is a second copy of a
		// rule that belongs to the skill (procedure) or to `draft.md` (content).
		const lines = bank.split("\n");
		const body = lines.slice(lines.findIndex((line) => line.startsWith("## ")));
		const offenders = body.filter(
			(line) => line.trim() !== "" && !line.startsWith("|") && !line.startsWith("## ") && !line.startsWith("# "),
		);
		expect(offenders, "tables and headings only; a rule here has an owner elsewhere").toEqual([]);
	});
});

describe("the init content rules", () => {
	const ids = [...rules.matchAll(/^### (D\d+)$/gm)].map((match) => match[1]);
	const count = ids.length;

	test("are numbered D1..Dn with no gap and no repeat", () => {
		expect(count).toBeGreaterThan(15);
		expect(ids).toEqual(Array.from({ length: count }, (_, index) => `D${index + 1}`));
	});

	test("are cited as one range, and the range is the count", () => {
		// A range is the citation the plan makes, so a rule added without the range moving is
		// a rule no plan ever claims to have re-read.
		expect(skill).toContain(`\`D1\`–\`D${count}\``);
	});

	test("gives every rule one example of the failure it prevents", () => {
		const claims = [...rules.matchAll(/^### (D\d+)$/gm)].map((match) => match.index ?? 0);
		const offenders = claims
			.filter((start, index) => {
				const end = claims[index + 1] ?? rules.length;
				return !rules.slice(start, end).includes("- Bad:");
			})
			.map((start) => rules.slice(start, start + 4).split("\n")[0]);
		expect(offenders, "a rule without a bad→good pair is an opinion").toEqual([]);
	});
});

describe("the init skill's caps", () => {
	test("holds every file to its measured ceiling", () => {
		const offenders = CAPS.map((cap) => ({ cap, lines: read(cap.path).split("\n").length }))
			.filter(({ cap, lines }) => lines > cap.lines)
			.map(({ cap, lines }) => `${cap.path}: ${lines} > ${cap.lines} (${cap.why})`);
		expect(offenders, "a skill that grows pays for it by moving a fact to its owner").toEqual([]);
	});
});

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
