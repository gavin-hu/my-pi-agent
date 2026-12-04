/**
 * Structure guards for the `design` skill.
 *
 * The page is a process and the three references are what it reads while running: the kinds and
 * their forces, the options and the pick, and the document template. Four kinds of drift are
 * mechanical and therefore gated:
 *
 * - a page growing past its measured ceiling, which is how a process page starts carrying facts
 *   its references already own;
 * - a reference nobody links, which is a fact no design pass reads;
 * - the process losing its order, which is what makes "pick first, then draw" possible to get
 *   wrong quietly — a document drawn before an option is chosen cannot be argued with;
 * - the skill naming this repository's own paths and commands, which would make it a document
 *   about one project rather than a packaged workflow.
 *
 * The caps are measured here, not quoted: a skill is prompt text, and a ceiling that only ever
 * rises is a document nobody edited. The description is the one line paid on every request, so it
 * is held to the budget `test/next-skill.test.ts` set for the same reason.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { posixPath } from "./helpers/files.ts";
import { textOf } from "./helpers/scan.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "design"));

/** A file under the skill directory, read through the tree's one text cache. */
function skillFile(path: string): string {
	return textOf(join(skillDir, path));
}

const skill = skillFile("SKILL.md");
const document = skillFile("references/doc.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 120, why: "the process only; the kinds, the options and the template live below it" },
	{ path: "references/kinds.md", lines: 60, why: "six kinds and seven force classes, read once" },
	{ path: "references/options.md", lines: 60, why: "the axes and the bar, read once" },
	{ path: "references/doc.md", lines: 100, why: "one template with one worked example, read while writing" },
];

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/**
 * Spellings that only this repository has. The skill has to run where they do not exist, so a
 * path, a command or a config file here is a fact about one project. Skill names are not on the
 * list: a packaged skill names its neighbours, and that is how a reader finds them.
 *
 * Every entry is unambiguous — no word a generic design document uses in its own right — because a
 * gate that fails honest prose gets deleted rather than obeyed.
 */
const THIS_REPOSITORY = ["bun run check", "extensions/", "lib/", "AGENTS.md", ".pi/", "bytefly"];

/** The process, in the order a design pass does it: the pick cannot come after the drawing. */
const STEPS = [
	"## 1. State the question",
	"## 2. Classify the subject",
	"## 3. Read the vocabulary, then the tree",
	"## 4. List the forces",
	"## 5. Sketch two to four options",
	"## 6. Pick one, and what would overturn it",
	"## 7. Draw the two halves",
	"## 8. Red team once",
	"## 9. Return the document",
];

/** The document's sections, in the order a reader judges the choice. */
const SECTIONS = ["## Problem", "## Decision", "## Structure", "## Visual", "## Not doing"];

/** The kinds a design is classified by: both the process and the lookup name all six. */
const KINDS = ["structural", "visual", "interaction", "interface", "data", "content"];

/** The skills this one hands to, and the tool that gates the result where a project has it. */
const NEIGHBOURS = ["`next`", "`board-triage`", "`refactor`", "`plan`"];

/** The description, without its frontmatter quotes. */
function descriptionOf(text: string): string {
	const opener = 'description: "';
	const start = text.indexOf(opener);
	if (start < 0) throw new Error("no description in the frontmatter");
	const from = start + opener.length;
	return text.slice(from, text.indexOf('"\n', from));
}

/** Where each needle sits, which is what an ordering assertion reads. */
function positions(text: string, needles: readonly string[]): number[] {
	return needles.map((needle) => text.indexOf(needle));
}

describe("the design skill's ceilings", () => {
	test("every file stays under its cap", () => {
		const offenders = CAPS.map((cap) => ({ cap, lines: skillFile(cap.path).split("\n").length }))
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

describe("the design skill's references", () => {
	const references = readdirSync(join(skillDir, "references")).filter((file) => file.endsWith(".md"));

	test("finds the references", () => {
		expect(references, "a scan that stopped matching would make every case below vacuous").not.toEqual([]);
	});

	test("links every reference, and every link resolves", () => {
		const linked = [...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1]);
		expect([...new Set(linked)].sort(), "a fact nobody links is a fact no design pass reads").toEqual(
			[...references].sort(),
		);
		for (const file of references) {
			expect(existsSync(join(skillDir, "references", file)), `${file} is linked and missing`).toBe(true);
		}
	});
});

describe("the design skill's process", () => {
	test("runs the nine steps in order", () => {
		const at = positions(skill, STEPS);
		expect(at, "a step is missing").not.toContain(-1);
		expect(at, "the process is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("names the kinds it classifies by", () => {
		const kinds = skillFile("references/kinds.md");
		const missing = KINDS.filter((kind) => !skill.includes(kind) || !kinds.includes(kind));
		expect(missing, "a kind the process cannot name is one it cannot ask about").toEqual([]);
	});

	test("hands to its neighbours, so no two skills claim the same job", () => {
		const missing = NEIGHBOURS.filter((name) => !skill.includes(name));
		expect(missing, "a neighbour this skill never mentions").toEqual([]);
	});

	test("says it writes nothing, because a design pass is read-only", () => {
		expect(skill, "the one rule a reader must be able to trust").toContain("writes nothing");
	});
});

describe("the design document", () => {
	test("has five sections, in the order a reader judges the choice", () => {
		const at = positions(document, SECTIONS);
		expect(at, "a section is missing").not.toContain(-1);
		expect(at, "the document is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("draws both halves, and the process says to", () => {
		for (const half of ["`Structure`", "`Visual`"]) {
			expect(skill, `${half} is not named in the process`).toContain(half);
		}
		expect(document, "the template's structural half lost its edge list").toContain("─▶");
		expect(document, "the template's visual half lost its states").toContain("**States:**");
	});
});

describe("the design skill stays generic", () => {
	test("names no path, command or config file that only this repository has", () => {
		const offenders = ["SKILL.md", ...readdirSync(join(skillDir, "references")).map((file) => `references/${file}`)]
			.filter((path) => path.endsWith(".md"))
			.filter((path) => THIS_REPOSITORY.some((token) => skillFile(path).includes(token)))
			.map((path) => path);
		expect(offenders, "a packaged skill must run where these do not exist").toEqual([]);
	});
});
