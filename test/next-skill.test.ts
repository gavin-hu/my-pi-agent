/**
 * Structure guards for the `next` skill's process page and its one reference.
 *
 * `SKILL.md` is the process a triage follows, and `references/evidence.md` is the lookup it
 * reads once: the profile facts and the table of reads with what each proves. Four kinds of
 * drift are mechanical and therefore gated:
 *
 * - a page growing past its cap, which is how this skill reached 208 lines with `read-only`
 *   stated four times while every other packaged skill split or stayed short;
 * - a reference nobody links, which is a fact no triage reads;
 * - the lookup creeping back into the process page, where a table of commands reads like a
 *   step and the reference stops being the one address for it;
 * - a label or a report section losing the order it is read in, which is what lets **Do next**
 *   sit third in a list ordered by cost of loss.
 *
 * The caps are measured here, not quoted: a skill is prompt text, and a ceiling quoted in prose
 * is a number nobody edits. The two orderings are asserted by position, not by presence, since
 * every word in them is one the page still uses.
 */

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { posixPath } from "./helpers/files.ts";
import { textOf } from "./helpers/scan.ts";

const skillDir = posixPath(join(import.meta.dir, "..", "skills", "next"));

/** A file under the skill directory, read through the tree's one text cache. */
function skillFile(path: string): string {
	return textOf(join(skillDir, path));
}

const skill = skillFile("SKILL.md");

/** A measured ceiling, which may only fall. */
interface Cap {
	path: string;
	lines: number;
	why: string;
}

const CAPS: readonly Cap[] = [
	{ path: "SKILL.md", lines: 120, why: "the process only; the profile and the evidence live below it" },
	{ path: "references/evidence.md", lines: 80, why: "two tables and the read-once rules, read in one pass" },
];

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/**
 * What may not appear in the process page: the commands belong to the reference, and the host's
 * own store is named there as an example rather than pinned as an address.
 */
const REFERENCE_ONLY = ["git status", "git diff", "git log", "git worktree", "~/.pi/agent/"];

/** The ladder, read top to bottom: the order is the ranking, so the order is the contract. */
const TIERS = ["Loose work", "A broken promise", "An unfinished promise", "New reach"];

/** The report's bullets, in the order a reply writes them. */
const REPORT = ["**State**", "**The list**", "**Rejected or stale**", "**Next step**"];

/** Labels retired for ranking by accident: `Do next` was readable as an order word. */
const RETIRED = ["Do next", "Worth planning"];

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

describe("the next skill's ceilings", () => {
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

	test("the description names no evidence source", () => {
		// The table in the reference is the one address for a source; a description that lists
		// them drifts from it the first time a row is added.
		const description = descriptionOf(skill);
		expect(["changelog", "roadmap", "unreleased"].filter((word) => description.includes(word))).toEqual([]);
	});
});

describe("the next skill's reference", () => {
	const references = readdirSync(join(skillDir, "references")).filter((file) => file.endsWith(".md"));

	test("finds the reference", () => {
		expect(references, "a scan that stopped matching would make every case below vacuous").not.toEqual([]);
	});

	test("links every reference, and every link resolves", () => {
		const linked = [...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1]);
		expect(linked.sort(), "a fact nobody links is a fact no triage reads").toEqual([...references].sort());
		for (const file of references) {
			expect(existsSync(join(skillDir, "references", file)), `${file} is linked and missing`).toBe(true);
		}
	});

	test("keeps the lookup out of the process page", () => {
		const offenders = REFERENCE_ONLY.filter((needle) => skill.includes(needle));
		expect(offenders, "the reads belong to references/evidence.md, which the page links").toEqual([]);
	});
});

describe("the next skill's order", () => {
	test("reads the ranking ladder top to bottom", () => {
		const at = positions(skill, TIERS);
		expect(at, "every tier is still stated").not.toContain(-1);
		expect(at, "the ladder is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("writes the report in order", () => {
		const at = positions(skill, REPORT);
		expect(at, "every report bullet is still stated").not.toContain(-1);
		expect(at, "the reply's shape is about to be reordered").toEqual([...at].sort((left, right) => left - right));
	});

	test("carries no label that reads as an order", () => {
		const offenders = RETIRED.filter((label) => skill.includes(label));
		expect(offenders, "labels name the ceremony, never the position").toEqual([]);
	});
});
