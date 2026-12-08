/**
 * Structure guards for the `design` skill.
 *
 * The page is a pass and the references are what it reads while running: the states a feature owes, the
 * media a part is drawn in, the record rules a part that moves money owes, the option schema and the pick,
 * and the document template with one worked example. Six kinds of drift are mechanical and therefore gated:
 *
 * - a file growing past its measured ceiling, which is how a pass page starts carrying facts its
 *   references already own;
 * - a reference nobody links, which is a fact no design pass reads;
 * - the pass losing its order, which is what makes "pick first, then draw" possible to get wrong quietly;
 * - the document losing a cell the pass demands — the strip, the feature's states, the authority, the five
 *   obligations, `Unmet`, the dispositions, the rollout signal — which is how the skeleton and the gate
 *   drifted apart before;
 * - the document ceasing to be self-contained: a script, a fetch, or a second style block turns the one
 *   file a pass returns into something that needs a network;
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
import { WEB_THEME_TOKENS } from "../lib/surface/web/tokens.ts";
import { posixPath } from "./helpers/files.ts";
import { descriptionOf, positions, skillTextIn } from "./helpers/skill.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "design"));

const skill = skillTextIn(skillDir, "SKILL.md");
const document = skillTextIn(skillDir, "references/doc.html");
const example = skillTextIn(skillDir, "references/example.html");
const shape = skillTextIn(skillDir, "references/shape.md");
const money = skillTextIn(skillDir, "references/money.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 102, why: "the pass only; the states, the media, the options live below it" },
	{ path: "references/feature.md", lines: 42, why: "the states table and the criteria rules, read at step three" },
	{ path: "references/shape.md", lines: 64, why: "one decision tree, six media, their checks and their notation" },
	{ path: "references/money.md", lines: 27, why: "the record rules, opened only when a part writes money" },
	{ path: "references/options.md", lines: 51, why: "one schema, one bar, one pick, read once" },
	{ path: "references/doc.html", lines: 189, why: "the template: the style is copied, the body is written" },
	{
		path: "references/example.html",
		lines: 169,
		why: "the worked example, opened on demand and not with the template",
	},
];

/**
 * The template's two halves, measured apart.
 *
 * A drafting session copies the style block and reads the body, so the CSS is a ceiling of its own: counting
 * it as prompt text would let a design pass pay for colours it never has to understand, and excluding the
 * whole file would let the body grow unbounded behind a pretty sheet.
 */
const DOC_STYLE_CAP = 67;
const DOC_BODY_CAP = 116;

/**
 * What a session pays to draft a document: the pass and the four references it needs, without the example and
 * without the money rules, with the template counted at its body rather than its sheet. The trunk's four
 * measured files summed to 340; the feature reference and the section it serves bought 388, and folding the
 * template's CSS out of the sum brings it to 378. From here it may only fall.
 */
const DRAFTING_BUDGET = 378;

