/**
 * Structure guards for the `design` skill.
 *
 * The page is a pass and the references are what it reads while running: the media a part is drawn in, the
 * record rules a part that moves money owes, the option schema and the pick, and the document template with
 * one worked example. Five kinds of drift are mechanical and therefore gated:
 *
 * - a file growing past its measured ceiling, which is how a pass page starts carrying facts its
 *   references already own;
 * - a reference nobody links, which is a fact no design pass reads;
 * - the pass losing its order, which is what makes "pick first, then draw" possible to get wrong quietly;
 * - the document losing a cell the pass demands — the strip, the authority, the five obligations, `Unmet`,
 *   the dispositions — which is how the skeleton and the gate drifted apart before;
 * - the skill naming this repository's own paths and commands, which would make it a document about one
 *   project rather than a packaged workflow.
 *
 * The caps are measured here, not quoted: a skill is prompt text, and a ceiling that only ever rises is a
 * document nobody edited. The description is the one line paid on every request, so it is held to the
 * budget `test/next-skill.test.ts` set for the same reason.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { posixPath } from "./helpers/files.ts";
import { descriptionOf, positions, skillTextIn } from "./helpers/skill.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "design"));

const skill = skillTextIn(skillDir, "SKILL.md");
const document = skillTextIn(skillDir, "references/doc.md");
const shape = skillTextIn(skillDir, "references/shape.md");
const money = skillTextIn(skillDir, "references/money.md");
const example = skillTextIn(skillDir, "references/example.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 101, why: "the pass only; the media, the options and the document live below it" },
	{ path: "references/feature.md", lines: 42, why: "the states table and the criteria rules, read at step three" },
	{ path: "references/shape.md", lines: 59, why: "one decision tree, six media and their checks, read once" },
	{ path: "references/money.md", lines: 27, why: "the record rules, opened only when a part writes money" },
	{ path: "references/options.md", lines: 51, why: "one schema, one bar, one pick, read once" },
	{ path: "references/doc.md", lines: 113, why: "one template, read while writing" },
	{ path: "references/example.md", lines: 103, why: "the worked example, opened on demand and not with the template" },
];

/**
 * What a session pays to draft a document: the pass and the four references it needs, without the example and
 * without the money rules. The trunk's four measured files summed to 340; the feature reference and the
 * section it serves are what bought 388, and that is the only rise this number takes — the criteria table and
 * the money annex it replaced are gone from the sum. From here it may only fall.
 */
const DRAFTING_BUDGET = 388;

/**
 * The files a drafting session reads, which are every capped file but the example.
 *
 * The example is outside the drafting budget on purpose: it may grow as long as the document needs, while the
 * set a session reads before drafting stays bounded. Its own cap still holds it — it is the file no request
 * pays for, not a file nobody measures.
 */
const DRAFTING_FILES = [
	"SKILL.md",
	"references/feature.md",
	"references/shape.md",
	"references/options.md",
	"references/doc.md",
];

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/**
 * Spellings that only this repository has. The skill has to run where they do not exist, so a path, a
 * command or a config file here is a fact about one project. Skill names are not on the list: a packaged
 * skill names its neighbours, and that is how a reader finds them.
 *
 * Every entry is unambiguous — no word a generic design document uses in its own right — because a gate
 * that fails honest prose gets deleted rather than obeyed.
 */
const THIS_REPOSITORY = ["bun run check", "extensions/", "lib/", "AGENTS.md", ".pi/", "bytefly"];

/** The pass, in the order a design runs it: the pick cannot come after the drawing. */
const STEPS = [
	"## 1. State the claim",
	"## 2. Read the evidence",
	"## 3. State the feature",
	"## 4. List what must remain true",
	"## 5. Place two to four options, and pick one",
	"## 6. Break it into parts, and draw what prose would blur",
	"## 7. Prove it, and red-team once",
	"## 8. Return the document",
];

/** The document's sections, in the order a reader judges the choice. */
const SECTIONS = ["## Problem", "## Decision", "## Shape", "## Proof", "## Not doing"];

