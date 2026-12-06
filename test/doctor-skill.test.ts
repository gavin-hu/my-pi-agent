/**
 * Structure guards for the `doctor` skill.
 *
 * `SKILL.md` is the procedure and `references/checks.md` is the table it reads while running: one
 * row per check, the probe the session runs, the condition that makes a finding, and the one door
 * that fixes it. Four kinds of drift are mechanical and therefore gated:
 *
 * - a row whose prose names a tool or command the package does not register, which is a check no
 *   session can run — the failure the skill exists to report, in the skill itself;
 * - a row with no owner link, or one that points at a page that is gone, which is an action with no
 *   page to read afterwards;
 * - a page growing past its measured ceiling, which is how a procedure starts carrying the facts its
 *   reference owns.
 *
 * The caps are measured here, not quoted: a skill is prompt text, and a ceiling that only ever
 * rises is a document nobody edited. The description is the one line paid on every request, so it
 * is held to the budget `test/next-skill.test.ts` set for the same reason.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { ROOT_TOOL_NAMES } from "../extensions/worktree/root-tools.ts";
import { posixPath } from "./helpers/files.ts";
import { registeredTools } from "./helpers/registered.ts";
import { descriptionOf, positions, skillTextIn } from "./helpers/skill.ts";
import { manifest, registeredSurface } from "./helpers/surface.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "doctor"));

const skill = skillTextIn(skillDir, "SKILL.md");
const checks = skillTextIn(skillDir, "references/checks.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 120, why: "the procedure only; the checks live in the reference" },
	{ path: "references/checks.md", lines: 150, why: "ten rows and the rules for reading one" },
];

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/** The procedure, in the order a checkup runs it: a report cannot precede the probe it reports. */
const STEPS = [
	"## 1. Take the request",
	"## 2. Probe, never guess",
	"## 3. Rank the findings",
	"## 4. Report",
	"## 5. Stop",
];

/** The table's columns, in the order a reader argues with a row: check, probe, condition, door. */
const COLUMNS = ["Check", "Probe", "Finding when", "Action"];

/** The skills this one hands to, so no two claim the same job. */
const NEIGHBOURS = ["`next`", "`board-triage`", "`refactor`", "`design`", "`plan`"];

/** The report's marks, which the procedure defines and the table's conditions fill. */
const MARKS = ["`✓`", "`✕`", "`!`", "`?`"];

/** Numbers a suite owns: a size bar is measured, never restated in a shipped skill. */
const OWNED_NUMBERS = /\b(?:600|400)\b/;

/** One table row, as its trimmed cells. */
function rowsOf(text: string, section: string): string[][] {
	const start = text.indexOf(section);
	if (start < 0) throw new Error(`no section "${section}"`);
	const body = text.slice(start + section.length).split("\n## ")[0] ?? "";
	const lines = body.split("\n").filter((line) => line.startsWith("|"));
	const separator = lines.findIndex((line) => /^\|[\s:|-]+\|$/.test(line));
	if (separator < 0) throw new Error(`no table under "${section}"`);
	return lines.slice(separator + 1).map((line) =>
		line
			.split("|")
			.slice(1, -1)
			.map((cell) => cell.trim()),
	);
}

/** The header of the first table under a section, as its trimmed cells. */
function headerOf(text: string, section: string): string[] {
	const start = text.indexOf(section);
	if (start < 0) throw new Error(`no section "${section}"`);
	const line = text
		.slice(start + section.length)
		.split("\n")
		.find((candidate) => candidate.startsWith("|"));
	return (line ?? "")
		.split("|")
		.slice(1, -1)
		.map((cell) => cell.trim());
}

/** Every table row the skill ships, session and repo, with the section it sits under. */
function allRows(): Array<{ where: string; cells: string[] }> {
	return ["## Session", "## Repo"].flatMap((section) =>
		rowsOf(checks, section).map((cells) => ({ where: `${section} ${cells[0] ?? "?"}`, cells })),
	);
}