const DRAFTING_FILES = [
	"SKILL.md",
	"references/feature.md",
	"references/shape.md",
	"references/options.md",
	"references/doc.html",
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

/** The pass, in the order a design runs it: the feature cannot come after the mechanism. */
const STEPS = [
	"## 1. State the claim",
	"## 2. Read the evidence",
	"## 3. State the feature",
	"## 4. List what must remain true",
	"## 5. Place two to four options, and pick one",
	"## 6. Break it into parts, and draw what prose would blur",
	"## 7. Bind the rollout, and prove it",
	"## 8. Write the document, and open it",
];

/** The document's sections, in the order a reader judges the choice. */
const SECTIONS = [
	'<h2 id="feature">',
	'<h2 id="why">',
	'<h2 id="constraints">',
	'<h2 id="decision">',
	'<h2 id="mechanism">',
	'<h2 id="rollout">',
	'<h2 id="risks">',
	'<h2 id="verification">',
	'<h2 id="scope">',
	'<h2 id="appendix">',
];

/** Every fact the pass demands has a cell, and these are the cells. */
const CELLS = [
	"The pick",
	"What it costs",
	"What would overturn it",
	"What the reader sees",
	"What can be done",
	"Recovery.",
	"Done when.",
	"Not in this feature.",
	"Must remain true",
	"Authority · source",
	"mandated",
	"chosen",
	"assumed",
	"Unmet.",
	"<th>Finding</th><th>Disposition</th>",
	"Owner · lifetime",
	"Fails how",
	"Repaired how",
	"Proved by",
	"Turn it off if.",
	"<tr><td>security</td>",
	"Measured by.",
	"assumption",
];

/** The media a part may be drawn in: the pass has no list of kinds to classify by. */
const MEDIA = ["component graph", "sequence", "frame", "action table", "protocol delta", "record"];

/** The skills this one hands to, and the tool that gates the result where a project has it. */
const NEIGHBOURS = ["`next`", "`board-triage`", "`refactor`", "`plan`"];

/** A file's lines, the way the ceilings have always counted them. */
function linesOf(text: string): number {
	return text.split("\n").length;
}

/** The lines between two markers, both included: a block a reader copies rather than reads. */
function between(text: string, open: string, close: string): string[] {
	const lines = text.split("\n");
	const start = lines.findIndex((line) => line.includes(open));
	if (start < 0) return [];
	const end = lines.findIndex((line, at) => at > start && line.includes(close));
	return lines.slice(start, end < 0 ? lines.length : end + 1);
}

/** The template's body: what a drafting session reads, without the sheet it copies. */
function bodyOfTemplate(): string[] {
	const lines = document.split("\n");
	const start = lines.findIndex((line) => line.includes("<body>"));
	return lines.slice(start < 0 ? 0 : start);
}

describe("the design skill's ceilings", () => {
	test("every file stays under its cap", () => {
		const offenders = CAPS.map((cap) => ({ cap, lines: linesOf(skillTextIn(skillDir, cap.path)) }))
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
		const total = CAPS.filter((cap) => DRAFTING_FILES.includes(cap.path)).reduce(
			(sum, cap) => sum + (cap.path === "references/doc.html" ? DOC_BODY_CAP : cap.lines),
			0,
		);
		expect(total, "a file that grows owes its lines to one that shrank, or it is not paid for").toBeLessThanOrEqual(
			DRAFTING_BUDGET,
		);
	});
});

describe("the template's palette", () => {
	/** The tokens the document paints with, each held to the palette that owns it. */
	const WORN = [
		"--canvas",
		"--surface",
		"--text",
		"--muted",
		"--dim",
		"--accent",
		"--accent-soft",
		"--success",
		"--success-soft",
		"--danger",
		"--danger-soft",
		"--warn",
		"--border",
		"--border-strong",
	];

	test("wears the pack's palette as a copy, and holds both appearances to it", () => {
		const missing = (["dark", "light"] as const).flatMap((appearance) =>
			WORN.filter((token) => !document.includes(`${token}:${WEB_THEME_TOKENS[appearance][token]}`)).map(
				(token) => `${appearance} ${token}`,
			),
		);
		expect(missing, "a second palette is the drift the design system exists to prevent").toEqual([]);
	});

	test("reads the kit's scales rather than its own numbers", () => {
		const scales = ["--font-ui", "--font-mono", "--fs-xs", "--space-4", "--radius-md", "--md-code"];
		const missing = scales.filter((token) => !document.includes(`${token}:`));
		expect(missing, "a document that hard-codes a size or a gap is a page outside the kit").toEqual([]);
	});
});

describe("the template's two halves", () => {
	test("the sheet is a ceiling of its own, because it is copied and never read", () => {
		const style = between(document, "<style>", "</style>");
		expect(style.length, "one style block, and it stays inside its cap").toBeLessThanOrEqual(DOC_STYLE_CAP + 1);
		expect(document.split("<style>").length - 1, "a second style block would double what a pass returns").toBe(1);
	});

	test("the body stays inside the cap a drafting session pays for", () => {
		expect(bodyOfTemplate().length).toBeLessThanOrEqual(DOC_BODY_CAP);
	});
});

describe("the design skill's references", () => {
	const references = readdirSync(join(skillDir, "references")).filter((file) => /\.(md|html)$/.test(file));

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

	test("names the tier, so a small change is not taxed with ten sections", () => {
		expect(skill, "the small tier is the one that keeps the document from becoming a plan").toContain("**small**");
		expect(skill, "above the small tier the whole document is owed").toContain("all ten");
	});

	test("hands to its neighbours, so no two skills claim the same job", () => {
		const missing = NEIGHBOURS.filter((name) => !skill.includes(name));
		expect(missing, "a neighbour this skill never mentions").toEqual([]);
	});

	test("writes one file and opens it, because the reply's markup is not the document", () => {
		expect(skill, "a pass that leaves the file unsaved hands back markup a client will strip").toContain(
			"Write `<date>-<slug>.html` beside the plans the host keeps",
		);
		for (const opener of ["`open`", "`xdg-open`", "`start`", "`/open`"]) {
			expect(skill, `${opener} is one door the pass has to name`).toContain(opener);
		}
		expect(skill, "the file lands beside the plans, never in the project").toContain("beside the plans");
		expect(skill, "the reply carries the strip and the path, not a second document").toContain(
			"reply with the strip and the path",
		);
		expect(skill, "the gate holds the write to one file").toContain("One file was written and opened");
		expect(skill, "the contract that left the file unsaved is what this replaced").not.toContain("writes nothing");
	});
});

describe("the design document", () => {
	test("has its ten sections, in the order a reader judges the choice", () => {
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

	test("is one self-contained file: no script, no network, one sheet, a print page", () => {
		expect(document, "a script would be a runtime inside a pass that writes nothing").not.toMatch(/<script/i);
		expect(document, "an external reference needs a network, and the document must open from disk").not.toMatch(
			/(href|src)=/,
		);
		expect(document, "a document that prints must say how").toContain("@media print");
	});

	test("gives every constraint an authority badge, so `assumed` cannot hide", () => {
		const table = between(document, '<h2 id="constraints">', "</table>").join("\n");
		for (const badge of ["mandated", "chosen", "assumed"]) {
			expect(table, `no constraint row can be ${badge}`).toContain(`doc__tag--${badge}`);
		}
	});

	test("asks for a sign-off per discipline, in the template and in the example", () => {
		const disciplines = ["security", "accessibility", "data", "support", "legal"];
		const matrix = between(document, "<th>Sign-off</th>", "</table>").join("\n");
		const missing = disciplines.filter((discipline) => !matrix.includes(`<td>${discipline}</td>`));
		expect(missing, "a discipline sharing a row is the line this matrix was rebuilt from").toEqual([]);
		expect(skill, "a block no step demands is a block a model skips").toContain("sign-off");
		const filled = between(example, "<th>Sign-off</th>", "</table>").join("\n");
		const blank = disciplines.filter((discipline) => !filled.includes(`<td>${discipline}</td>`));
		expect(blank, "an example that skips it teaches the pass to skip it").toEqual([]);
	});

	test("ships a worked example, beside the template rather than inside it", () => {
		expect(example, "the example is what teaches the skeleton").toContain("A draft survives a crash");
		expect(example, "a fragment pasted into the template's body carries no sheet of its own").not.toContain("<style");
		expect(document, "the template is what a drafting session pays for; the example is opened on demand").not.toContain(
			"A draft survives a crash",
		);
	});

	test("draws each sketch as Mermaid source, so a renderer draws it and a reader reads it", () => {
		expect(example, "the sketch is a mermaid block, not a picture nobody can edit").toContain('<pre class="mermaid">');
		expect(example, "the sequence is the drawing").toContain("sequenceDiagram");
		expect(example, "a graph is where the media ask for one").toContain("graph LR");
		expect(example, "the record medium draws its shape").toContain("erDiagram");
	});
});

describe("the media a part is drawn in", () => {
	test("names all six, so the pass can ask for any of them", () => {
		const missing = MEDIA.filter((medium) => !shape.includes(medium));
		expect(missing, "a medium the reference cannot name is one no part is drawn in").toEqual([]);
	});

	test("names the dialect each medium is drawn in, or says it has none", () => {
		const dialects = ["graph LR", "sequenceDiagram", "stateDiagram-v2", "erDiagram"];
		const missing = dialects.filter((dialect) => !shape.includes(dialect));
		expect(missing, "a medium with a dialect must name it, or the pass draws in characters nobody renders").toEqual([]);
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
			.filter((path) => /\.(md|html)$/.test(path))
			.filter((path) => THIS_REPOSITORY.some((token) => skillTextIn(skillDir, path).includes(token)))
			.map((path) => path);
		expect(offenders, "a packaged skill must run where these do not exist").toEqual([]);
	});
});