/** Every fact the pass demands has a cell, and these are the cells. */
const CELLS = [
	"| The pick | What it costs | What would overturn it |",
	"## The feature",
	"| State | What the reader sees | What can be done |",
	"**Recovery.**",
	"**Done when.**",
	"**Not in this feature.**",
	"Must remain true",
	"Authority",
	"mandated",
	"chosen",
	"assumed",
	"Unmet",
	"| Finding | Disposition | Why |",
	"Owner · lifetime",
	"Fails how",
	"Repaired how",
	"Proved by",
];

/** The media a part may be drawn in: the pass has no list of kinds to classify by. */
const MEDIA = ["component graph", "sequence", "frame", "action table", "protocol delta", "record"];

/** The skills this one hands to, and the tool that gates the result where a project has it. */
const NEIGHBOURS = ["`next`", "`board-triage`", "`refactor`", "`plan`"];

describe("the design skill's ceilings", () => {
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

	test("a session drafting a document stays inside the trunk's budget", () => {
		const total = CAPS.filter((cap) => DRAFTING_FILES.includes(cap.path)).reduce((sum, cap) => sum + cap.lines, 0);
		expect(total, "a file that grows owes its lines to one that shrank, or it is not paid for").toBeLessThanOrEqual(
			DRAFTING_BUDGET,
		);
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

describe("the design skill's pass", () => {
	test("runs the eight steps in order", () => {
		const at = positions(skill, STEPS);
		expect(at, "a step is missing").not.toContain(-1);
		expect(at, "the pass is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("classifies no subject, because a design has parts and not kinds", () => {
		expect(skill.toLowerCase(), "a classifying step is the taxonomy coming back").not.toContain("classify the");
		expect(document, "the document declaring kinds would decide the drawing before the design exists").not.toContain(
			"Kinds:",
		);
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
	test("has its five sections, in the order a reader judges the choice", () => {
		const at = positions(document, SECTIONS);
		expect(at, "a section is missing").not.toContain(-1);
		expect(at, "the document is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("carries every cell the pass demands, so the gate and the skeleton cannot drift apart", () => {
		const missing = CELLS.filter((cell) => !document.includes(cell));
		expect(missing, "a fact the pass asks for with nowhere to land is the defect this skill was rebuilt for").toEqual(
			[],
		);
	});

	test("ships a worked example, beside the template rather than inside it", () => {
		expect(example, "the example is what teaches the skeleton").toContain("take a card payment once per order");
		expect(example, "an example that reads as a prescription becomes the template").toContain(
			"the layers below are the example's",
		);
		expect(document, "the template is what a drafting session pays for; the example is opened on demand").not.toContain(
			"take a card payment once per order",
		);
	});

	test("draws a graph and a walk, in the media's own characters", () => {
		expect(example, "the component graph lost its edges").toContain("─▶");
		expect(example, "the sequence lost its label").toContain("`sequence`");
	});
});

describe("the media a part is drawn in", () => {
	test("names all six, so the pass can ask for any of them", () => {
		const missing = MEDIA.filter((medium) => !shape.includes(medium));
		expect(missing, "a medium the reference cannot name is one no part is drawn in").toEqual([]);
	});

	test("asks the one question that replaces a classification", () => {
		expect(shape).toContain("would a competent builder misbuild this part");
		expect(shape, "a part that writes money is sent to the record rules rather than told them twice").toContain(
			"references/money.md",
		);
		expect(money, "the money rules are owed by the record medium and live in one place").toContain("minor units");
		expect(money, "a correction is a reversal, never an update").toContain("reversal");
	});
});

describe("the design skill stays generic", () => {
	test("names no path, command or config file that only this repository has", () => {
		const offenders = ["SKILL.md", ...readdirSync(join(skillDir, "references")).map((file) => `references/${file}`)]
			.filter((path) => path.endsWith(".md"))
			.filter((path) => THIS_REPOSITORY.some((token) => skillTextIn(skillDir, path).includes(token)))
			.map((path) => path);
		expect(offenders, "a packaged skill must run where these do not exist").toEqual([]);
	});
});