/** Every code span in a row's cells. */
function spansOf(cells: readonly string[]): string[] {
	return cells.flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? ""));
}

/** The commands every manifest entry registers, by loading each factory once. */
let commandsPromise: Promise<Set<string>> | undefined;

function registeredCommands(): Promise<Set<string>> {
	commandsPromise ??= (async () => {
		const names = new Set<string>();
		for (const entry of manifest) {
			const { commands } = await registeredSurface(entry);
			for (const name of commands) names.add(name);
		}
		return names;
	})();
	return commandsPromise;
}

/** The tools the model is handed: this pack's registrations plus Pi's path tools. */
let toolsPromise: Promise<Set<string>> | undefined;

function registeredToolNames(): Promise<Set<string>> {
	toolsPromise ??= (async () => {
		const names = new Set<string>((await registeredTools()).map((tool) => tool.name));
		for (const name of ROOT_TOOL_NAMES) names.add(name);
		return names;
	})();
	return toolsPromise;
}

/**
 * What a code span claims, when it claims anything.
 *
 * `board({ action: "state" })` and a bare `board` name a tool; `/lead take` names a command; a
 * span with a space, a dot, or a flag is prose (`pi --version`, `bytefly.json`) and claims nothing
 * this file can check.
 */
function claimOf(span: string): { kind: "tool" | "command"; name: string } | undefined {
	const command = /^\/([a-z][a-z0-9-]*)/.exec(span);
	if (command?.[1] !== undefined) return { kind: "command", name: command[1] };
	const call = /^([a-z_][a-z0-9_]*)\(\{/.exec(span);
	if (call?.[1] !== undefined) return { kind: "tool", name: call[1] };
	if (/^[a-z_][a-z0-9_]*$/.test(span)) return { kind: "tool", name: span };
	return undefined;
}

describe("the doctor skill's ceilings", () => {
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

	test("restates no number a suite owns", () => {
		const offenders = ["SKILL.md", "references/checks.md"]
			.filter((path) => OWNED_NUMBERS.test(skillTextIn(skillDir, path)))
			.map((path) => path);
		expect(offenders, "a bar belongs to the suite that measures it, not to a shipped skill").toEqual([]);
	});
});

describe("the doctor skill's reference", () => {
	const references = readdirSync(join(skillDir, "references")).filter((file) => file.endsWith(".md"));

	test("finds the reference", () => {
		expect(references, "a scan that stopped matching would make every case below vacuous").not.toEqual([]);
	});

	test("links every reference, and every link resolves", () => {
		const linked = [...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1]);
		expect(linked.sort(), "a fact nobody links is a fact no checkup reads").toEqual([...references].sort());
		for (const file of references) {
			expect(existsSync(join(skillDir, "references", file)), `${file} is linked and missing`).toBe(true);
		}
	});
});

describe("the doctor skill's procedure", () => {
	test("runs the five steps in order", () => {
		const at = positions(skill, STEPS);
		expect(at, "a step is missing").not.toContain(-1);
		expect(at, "the procedure is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("names the marks its report carries", () => {
		const missing = MARKS.filter((mark) => !skill.includes(mark));
		expect(missing, "a mark the procedure does not name is one the report cannot use").toEqual([]);
	});

	test("hands to its neighbours, so no two skills claim the same job", () => {
		const missing = NEIGHBOURS.filter((name) => !skill.includes(name));
		expect(missing, "a neighbour this skill never mentions").toEqual([]);
	});

	test("says it writes nothing, because a checkup is read-only", () => {
		expect(skill, "the one rule a reader must be able to trust").toContain("writes nothing");
	});
});

describe("the check table", () => {
	const rows = allRows();

	test("finds both halves of the table", () => {
		expect(rows.length, "a table that stopped matching would make every case below vacuous").toBeGreaterThan(8);
	});

	test("declares the four columns", () => {
		for (const section of ["## Session", "## Repo"]) {
			expect(headerOf(checks, section), `${section}: the header a row is read against`).toEqual(COLUMNS);
		}
	});

	test("gives every row a distinct check, a probe, and a finding condition", () => {
		const names = rows.map(({ cells }) => cells[0] ?? "");
		const offenders = rows
			.filter(({ cells }) => (cells[1] ?? "") === "" || (cells[2] ?? "") === "")
			.map(({ where }) => `${where}: a row with no probe or no condition`);
		expect(offenders).toEqual([]);
		expect(new Set(names).size, "two rows with one check name").toBe(names.length);
	});

	test("gives every row exactly one owner link, and every link resolves", () => {
		const offenders = rows.flatMap(({ where, cells }) => {
			const links = [...(cells[3] ?? "").matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1] ?? "");
			if (links.length !== 1) return [`${where}: ${links.length} owner links`];
			return links
				.filter((link) => !existsSync(join(skillDir, "references", link.split("#")[0] ?? "")))
				.map((link) => `${where}: ${link} does not resolve`);
		});
		expect(offenders, "an action with no page to read afterwards").toEqual([]);
	});

	test("names only tools and commands the package registers", async () => {
		const tools = await registeredToolNames();
		const commands = await registeredCommands();
		const claims = rows.flatMap(({ where, cells }) =>
			spansOf(cells)
				.map(claimOf)
				.filter((claim) => claim !== undefined)
				.map((claim) => ({ ...claim, where })),
		);
		// A reader that stopped recognising a call shape would make every case below vacuous.
		expect(claims.length, "no row names a tool or a command").toBeGreaterThan(5);
		expect(
			claims.filter((claim) => claim.kind === "command").length,
			"no action names a command a person types",
		).toBeGreaterThan(0);
		const offenders = claims
			.filter((claim) => !(claim.kind === "tool" ? tools : commands).has(claim.name))
			.map((claim) => `${claim.where}: ${claim.kind} "${claim.name}" is not registered`);
		expect(offenders, "a check the session cannot run is the failure this skill reports").toEqual([]);
	});
});

/** One row of the specimen: the mark it carries, and the label it gives its check. */
interface SampleRow {
	mark: string;
	label: string;
}

/** The report §4 prints: the header above the first rule, the rows between, the closing line under the last. */
interface ReportSample {
	header: string;
	rows: SampleRow[];
	actions: number;
	closing: string;
}

/**
 * The marks from worst to best, as §4's **Header** bullet orders a half's mark: `✕` over `!` over
 * `?` over `✓`. A half reads the worst mark among its own rows, and `?` outranks `✓` so an unread
 * row is never shown as clear.
 */
const SEVERITY = ["✓", "?", "!", "✕"];

/** The half each table section speaks for, in the word §4's header prints for it. */
const HALVES: ReadonlyArray<{ section: string; word: string }> = [
	{ section: "## Session", word: "session" },
	{ section: "## Repo", word: "repo" },
];

/** A check's label in the report: its name lowercased, spaces as `-`, so `Doc set` reads `doc-set`. */
function labelOfCheck(name: string): string {
	return name.toLowerCase().replaceAll(" ", "-");
}

/** The rank a mark carries, in the order `SEVERITY` states. */
function rankOf(mark: string): number {
	return SEVERITY.indexOf(mark);
}

/** The worst mark among a set of ranks: the one a half's header carries. */
function worstOf(ranks: readonly number[]): string | undefined {
	return ranks.length === 0 ? undefined : SEVERITY[Math.max(...ranks)];
}

/**
 * The fenced block under `## 4. Report`, read as the specimen it shows.
 *
 * The rules are the frame: the header is the line above the first, the rows sit between the two,
 * and the closing line is the one below the last. A block that has moved or lost its rules is not a
 * specimen, and answering `undefined` is what makes the case below fail loudly rather than pass.
 */
function reportSampleOf(text: string): ReportSample | undefined {
	const start = text.indexOf("## 4. Report");
	if (start < 0) return undefined;
	const body = text.slice(start).split("\n## ")[0] ?? "";
	const fenced = /```text\n([\s\S]*?)```/u.exec(body)?.[1];
	if (fenced === undefined) return undefined;
	const lines = fenced.split("\n");
	const rules = lines.flatMap((line, at) => (/^─{3,}$/u.test(line.trim()) ? [at] : []));
	const first = rules[0];
	const last = rules.at(-1);
	if (first === undefined || last === undefined || last - first < 2) return undefined;
	const inner = lines.slice(first + 1, last);
	const rows = inner.flatMap((line) => {
		const matched = /^([✓✕!?])\s+(\S+)\s+\S/u.exec(line);
		if (matched?.[1] === undefined || matched[2] === undefined) return [];
		return [{ mark: matched[1], label: matched[2] }];
	});
	return {
		header: lines[first - 1] ?? "",
		rows,
		actions: inner.filter((line) => /^\s+→/u.test(line)).length,
		closing: lines[last + 1] ?? "",
	};
}

/** Every check's label, with the half that owns it, as `checks.md` states both. */
function halvesOfChecks(): Map<string, string> {
	const halves = new Map<string, string>();
	for (const { section, word } of HALVES) {
		for (const cells of rowsOf(checks, section)) {
			const name = cells[0];
			if (name !== undefined) halves.set(labelOfCheck(name), word);
		}
	}
	return halves;
}

describe("the report sample", () => {
	const halves = halvesOfChecks();
	const sample = (): ReportSample => {
		const found = reportSampleOf(skill);
		if (found === undefined) throw new Error("§4 prints no fenced specimen to read");
		return found;
	};

	test("finds the specimen, so every case below is not vacuous", () => {
		const found = reportSampleOf(skill);
		expect(found, "the fenced block §4 prints").toBeDefined();
		expect(found?.rows.length ?? 0, "a specimen with no row shows nothing").toBeGreaterThanOrEqual(4);
		expect(found?.closing ?? "", "the closing line under the last rule").toMatch(/^\d+ findings/u);
	});

	test("labels every row with a check the table names", () => {
		const unknown = sample()
			.rows.filter((row) => !halves.has(row.label))
			.map((row) => row.label);
		expect(unknown, "a label no check answers to is a row the table cannot rank or place").toEqual([]);
	});

	test("marks each half with the worst of its own rows", () => {
		const { header, rows } = sample();
		// A row whose label names no check belongs to no half, so it would drop out of the worst-of
		// below and let the case pass on a header nothing contradicts — the vacuity this asserts away.
		const unroutable = rows.filter((row) => !halves.has(row.label)).map((row) => row.label);
		expect(unroutable, "a row no half can claim cannot be counted into one").toEqual([]);
		const stated = [...header.matchAll(/\b(session|repo)\s+([✓✕!?])/gu)].flatMap((matched) =>
			matched[1] === undefined || matched[2] === undefined ? [] : [{ word: matched[1], mark: matched[2] }],
		);
		expect(stated.length, "a header naming no half carries no mark to check").toBeGreaterThan(0);
		const offenders = stated.flatMap(({ word, mark }) => {
			const ranks = rows.flatMap((row) => (halves.get(row.label) === word ? [rankOf(row.mark)] : []));
			const want = worstOf(ranks) ?? "✓";
			return want === mark ? [] : [`${word} reads ${mark}, and its own rows make it ${want}`];
		});
		expect(offenders, "the header is the worst mark of the half's rows, as §4 states").toEqual([]);
	});

	test("counts the rows in its closing line", () => {
		const { rows, actions, closing } = sample();
		const counts = /^(\d+) findings · (\d+) actions · (\d+) check unread/u.exec(closing);
		expect(counts?.length ?? 0, "the closing line states findings, actions and unread checks").toBe(4);
		const findings = rows.filter((row) => row.mark === "✕" || row.mark === "!").length;
		const unread = rows.filter((row) => row.mark === "?").length;
		expect(Number(counts?.[1] ?? -1), "findings")
			.toBe(findings);
		expect(Number(counts?.[2] ?? -1), "actions").toBe(actions);
		expect(Number(counts?.[3] ?? -1), "unread").toBe(unread);
	});
});
