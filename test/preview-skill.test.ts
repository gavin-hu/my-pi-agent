/**
 * Structure guards for the `preview` skill.
 *
 * `skill-docs` holds the page and its index row, and `skill-bank` holds the cross-skill invariants; what
 * is left, and what this file pins, is the part a preview round is worth: three measured caps, the pass's
 * order (the shot cannot come before the frame), the interface it promises a person (a pick or a markup,
 * one question, at most four sheets), the capture contract's own words, and the rule that keeps it runnable
 * in a project this repository knows nothing about.
 *
 * The caps are measured here, not quoted: the file's line count is the number the case compares, so a
 * ceiling quoted in prose would be a number nobody edits. The description is the one line paid on every
 * request, so it carries the same 400-character budget `test/design-skill.test.ts` set.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { posixPath } from "./helpers/files.ts";
import { descriptionOf, positions, skillTextIn } from "./helpers/skill.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "preview"));

const skill = skillTextIn(skillDir, "SKILL.md");
const capture = skillTextIn(skillDir, "references/capture.md");
const sheet = skillTextIn(skillDir, "references/sheet.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 100, why: "the pass only; the matrix and the sheet live below it" },
	{ path: "references/capture.md", lines: 85, why: "the cell, the caps and seven rules, read once per round" },
	{ path: "references/sheet.md", lines: 60, why: "one image, one table and the ids, read while editing" },
];

/** What one round costs to draft: the pass and both references, read before the first shot. */
const DRAFTING_BUDGET = 245;

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/**
 * Spellings only this repository has. A packaged skill runs where they do not exist, so a path, a command
 * or a config file here would be a fact about one checkout. Skill names are not on the list: naming a
 * neighbour is how a reader finds it, and `skill-docs` already holds that rule.
 */
const THIS_REPOSITORY = ["extensions/", "lib/", "AGENTS.md", ".pi/", "bytefly", "bun run check"];

/** The pass, in the order a round runs it: the shot cannot come before the frame. */
const STEPS = [
	"## 0. Look for an option that already exists",
	"## 1. Frame the choice",
	"## 2. Render from the product's assets",
	"## 3. Shoot the cells",
	"## 4. Sheet it, four images at most",
	"## 5. Ask once",
	"## 6. Prove the pick on the route that ships",
	"## 7. Clean, and hand the decision on",
];

/** The interface the reply promises a person, and the neighbours that keep it from claiming their work. */
const INTERFACE = ["writes", "pick", "markup", "question", "four"];
const NEIGHBOURS = ["`design`", "`plan`", "`refactor`", "`next`", "`board-triage`"];

/** Every rule the shooter owes, by the word that makes the rule checkable. */
const CONTRACT = ["ready", "fonts", "resize", "rAF", "scale", "reduced motion", "manifest"];

/** What makes a sheet a comparison rather than a gallery. */
const SHEET = ["opt-", "met", "shot id", "four"];

describe("the preview skill's ceilings", () => {
	test("every file stays under its cap", () => {
		const offenders = CAPS.map((cap) => ({ cap, lines: skillTextIn(skillDir, cap.path).split("\n").length }))
			.filter(({ cap, lines }) => lines > cap.lines)
			.map(({ cap, lines }) => `${cap.path}: ${lines} > ${cap.lines} (${cap.why})`);
		expect(offenders, "split the file, or move a fact between them; never raise the number").toEqual([]);
	});

	test("a round's reading stays inside its budget", () => {
		const total = CAPS.reduce((sum, cap) => sum + cap.lines, 0);
		expect(total, "a file that grows owes its lines to one that shrank").toBeLessThanOrEqual(DRAFTING_BUDGET);
	});

	test("the description stays short, because it is paid on every request", () => {
		const description = descriptionOf(skill);
		expect(description.length).toBeGreaterThan(0);
		expect(description.length, "the description is always-on prompt text").toBeLessThanOrEqual(DESCRIPTION_LIMIT);
	});
});

describe("the preview skill's references", () => {
	const references = readdirSync(join(skillDir, "references")).filter((file) => file.endsWith(".md"));

	test("finds the references", () => {
		expect(references, "a scan that stopped matching would make every case below vacuous").not.toEqual([]);
	});

	test("links every reference, and every link resolves", () => {
		const linked = [...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1]);
		expect([...new Set(linked)].sort(), "a fact nobody links is a fact no round reads").toEqual(
			[...references].sort(),
		);
		for (const file of references) {
			expect(existsSync(join(skillDir, "references", file)), `${file} is linked and missing`).toBe(true);
		}
	});
});

describe("the preview skill's pass", () => {
	test("runs its steps in the order a round needs", () => {
		const at = positions(skill, STEPS);
		expect(at, "a step is missing").not.toContain(-1);
		expect(at, "the pass is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("promises the interface a person gets back", () => {
		const missing = INTERFACE.filter((word) => !skill.includes(word));
		expect(missing, "a reply that does not promise a pick or a markup is a screenshot with a paragraph").toEqual([]);
	});

	test("hands to its neighbours, so no two skills claim the same job", () => {
		const missing = NEIGHBOURS.filter((name) => !skill.includes(name));
		expect(missing, "a neighbour this skill never mentions").toEqual([]);
	});

	test("says it writes, because it is the one skill that does", () => {
		expect(skill, "the harness and the sheets are files, and the pass has to say so").toContain("It writes");
	});
});

describe("the capture contract", () => {
	test("names every rule a shooter owes", () => {
		const missing = CONTRACT.filter((word) => !capture.includes(word));
		expect(missing, "a rule the reference cannot name is a rule no round applies").toEqual([]);
	});

	test("keeps the person to four images, inside the caps", () => {
		expect(capture, "the cap is the person's attention, and it is stated where the matrix is").toContain("four");
		expect(capture, "the worst case is arithmetic a reader can check").toContain("4 × 3 × 3");
	});
});

describe("the sheet", () => {
	test("carries an id, a verdict and the ceiling", () => {
		const missing = SHEET.filter((word) => !sheet.includes(word));
		expect(missing, "a sheet without an id cannot be answered with a markup").toEqual([]);
	});
});

describe("the preview skill stays generic", () => {
	test("names no path, command or config file that only this repository has", () => {
		const offenders = CAPS.map((cap) => cap.path)
			.filter((path) => THIS_REPOSITORY.some((token) => skillTextIn(skillDir, path).includes(token)))
			.map((path) => path);
		expect(offenders, "a packaged skill must run where these do not exist").toEqual([]);
	});
});
