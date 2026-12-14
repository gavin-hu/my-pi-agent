/**
 * Structure guards for the `next` skill's process page and its one reference.
 *
 * `SKILL.md` is the process a triage follows, and `references/evidence.md` is the lookup it reads
 * once. Four kinds of drift are mechanical and therefore gated:
 *
 * - a page growing past its cap, which is how this skill reached 208 lines with the same rule stated
 *   four times while every other packaged skill split or stayed short;
 * - a reference nobody links, which is a fact no triage reads;
 * - the lookup creeping back into the process page, where a table of commands reads like a step;
 * - a label or a report section losing the order it is read in, which is what lets **Do next** sit
 *   third in a list ordered by cost of loss.
 *
 * The caps are measured here, not quoted: a skill is prompt text, and a ceiling quoted in prose is a
 * number nobody edits. The two orderings are asserted by position, not by presence.
 */

import { descriptionOf, positions } from "../../helpers/skill.ts";
import { drifted, type Row } from "../../helpers/ratchet.ts";
import { skillDir } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The skill this law is about, by name: the package that ships it supplies the rest of the path. */
const NAME = "next";

/** The skill's own directory, in whichever package ships it. */
function dirOf(tree: Tree): string {
	return skillDir(tree, NAME) ?? `skills/${NAME}`;
}

/** A measured ceiling, which may only fall. */
const CAPS: readonly Row[] = [
	{ key: "SKILL.md", height: 120, why: "the process only; the profile and the evidence live below it" },
	{ key: "references/evidence.md", height: 80, why: "two tables and the read-once rules, read in one pass" },
];

/** The frontmatter line a model pays on every request, whatever task it is on. */
const DESCRIPTION_LIMIT = 400;

/** What may not appear in the process page: the commands belong to the reference. */
const REFERENCE_ONLY = ["git status", "git diff", "git log", "git worktree", "~/.pi/agent/"];

/** The ladder, read top to bottom: the order is the ranking, so the order is the contract. */
const TIERS = ["Loose work", "A broken promise", "An unfinished promise", "New reach"];

/** The report's bullets, in the order a reply writes them. */
const REPORT = ["**State**", "**The list**", "**Rejected or stale**", "**Next step**"];

/** Labels retired for ranking by accident: `Do next` was readable as an order word. */
const RETIRED = ["Do next", "Worth planning"];

/** A page of the skill, as the tree spells it. */
function pageIn(dir: string, path: string): string {
	return `${dir}/${path}`;
}

/** Every reference file the skill carries, by name. */
function references(tree: Tree): string[] {
	const dir = dirOf(tree);
	return tree
		.paths()
		.filter((path) => path.startsWith(`${dir}/references/`) && path.endsWith(".md"))
		.map((path) => path.slice(`${dir}/references/`.length))
		.sort();
}

export const nextSkill: Law = {
	id: "next-skill",
	why: "the `next` skill's pages stay under their caps, link every reference, and keep the order they are read in",
	check(tree: Tree): string[] {
		if (skillDir(tree, NAME) === undefined) return [`no ${NAME} skill in the tree; the law it guards is gone`];
		const dir = dirOf(tree);
		const page = (path: string): string => pageIn(dir, path);
		const skill = tree.text(page("SKILL.md")) ?? "";
		const problems: string[] = [];

		// The caps, as a ratchet: a page above its ceiling is the drift, and a shrink needs no edit.
		const measured = new Map(CAPS.map((row) => [row.key, (tree.text(page(row.key)) ?? "").split("\n").length]));
		for (const key of drifted(CAPS, measured, "atMost")) {
			const row = CAPS.find((cap) => cap.key === key);
			problems.push(`${page(key)}: ${measured.get(key) ?? 0} > ${row?.height ?? 0} (${row?.why ?? ""})`);
		}

		const description = descriptionOf(skill);
		if (description.length === 0) problems.push(`${page("SKILL.md")}: the frontmatter states a description`);
		if (description.length > DESCRIPTION_LIMIT) {
			problems.push(
				`${page("SKILL.md")}: the description is ${description.length} chars, the cap is ${DESCRIPTION_LIMIT}`,
			);
		}
		const named = ["changelog", "roadmap", "unreleased"].filter((word) => description.includes(word));
		if (named.length > 0)
			problems.push(`${page("SKILL.md")}: the description names ${named.join(", ")}; the reference is the one address`);

		const carried = references(tree);
		if (carried.length === 0) problems.push(`${dir}: the skill carries no reference, so every claim below is vacuous`);
		const linked = [...skill.matchAll(/\]\(\.\/references\/([^)\s]+)\)/g)].map((match) => match[1] ?? "").sort();
		if (linked.join(",") !== carried.join(",")) {
			problems.push(
				`${page("SKILL.md")}: links ${linked.join(", ") || "no reference"}, the skill carries ${carried.join(", ")}`,
			);
		}

		const stray = REFERENCE_ONLY.filter((needle) => skill.includes(needle));
		if (stray.length > 0)
			problems.push(`${page("SKILL.md")}: the reads belong to references/evidence.md (${stray.join(", ")})`);

		for (const [name, order] of [
			["the ranking ladder", TIERS],
			["the report's shape", REPORT],
		] as const) {
			const at = positions(skill, order);
			if (at.includes(-1)) problems.push(`${page("SKILL.md")}: ${name} no longer states every step`);
			else if (at.some((position, index) => index > 0 && position < (at[index - 1] ?? 0))) {
				problems.push(`${page("SKILL.md")}: ${name} is about to be reordered`);
			}
		}

		const retired = RETIRED.filter((label) => skill.includes(label));
		if (retired.length > 0) problems.push(`${page("SKILL.md")}: a label reads as an order (${retired.join(", ")})`);
		return problems;
	},
	broken(tree: Tree): Tree {
		// The lookup creeping back: a command that belongs to the reference, in the process page.
		const pageOf = (path: string): string => pageIn(dirOf(tree), path);
		const skill = tree.text(pageOf("SKILL.md")) ?? "";
		return withFiles(tree, { [pageOf("SKILL.md")]: `${skill}\nRun \`git status\` first.\n` });
	},
};
